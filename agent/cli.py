"""Command-line entry point for localdev-agent Phase 1."""
#runs coversation
import argparse
import subprocess
import sys
from pathlib import Path
from typing import Sequence

import httpx

from agent.llm import OllamaClient, SYSTEM_PROMPT
from agent.schemas import FinalAnswerAction, ToolCallAction
from agent.tools import TOOL_REGISTRY, RepoSandbox

MAX_STEPS = 5

#define cmd interface 
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Local, read-only coding assistant")
    parser.add_argument("--repo", type=Path, default=Path.cwd(), help="repository path")
    parser.add_argument("--model", help="Ollama model (or set OLLAMA_MODEL)")
    parser.add_argument("question", help="question about the repository")
    return parser


def run(question: str, repo: Path, model: str | None = None) -> int:
    sandbox = RepoSandbox(repo)
    client = OllamaClient(model=model)
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": question},
    ]

    for _ in range(MAX_STEPS):
        action = client.next_action(messages)
        if isinstance(action, FinalAnswerAction):
            print(action.answer)
            return 0
        if isinstance(action, ToolCallAction):
            print(f"[Tool] {action.tool}({action.args})", flush=True)
            try:
                output = TOOL_REGISTRY[action.tool](sandbox, **action.args)
            except (
                OSError,
                ValueError,
                TypeError,
                subprocess.SubprocessError,
            ) as exc:
                output = f"Tool error: {exc}"
            messages.append({"role": "user", "content": f"Tool result:\n{output}"})

    print(f"Agent stopped after {MAX_STEPS} steps without a final answer.", file=sys.stderr)
    return 1


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return run(args.question, args.repo, args.model)
    except (httpx.HTTPError, ValueError, NotADirectoryError) as exc:
        print(f"localdev-agent error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

