"""Command-line entry point for localdev-agent Phase 2."""

import argparse
import json
import sqlite3
import subprocess
import sys
import time
from pathlib import Path
from typing import Sequence

import httpx
from pydantic import ValidationError

from agent.llm import InvalidAgentResponseError, OllamaClient, SYSTEM_PROMPT
from agent.schemas import EditProposal, FinalAnswerAction, StepTrace, ToolCallAction
from agent.tools import TOOL_REGISTRY, RepoSandbox
from agent.trace import DEFAULT_TRACE_DB, TraceLogger, format_recent_runs

DEFAULT_MAX_STEPS = 6


def _positive_int(value: str) -> int:
    parsed = int(value)
    if parsed < 1:
        raise argparse.ArgumentTypeError("must be a positive integer")
    return parsed


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Local coding assistant")
    parser.add_argument("--repo", type=Path, default=Path.cwd(), help="repository path")
    parser.add_argument("--model", help="Ollama model (or set OLLAMA_MODEL)")
    parser.add_argument(
        "--max-steps",
        type=_positive_int,
        default=DEFAULT_MAX_STEPS,
        help=f"maximum agent steps (default: {DEFAULT_MAX_STEPS})",
    )
    parser.add_argument(
        "--show-traces",
        action="store_true",
        help="show the five most recent runs recorded for this repository",
    )
    parser.add_argument("question", nargs="?", help="question about the repository")
    return parser


def _trace_args(action: ToolCallAction) -> dict[str, object]:
    return action.args


def run(
    question: str,
    repo: Path,
    model: str | None = None,
    max_steps: int = DEFAULT_MAX_STEPS,
    trace_db_path: Path | None = None,
) -> int:
    if max_steps < 1:
        raise ValueError("max_steps must be at least 1")
    sandbox = RepoSandbox(repo)
    client = OllamaClient(model=model)
    logger = TraceLogger(trace_db_path or sandbox.repo_root / DEFAULT_TRACE_DB)
    run_id = logger.start_run(str(sandbox.repo_root), client.model, question)
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": question},
    ]

    step_count = 0
    retry_count = 0
    total_latency_ms = 0.0
    token_rates: list[float] = []
    run_status = "error"
    exit_code = 1

    try:
        for step_num in range(1, max_steps + 1):
            request_started = time.perf_counter()
            try:
                action, retries, latency_ms, tokens_per_sec = client.next_action(messages)
            except (httpx.HTTPError, ValueError, RuntimeError) as exc:
                latency_ms = (time.perf_counter() - request_started) * 1_000
                failed_retries = (
                    exc.retries if isinstance(exc, InvalidAgentResponseError) else 0
                )
                retry_count += failed_retries
                step_count = step_num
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

            step_count = step_num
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
                print(action.answer)
                run_status = "completed"
                exit_code = 0
                break

            if not isinstance(action, ToolCallAction):
                raise TypeError(f"Unexpected agent action: {type(action).__name__}")

            print(f"[Tool] {action.tool}({action.args})", flush=True)
            approved: bool | None = None
            step_status = "success"
            result_preview = ""

            if action.tool == "propose_edit":
                try:
                    proposal = EditProposal.model_validate(action.args, strict=True)
                    proposal_result = sandbox.propose_edit(
                        proposal.path, proposal.old_text, proposal.new_text
                    )
                    if isinstance(proposal_result, str):
                        output = proposal_result
                        step_status = "error"
                    else:
                        diff = proposal_result["diff"]
                        print("\nProposed edit:\n")
                        print(diff or "(No textual changes proposed.)")
                        try:
                            answer = input("Apply this edit? [y/N]: ")
                        except EOFError:
                            answer = ""

                        if answer.strip().lower() == "y":
                            approved = True
                            try:
                                sandbox.apply_edit(
                                    proposal_result["path"],
                                    proposal_result["updated_content"],
                                )
                                output = "Edit applied successfully. Run pytest to verify."
                                step_status = "approved"
                            except (OSError, ValueError) as exc:
                                output = f"Tool error: {exc}"
                                step_status = "error"
                        else:
                            approved = False
                            output = (
                                "User rejected this edit. Do not retry the same change; "
                                "ask or explain instead."
                            )
                            step_status = "rejected"
                        result_preview = diff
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
                    args=_trace_args(action),
                    status=step_status,
                    retries=retries,
                    latency_ms=latency_ms,
                    tokens_per_sec=tokens_per_sec,
                    approved=approved,
                    result_preview=result_preview,
                ),
            )
            messages.append({"role": "user", "content": f"Tool result:\n{output}"})
        else:
            run_status = "max_steps"
            print(
                f"Agent stopped after {max_steps} steps without a final answer.",
                file=sys.stderr,
            )
    finally:
        logger.finish_run(run_id, run_status, step_count, total_latency_ms)
        average_rate = (
            f"{sum(token_rates) / len(token_rates):.1f}"
            if token_rates
            else "n/a"
        )
        print(
            f"Steps: {step_count} | Retries: {retry_count} | "
            f"Avg tok/s: {average_rate} | Trace saved"
        )

    return exit_code


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        sandbox = RepoSandbox(args.repo)
        if args.show_traces:
            trace_logger = TraceLogger(sandbox.repo_root / DEFAULT_TRACE_DB)
            print(format_recent_runs(trace_logger.get_recent_runs(limit=5)))
            return 0
        if not args.question:
            parser.error("question is required unless --show-traces is used")
        return run(args.question, args.repo, args.model, args.max_steps)
    except (httpx.HTTPError, OSError, ValueError, sqlite3.Error) as exc:
        print(f"localdev-agent error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
