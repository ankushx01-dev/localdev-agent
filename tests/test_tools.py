import json
import sys
from pathlib import Path
from unittest.mock import Mock, patch

import pytest

from agent.llm import OllamaClient
from agent.schemas import FinalAnswerAction, ToolCallAction
from agent.tools import RepoSandbox


@pytest.fixture
def repo(tmp_path: Path) -> RepoSandbox:
    return RepoSandbox(tmp_path)


@pytest.mark.parametrize("path", ["../../etc/passwd", "../outside.txt"])
def test_safe_path_blocks_traversal(repo: RepoSandbox, path: str) -> None:
    with pytest.raises(PermissionError):
        repo._safe_path(path)


def test_list_files_ignores_generated_directories(repo: RepoSandbox) -> None:
    root = repo.repo_root
    (root / "src").mkdir()
    (root / "src" / "main.py").write_text("print('ok')\n", encoding="utf-8")
    (root / ".git").mkdir()
    (root / ".git" / "config").write_text("ignored", encoding="utf-8")
    (root / "__pycache__").mkdir()
    (root / "__pycache__" / "module.pyc").write_text("ignored", encoding="utf-8")

    assert repo.list_files() == "src/main.py"


def test_read_file_returns_numbered_slice(repo: RepoSandbox) -> None:
    (repo.repo_root / "sample.py").write_text("one\ntwo\nthree\nfour\n", encoding="utf-8")

    assert repo.read_file("sample.py", start_line=2, end_line=3) == "2: two\n3: three"


def test_run_pytest_uses_current_python_module(repo: RepoSandbox) -> None:
    with patch("agent.tools.subprocess.run") as run:
        run.return_value.stdout = "tests passed"
        run.return_value.stderr = ""

        result = repo.run_pytest()

    assert result == "tests passed"
    run.assert_called_once_with(
        [sys.executable, "-m", "pytest"],
        cwd=repo.repo_root,
        shell=False,
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )


def test_ollama_retries_invalid_json_and_succeeds() -> None:
    invalid_response = Mock()
    invalid_response.json.return_value = {"message": {"content": "not json"}}
    valid_content = json.dumps({"action": "final", "answer": "done"})
    valid_response = Mock()
    valid_response.json.return_value = {
        "message": {"content": valid_content},
        "eval_count": 10,
        "eval_duration": 2_000_000_000,
    }
    messages = [{"role": "user", "content": "Inspect this repository"}]

    with patch("agent.llm.httpx.post", side_effect=[invalid_response, valid_response]) as post:
        action, retries, latency_ms, tokens_per_sec = OllamaClient().next_action(messages)

    assert action == FinalAnswerAction(action="final", answer="done")
    assert retries == 1
    assert latency_ms >= 0
    assert tokens_per_sec == 5
    assert post.call_count == 2
    assert "Expecting value: line 1 column 1 (char 0)" in messages[2]["content"]
    assert messages[-1] == {"role": "assistant", "content": valid_content}


@pytest.mark.parametrize(
    "model_action",
    [
        {
            "action": "propose_edit",
            "args": {
                "path": "app.py",
                "old_text": "wrong",
                "new_text": "right",
                "reason": "Fix the failing assertion",
            },
            "thought": "Propose the correction",
        },
        {
            "action": "propose_edit",
            "path": "app.py",
            "old_text": "wrong",
            "new_text": "right",
            "reason": "Fix the failing assertion",
            "thought": "Propose the correction",
        },
    ],
)
def test_ollama_normalizes_tool_name_used_as_action(
    model_action: dict[str, object],
) -> None:
    response = Mock()
    response.json.return_value = {"message": {"content": json.dumps(model_action)}}
    messages = [{"role": "user", "content": "Fix the failing test"}]

    with patch("agent.llm.httpx.post", return_value=response):
        action, retries, _, _ = OllamaClient().next_action(messages)

    assert isinstance(action, ToolCallAction)
    assert action.action == "call_tool"
    assert action.tool == "propose_edit"
    assert action.args["path"] == "app.py"
    assert retries == 0


def test_ollama_normalizes_empty_string_tool_args() -> None:
    content = json.dumps(
        {
            "action": "call_tool",
            "tool": "run_pytest",
            "args": "",
            "thought": "Run the tests",
        }
    )
    response = Mock()
    response.json.return_value = {"message": {"content": content}}

    with patch("agent.llm.httpx.post", return_value=response):
        action, retries, _, _ = OllamaClient().next_action(
            [{"role": "user", "content": "Fix the failing tests"}]
        )

    assert isinstance(action, ToolCallAction)
    assert action.tool == "run_pytest"
    assert action.args == {}
    assert retries == 0

