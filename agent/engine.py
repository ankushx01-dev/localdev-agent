"""Reusable event-driven ReAct session shared by the CLI and HTTP API."""

import json
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Iterator

import httpx
from pydantic import ValidationError

from agent.llm import InvalidAgentResponseError, OllamaClient, SYSTEM_PROMPT
from agent.schemas import EditProposal, FinalAnswerAction, StepTrace, ToolCallAction
from agent.tools import TOOL_REGISTRY, RepoSandbox
from agent.trace import DEFAULT_TRACE_DB, TraceLogger

MAX_TOOL_RESULT_CHARS = 8_000


class AgentSession:
    """Run one agent conversation and yield structured lifecycle events.

    A valid edit proposal pauses the iterator until :meth:`approve` receives a
    human decision. The proposed content is only written for an approved edit.
    """

    def __init__(
        self,
        question: str,
        repo: Path,
        model: str | None = None,
        max_steps: int = 6,
        trace_db_path: Path | None = None,
        client: OllamaClient | None = None,
    ) -> None:
        if max_steps < 1:
            raise ValueError("max_steps must be at least 1")
        self.question = question
        self.repo = repo
        self.model = model
        self.max_steps = max_steps
        self.trace_db_path = trace_db_path
        self.client = client
        self._approval_condition = threading.Condition()
        self._pending_edit: dict[str, str] | None = None
        self._approval_decision: bool | None = None

    def approve(self, decision: bool) -> bool:
        """Resume a pending edit proposal with a human approval decision."""
        with self._approval_condition:
            if self._pending_edit is None or self._approval_decision is not None:
                return False
            self._approval_decision = decision
            self._approval_condition.notify_all()
            return True

    @property
    def approval_pending(self) -> bool:
        """Whether the session is waiting on a proposal decision."""
        with self._approval_condition:
            return self._pending_edit is not None

    def _await_approval(self) -> bool:
        with self._approval_condition:
            self._approval_condition.wait_for(
                lambda: self._approval_decision is not None
            )
            decision = self._approval_decision
            self._pending_edit = None
            self._approval_decision = None
        return bool(decision)

    def events(self) -> Iterator[dict[str, Any]]:
        """Yield thinking, tool, approval, final, error, and completion events."""
        run_id: int | None = None
        logger: TraceLogger | None = None
        step_count = 0
        retry_count = 0
        total_latency_ms = 0.0
        token_rates: list[float] = []
        run_status = "error"
        sandbox: RepoSandbox | None = None

        try:
            sandbox = RepoSandbox(self.repo)
            client = self.client or OllamaClient(model=self.model)
            logger = TraceLogger(
                self.trace_db_path or sandbox.repo_root / DEFAULT_TRACE_DB
            )
            run_id = logger.start_run(
                str(sandbox.repo_root), client.model, self.question
            )
            messages = [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": self.question},
            ]

            for step_num in range(1, self.max_steps + 1):
                step_count = step_num
                yield {
                    "type": "thinking",
                    "step_num": step_num,
                    "message": "Requesting the next agent action",
                }
                request_started = time.perf_counter()
                try:
                    action, retries, latency_ms, tokens_per_sec = client.next_action(
                        messages
                    )
                except (httpx.HTTPError, ValueError, RuntimeError) as exc:
                    latency_ms = (time.perf_counter() - request_started) * 1_000
                    failed_retries = (
                        exc.retries if isinstance(exc, InvalidAgentResponseError) else 0
                    )
                    retry_count += failed_retries
                    total_latency_ms += latency_ms
                    logger.log_step(
                        run_id,
                        StepTrace(
                            step_num=step_num,
                            action="error",
                            tool="llm",
                            args={},
                            status="error",
                            retries=failed_retries,
                            latency_ms=latency_ms,
                            result_preview=str(exc),
                        ),
                    )
                    raise

                retry_count += retries
                total_latency_ms += latency_ms
                if tokens_per_sec > 0:
                    token_rates.append(tokens_per_sec)

                if isinstance(action, FinalAnswerAction):
                    logger.log_step(
                        run_id,
                        StepTrace(
                            step_num=step_num,
                            action="final",
                            tool="final",
                            args={},
                            status="success",
                            retries=retries,
                            latency_ms=latency_ms,
                            tokens_per_sec=tokens_per_sec,
                            result_preview=action.answer,
                        ),
                    )
                    yield {
                        "type": "final_answer",
                        "step_num": step_num,
                        "answer": action.answer,
                        "latency_ms": latency_ms,
                        "tokens_per_sec": tokens_per_sec,
                    }
                    run_status = "completed"
                    break

                if not isinstance(action, ToolCallAction):
                    raise TypeError(
                        f"Unexpected agent action: {type(action).__name__}"
                    )

                yield {
                    "type": "thinking",
                    "step_num": step_num,
                    "message": action.thought,
                }
                yield {
                    "type": "tool_call",
                    "step_num": step_num,
                    "tool": action.tool,
                    "args": action.args,
                    "retries": retries,
                    "latency_ms": latency_ms,
                    "tokens_per_sec": tokens_per_sec,
                }

                approved: bool | None = None
                step_status = "success"
                result_preview = ""
                if action.tool == "propose_edit":
                    try:
                        proposal = EditProposal.model_validate(
                            action.args, strict=True
                        )
                        proposal_result = sandbox.propose_edit(
                            proposal.path, proposal.old_text, proposal.new_text
                        )
                        if isinstance(proposal_result, str):
                            output = proposal_result
                            step_status = "error"
                        else:
                            with self._approval_condition:
                                self._pending_edit = {
                                    "path": proposal_result["path"],
                                    "updated_content": proposal_result[
                                        "updated_content"
                                    ],
                                }
                                self._approval_decision = None
                            yield {
                                "type": "approval_required",
                                "step_num": step_num,
                                "path": proposal_result["path"],
                                "diff": proposal_result["diff"],
                                "reason": proposal.reason,
                            }
                            approved = self._await_approval()
                            if approved:
                                sandbox.apply_edit(
                                    proposal_result["path"],
                                    proposal_result["updated_content"],
                                )
                                output = (
                                    "Edit applied successfully. Run pytest to verify."
                                )
                                step_status = "approved"
                            else:
                                output = (
                                    "User rejected this edit. Do not retry the same "
                                    "change; ask or explain instead."
                                )
                                step_status = "rejected"
                            result_preview = proposal_result["diff"]
                    except (ValidationError, OSError, ValueError, TypeError) as exc:
                        output = f"Tool error: {exc}"
                        step_status = "error"
                else:
                    try:
                        tool_result = TOOL_REGISTRY[action.tool](sandbox, **action.args)
                        output = (
                            json.dumps(tool_result, ensure_ascii=False)
                            if isinstance(tool_result, dict)
                            else tool_result
                        )
                        if output.startswith(("Tool error:", "Edit proposal error:")):
                            step_status = "error"
                    except (
                        OSError,
                        ValueError,
                        TypeError,
                        subprocess.SubprocessError,
                    ) as exc:
                        output = f"Tool error: {exc}"
                        step_status = "error"

                if not result_preview:
                    result_preview = output
                logger.log_step(
                    run_id,
                    StepTrace(
                        step_num=step_num,
                        action="call_tool",
                        tool=action.tool,
                        args=action.args,
                        status=step_status,
                        retries=retries,
                        latency_ms=latency_ms,
                        tokens_per_sec=tokens_per_sec,
                        approved=approved,
                        result_preview=result_preview,
                    ),
                )
                yield {
                    "type": "tool_result",
                    "step_num": step_num,
                    "tool": action.tool,
                    "status": step_status,
                    "approved": approved,
                    "output": output[:MAX_TOOL_RESULT_CHARS],
                    "latency_ms": latency_ms,
                    "tokens_per_sec": tokens_per_sec,
                }
                messages.append({"role": "user", "content": f"Tool result:\n{output}"})
            else:
                run_status = "max_steps"
        except Exception as exc:
            run_status = "error"
            yield {"type": "error", "message": str(exc)}
        finally:
            if logger is not None and run_id is not None:
                logger.finish_run(
                    run_id, run_status, step_count, total_latency_ms
                )
        average_rate = sum(token_rates) / len(token_rates) if token_rates else 0.0
        yield {
            "type": "run_finished",
            "status": run_status,
            "steps": step_count,
            "retries": retry_count,
            "total_latency_ms": total_latency_ms,
            "avg_tokens_per_sec": average_rate,
        }

