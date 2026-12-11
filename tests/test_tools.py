import json
from pathlib import Path
from unittest.mock import Mock, patch

import pytest

from agent.llm import OllamaClient
from agent.schemas import FinalAnswerAction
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


def test_ollama_retries_invalid_json_and_succeeds() -> None:
    invalid_response = Mock()
    invalid_response.json.return_value = {"message": {"content": "not json"}}
    valid_content = json.dumps({"action": "final", "answer": "done"})
    valid_response = Mock()
    valid_response.json.return_value = {"message": {"content": valid_content}}
    messages = [{"role": "user", "content": "Inspect this repository"}]

    with patch("agent.llm.httpx.post", side_effect=[invalid_response, valid_response]) as post:
        action = OllamaClient().next_action(messages)

    assert action == FinalAnswerAction(action="final", answer="done")
    assert post.call_count == 2
    assert "Expecting value: line 1 column 1 (char 0)" in messages[2]["content"]
    assert messages[-1] == {"role": "assistant", "content": valid_content}

