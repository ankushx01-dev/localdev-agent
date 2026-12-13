import json
import time
from pathlib import Path
from typing import Any, Iterator

import pytest
from fastapi.testclient import TestClient

from agent.schemas import FinalAnswerAction, StepTrace, ToolCallAction
from agent.trace import DEFAULT_TRACE_DB, TraceLogger
from backend.main import create_app


@pytest.fixture
def api_client() -> Iterator[TestClient]:
    with TestClient(create_app()) as client:
        yield client


class FakeOllamaClient:
    def __init__(self, actions: list[Any], model: str | None = None) -> None:
        self.model = model or "test-model"
        self.actions = iter(actions)
        self.last_messages: list[dict[str, str]] = []

    def next_action(self, messages: list[dict[str, str]]) -> tuple[Any, int, float, float]:
        self.last_messages = messages
        return next(self.actions), 0, 4.0, 20.0


def install_fake_ollama(monkeypatch: pytest.MonkeyPatch, actions: list[Any]) -> None:
    monkeypatch.setattr(
        "agent.engine.OllamaClient",
        lambda model=None: FakeOllamaClient(actions, model),
    )


def test_health_returns_ok(api_client: TestClient) -> None:
    response = api_client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_create_run_rejects_nonexistent_repository(api_client: TestClient) -> None:
    response = api_client.post(
        "/runs",
        json={
            "repo_path": "Z:\\directory-that-does-not-exist",
            "question": "Inspect the project",
        },
    )

    assert response.status_code == 400


def test_get_traces_returns_runs_and_steps(
    api_client: TestClient, tmp_path: Path
) -> None:
    logger = TraceLogger(tmp_path / DEFAULT_TRACE_DB)
    run_id = logger.start_run(str(tmp_path), "test-model", "Read a file")
    logger.log_step(
        run_id,
        StepTrace(
            step_num=1,
            action="call_tool",
            tool="read_file",
            args={"path": "README.md"},
            status="success",
            result_preview="README content",
        ),
    )
    logger.finish_run(run_id, "completed", 1, 4.0)

    response = api_client.get("/traces", params={"repo_path": str(tmp_path)})

    assert response.status_code == 200
    [run] = response.json()["runs"]
    assert run["id"] == run_id
    assert run["question"] == "Read a file"
    assert run["steps"][0]["tool"] == "read_file"
    assert run["steps"][0]["args"] == {"path": "README.md"}


def test_rejected_edit_does_not_change_file(
    api_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    target = tmp_path / "example.txt"
    target.write_text("before\n", encoding="utf-8")
    install_fake_ollama(
        monkeypatch,
        [
            ToolCallAction(
                action="call_tool",
                tool="propose_edit",
                args={
                    "path": "example.txt",
                    "old_text": "before",
                    "new_text": "after",
                    "reason": "Test the approval gate",
                },
                thought="Propose the change",
            ),
            FinalAnswerAction(action="final", answer="The proposal was rejected."),
        ],
    )

    start = api_client.post(
        "/runs",
        json={"repo_path": str(tmp_path), "question": "Change the example"},
    )
    assert start.status_code == 202
    run_id = start.json()["run_id"]
    active = api_client.app.state.active_runs[run_id]

    deadline = time.monotonic() + 5
    while not active.session.approval_pending and time.monotonic() < deadline:
        time.sleep(0.01)
    assert active.session.approval_pending

    approval = api_client.post(
        f"/runs/{run_id}/approve",
        json={"approved": False},
    )

    assert approval.status_code == 200
    assert approval.json()["approved"] is False
    assert target.read_text(encoding="utf-8") == "before\n"

    deadline = time.monotonic() + 5
    while active.status == "running" and time.monotonic() < deadline:
        time.sleep(0.01)
    assert active.status == "completed"
    [trace] = TraceLogger(tmp_path / DEFAULT_TRACE_DB).get_recent_runs()
    edit_step = next(step for step in trace.steps if step.tool == "propose_edit")
    assert edit_step.approved is False
    assert edit_step.status == "rejected"


def test_run_stream_emits_json_sse(api_client: TestClient, tmp_path: Path,
                                   monkeypatch: pytest.MonkeyPatch) -> None:
    install_fake_ollama(
        monkeypatch,
        [FinalAnswerAction(action="final", answer="All done.")],
    )
    start = api_client.post(
        "/runs",
        json={"repo_path": str(tmp_path), "question": "Say hello"},
    )
    assert start.status_code == 202

    response = api_client.get(f"/runs/{start.json()['run_id']}/stream")

    assert response.status_code == 200
    events = [
        json.loads(line.removeprefix("data: "))
        for line in response.text.splitlines()
        if line.startswith("data: ")
    ]
    assert any(event["type"] == "final_answer" for event in events)
    assert events[-1]["type"] == "run_finished"

