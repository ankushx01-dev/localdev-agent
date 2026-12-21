"""SQLite-backed local run and step traces."""

import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from agent.schemas import RunTrace, StepTrace

DEFAULT_TRACE_DB = Path(".localdev_traces.db")


class TraceLogger:
    """Persist local agent activity and expose recent runs for inspection."""

    def __init__(self, db_path: Path = DEFAULT_TRACE_DB) -> None:
        self.db_path = Path(db_path)
        self._initialize()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.db_path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def _initialize(self) -> None:
        with self._connect() as connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS runs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    repo_path TEXT NOT NULL,
                    model TEXT NOT NULL,
                    question TEXT NOT NULL,
                    status TEXT NOT NULL,
                    total_steps INTEGER NOT NULL DEFAULT 0,
                    total_latency_ms REAL NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS steps (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
                    step_num INTEGER NOT NULL,
                    action TEXT NOT NULL,
                    tool TEXT NOT NULL,
                    status TEXT NOT NULL,
                    args_json TEXT NOT NULL,
                    result_preview TEXT NOT NULL,
                    retries INTEGER NOT NULL,
                    latency_ms REAL NOT NULL,
                    tokens_per_sec REAL NOT NULL,
                    approved INTEGER,
                    UNIQUE(run_id, step_num)
                );
                """
            )

    def start_run(self, repo_path: str, model: str, question: str) -> int:
        """Create a run record and return its database ID."""
        created_at = datetime.now(timezone.utc).isoformat()
        with self._connect() as connection:
            cursor = connection.execute(
                """
                INSERT INTO runs (repo_path, model, question, status, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (repo_path, model, question, "running", created_at),
            )
            run_id = cursor.lastrowid
        if run_id is None:
            raise RuntimeError("SQLite did not return an ID for the new run")
        return run_id

    def log_step(self, run_id: int, step: StepTrace) -> None:
        """Persist one validated step record."""
        with self._connect() as connection:
            connection.execute(
                """
                INSERT INTO steps (
                    run_id, step_num, action, tool, status, args_json, result_preview,
                    retries, latency_ms, tokens_per_sec, approved
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    step.step_num,
                    step.action,
                    step.tool,
                    step.status,
                    json.dumps(step.args, ensure_ascii=False),
                    step.result_preview[:1_000],
                    step.retries,
                    step.latency_ms,
                    step.tokens_per_sec,
                    None if step.approved is None else int(step.approved),
                ),
            )

    def finish_run(
        self,
        run_id: int,
        status: str,
        total_steps: int,
        total_latency_ms: float,
    ) -> None:
        """Mark a run complete, failed, or stopped at its step limit."""
        with self._connect() as connection:
            cursor = connection.execute(
                """
                UPDATE runs
                SET status = ?, total_steps = ?, total_latency_ms = ?
                WHERE id = ?
                """,
                (status, total_steps, total_latency_ms, run_id),
            )
            if cursor.rowcount != 1:
                raise LookupError(f"Trace run not found: {run_id}")

    def get_recent_runs(self, limit: int = 5) -> list[RunTrace]:
        """Read the newest run records and their ordered steps."""
        if limit < 1:
            raise ValueError("limit must be at least 1")
        with self._connect() as connection:
            run_rows = connection.execute(
                "SELECT * FROM runs ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
            traces: list[RunTrace] = []
            for run_row in run_rows:
                step_rows = connection.execute(
                    "SELECT * FROM steps WHERE run_id = ? ORDER BY step_num",
                    (run_row["id"],),
                ).fetchall()
                steps = [
                    StepTrace(
                        step_num=row["step_num"],
                        action=row["action"],
                        tool=row["tool"],
                        args=json.loads(row["args_json"]),
                        status=row["status"],
                        retries=row["retries"],
                        latency_ms=row["latency_ms"],
                        tokens_per_sec=row["tokens_per_sec"],
                        approved=(
                            None if row["approved"] is None else bool(row["approved"])
                        ),
                        result_preview=row["result_preview"],
                    )
                    for row in step_rows
                ]
                traces.append(
                    RunTrace(
                        id=run_row["id"],
                        repo_path=run_row["repo_path"],
                        model=run_row["model"],
                        question=run_row["question"],
                        status=run_row["status"],
                        total_steps=run_row["total_steps"],
                        total_latency_ms=run_row["total_latency_ms"],
                        created_at=run_row["created_at"],
                        steps=steps,
                    )
                )
        return traces


def format_recent_runs(runs: list[RunTrace]) -> str:
    """Render recent trace records as a concise terminal report."""
    if not runs:
        return "No trace runs found."
    lines: list[str] = []
    for run in runs:
        lines.append(
            f"Run {run.id} | {run.status} | {run.created_at} | "
            f"{run.model} | steps={run.total_steps} | {run.repo_path}"
        )
        lines.append(f"  Question: {run.question}")
        for step in run.steps:
            lines.append(
                f"  {step.step_num}. {step.tool} | {step.status} | "
                f"{step.latency_ms:.0f} ms | {step.result_preview[:160]}"
            )
    return "\n".join(lines)

