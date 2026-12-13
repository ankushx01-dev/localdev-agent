"""FastAPI endpoints for agent runs, approval, SSE events, and traces."""

import asyncio
import json
import threading
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from agent.engine import AgentSession
from agent.trace import DEFAULT_TRACE_DB, TraceLogger

DEFAULT_MODEL = "qwen2.5-coder:7b"


class RunRequest(BaseModel):
    repo_path: str
    question: str = Field(min_length=1)
    model: str = DEFAULT_MODEL
    max_steps: int = Field(default=6, ge=1)


class ApprovalRequest(BaseModel):
    approved: bool


@dataclass
class ActiveRun:
    session: AgentSession
    queue: asyncio.Queue[dict[str, Any] | None]
    status: str = "running"
    thread: threading.Thread | None = None


def create_app() -> FastAPI:
    app = FastAPI(title="localdev-agent API", version="3.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:3000"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.state.active_runs = {}

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    def run_in_background(
        run_id: str,
        active: ActiveRun,
        loop: asyncio.AbstractEventLoop,
    ) -> None:
        final_status = "error"
        try:
            for event in active.session.events():
                if event["type"] == "run_finished":
                    final_status = str(event["status"])
                event["run_id"] = run_id
                loop.call_soon_threadsafe(active.queue.put_nowait, event)
        except Exception as exc:
            loop.call_soon_threadsafe(
                active.queue.put_nowait,
                {"type": "error", "run_id": run_id, "message": str(exc)},
            )
        finally:
            active.status = final_status
            loop.call_soon_threadsafe(active.queue.put_nowait, None)

    @app.post("/runs", status_code=202)
    async def create_run(request: RunRequest) -> dict[str, str]:
        repo_path = Path(request.repo_path).expanduser().resolve()
        if not repo_path.exists() or not repo_path.is_dir():
            raise HTTPException(
                status_code=400,
                detail=f"Repository path is not an existing directory: {repo_path}",
            )

        run_id = uuid.uuid4().hex
        session = AgentSession(
            question=request.question,
            repo=repo_path,
            model=request.model,
            max_steps=request.max_steps,
            trace_db_path=repo_path / DEFAULT_TRACE_DB,
        )
        active = ActiveRun(session=session, queue=asyncio.Queue())
        app.state.active_runs[run_id] = active
        loop = asyncio.get_running_loop()
        active.thread = threading.Thread(
            target=run_in_background,
            args=(run_id, active, loop),
            name=f"agent-run-{run_id[:8]}",
            daemon=True,
        )
        active.thread.start()
        return {"run_id": run_id}

    @app.get("/runs/{run_id}/stream")
    async def stream_run(run_id: str) -> StreamingResponse:
        active = app.state.active_runs.get(run_id)
        if active is None:
            raise HTTPException(status_code=404, detail="Run not found")

        async def event_stream() -> AsyncIterator[str]:
            while True:
                event = await active.queue.get()
                if event is None:
                    break
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    @app.post("/runs/{run_id}/approve")
    async def approve_run(
        run_id: str, decision: ApprovalRequest
    ) -> dict[str, str | bool]:
        active = app.state.active_runs.get(run_id)
        if active is None:
            raise HTTPException(status_code=404, detail="Run not found")
        if not active.session.approve(decision.approved):
            raise HTTPException(
                status_code=409, detail="This run is not waiting for approval"
            )
        return {"status": "approval recorded", "approved": decision.approved}

    @app.get("/traces")
    async def get_traces(
        repo_path: str | None = Query(default=None),
    ) -> dict[str, list[dict[str, Any]]]:
        selected_repo = Path(repo_path).expanduser().resolve() if repo_path else Path.cwd()
        if not selected_repo.is_dir():
            raise HTTPException(status_code=400, detail="Repository path is not a directory")
        traces = TraceLogger(selected_repo / DEFAULT_TRACE_DB).get_recent_runs(limit=10)
        return {
            "runs": [trace.model_dump(mode="json") for trace in traces],
        }

    return app


app = create_app()

