from pathlib import Path

import pytest

from agent import cli
from agent.schemas import FinalAnswerAction, StepTrace, ToolCallAction
from agent.tools import RepoSandbox
from agent.trace import TraceLogger


@pytest.fixture
def sandbox(tmp_path: Path) -> RepoSandbox:
    return RepoSandbox(tmp_path)


def test_propose_edit_returns_unified_diff_without_writing(sandbox: RepoSandbox) -> None:
    target = sandbox.repo_root / "example.py"
    original = "def greet():\n    return 'hello'\n"
    target.write_text(original, encoding="utf-8")

    proposal = sandbox.propose_edit(
        "example.py",
        "return 'hello'",
        "return 'hi'",
    )

    assert isinstance(proposal, dict)
    assert proposal["diff"].startswith("--- a/example.py\n+++ b/example.py\n")
    assert "-    return 'hello'" in proposal["diff"]
    assert "+    return 'hi'" in proposal["diff"]
    assert proposal["updated_content"] == "def greet():\n    return 'hi'\n"
    assert target.read_text(encoding="utf-8") == original


def test_propose_edit_blocks_traversal(sandbox: RepoSandbox) -> None:
    with pytest.raises(PermissionError):
        sandbox.propose_edit("../outside.txt", "old", "new")


@pytest.mark.parametrize(
    ("content", "old_text", "expected"),
    [
        ("the old text is absent", "missing", "was not found"),
        ("duplicate duplicate", "duplicate", "occurs 2 times"),
    ],
)
def test_propose_edit_rejects_non_unique_match(
    sandbox: RepoSandbox, content: str, old_text: str, expected: str
) -> None:
    (sandbox.repo_root / "example.txt").write_text(content, encoding="utf-8")

    result = sandbox.propose_edit("example.txt", old_text, "replacement")

    assert isinstance(result, str)
    assert expected in result
    assert (sandbox.repo_root / "example.txt").read_text(encoding="utf-8") == content


def test_apply_edit_writes_only_when_explicitly_invoked(sandbox: RepoSandbox) -> None:
    target = sandbox.repo_root / "example.txt"
    target.write_text("before\n", encoding="utf-8")
    proposal = sandbox.propose_edit("example.txt", "before", "after")

    assert isinstance(proposal, dict)
    assert target.read_text(encoding="utf-8") == "before\n"

    result = sandbox.apply_edit(proposal["path"], proposal["updated_content"])

    assert result == "Applied edit to example.txt."
    assert target.read_text(encoding="utf-8") == "after\n"


def test_trace_logger_round_trips_run_and_step(tmp_path: Path) -> None:
    logger = TraceLogger(tmp_path / "trace.sqlite")
    run_id = logger.start_run(
        repo_path=str(tmp_path),
        model="qwen2.5-coder:7b",
        question="Check the example",
    )
    step = StepTrace(
        step_num=1,
        action="call_tool",
        tool="read_file",
        args={"path": "example.py"},
        status="success",
        retries=1,
        latency_ms=125.5,
        tokens_per_sec=24.0,
        result_preview="1: print('ok')",
    )
    logger.log_step(run_id, step)
    logger.finish_run(run_id, "completed", total_steps=1, total_latency_ms=125.5)

    [run] = logger.get_recent_runs()

    assert run.id == run_id
    assert run.repo_path == str(tmp_path)
    assert run.model == "qwen2.5-coder:7b"
    assert run.question == "Check the example"
    assert run.status == "completed"
    assert run.total_steps == 1
    assert run.total_latency_ms == 125.5
    assert len(run.steps) == 1
    assert run.steps[0] == step


@pytest.mark.parametrize(
    ("response", "expected_content", "expected_approved"),
    [
        ("n", "before\n", False),
        ("y", "after\n", True),
    ],
)
def test_cli_applies_edit_only_after_approval(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    response: str,
    expected_content: str,
    expected_approved: bool,
) -> None:
    target = tmp_path / "example.txt"
    target.write_text("before\n", encoding="utf-8")
    proposal = ToolCallAction(
        action="call_tool",
        tool="propose_edit",
        args={
            "path": "example.txt",
            "old_text": "before",
            "new_text": "after",
            "reason": "Update the example",
        },
        thought="Prepare the requested change",
    )
    final = FinalAnswerAction(action="final", answer="Finished")

    class FakeClient:
        def __init__(self, model: str | None = None) -> None:
            self.model = model or "test-model"
            self.actions = iter(
                [
                    (proposal, 0, 1.0, 10.0),
                    (final, 0, 1.0, 10.0),
                ]
            )

        def next_action(self, _messages: list[dict[str, str]]) -> tuple:
            assert _messages
            return next(self.actions)

    def fake_input(prompt: str) -> str:
        assert prompt == "Apply this edit? [y/N]: "
        return response

    monkeypatch.setattr(cli, "OllamaClient", FakeClient)
    monkeypatch.setattr("builtins.input", fake_input)
    trace_path = tmp_path / "trace.sqlite"

    assert cli.run(
        "Update the example",
        tmp_path,
        trace_db_path=trace_path,
    ) == 0

    assert target.read_text(encoding="utf-8") == expected_content
    [run] = TraceLogger(trace_path).get_recent_runs()
    assert run.steps[0].approved is expected_approved
    assert run.steps[0].status == ("approved" if expected_approved else "rejected")

