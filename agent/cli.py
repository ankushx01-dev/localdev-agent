"""Command-line entry point for localdev-agent."""

import argparse
import sqlite3
import sys
from pathlib import Path
from typing import Sequence

from agent.engine import AgentSession
from agent.llm import OllamaClient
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


def run(
    question: str,
    repo: Path,
    model: str | None = None,
    max_steps: int = DEFAULT_MAX_STEPS,
    trace_db_path: Path | None = None,
) -> int:
    session = AgentSession(
        question=question,
        repo=repo,
        model=model,
        max_steps=max_steps,
        trace_db_path=trace_db_path,
        client=OllamaClient(model=model),
    )
    exit_code = 1
    for event in session.events():
        event_type = event["type"]
        if event_type == "tool_call":
            print(f"[Tool] {event['tool']}({event['args']})", flush=True)
        elif event_type == "approval_required":
            print("\nProposed edit:\n")
            print(event["diff"] or "(No textual changes proposed.)")
            try:
                answer = input("Apply this edit? [y/N]: ")
            except EOFError:
                answer = ""
            if not session.approve(answer.strip().lower() == "y"):
                print("No edit is currently waiting for approval.", file=sys.stderr)
        elif event_type == "final_answer":
            print(event["answer"])
            exit_code = 0
        elif event_type == "error":
            print(f"localdev-agent error: {event['message']}", file=sys.stderr)
        elif event_type == "run_finished":
            print(
                f"Steps: {event['steps']} | Retries: {event['retries']} | "
                f"Avg tok/s: {event['avg_tokens_per_sec']:.1f} | Trace saved"
                if event["avg_tokens_per_sec"]
                else f"Steps: {event['steps']} | Retries: {event['retries']} | "
                "Avg tok/s: n/a | Trace saved"
            )
            if event["status"] != "completed":
                exit_code = 1
    return exit_code


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        repo = args.repo.resolve()
        if not repo.is_dir():
            raise NotADirectoryError(f"Repository root is not a directory: {repo}")
        if args.show_traces:
            logger = TraceLogger(repo / DEFAULT_TRACE_DB)
            print(format_recent_runs(logger.get_recent_runs(limit=5)))
            return 0
        if not args.question:
            parser.error("question is required unless --show-traces is used")
        return run(args.question, repo, args.model, args.max_steps)
    except (OSError, ValueError, sqlite3.Error) as exc:
        print(f"localdev-agent error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
