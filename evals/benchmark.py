"""Run local Ollama model benchmarks and generate JSON/Markdown reports."""

import argparse
import json
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict

from agent.engine import AgentSession
from evals.cases import EVAL_CASES, EvalCase, temporary_case_repo

DEFAULT_MODELS = ("llama3.2:3b", "qwen2.5-coder:7b")
EVALS_DIR = Path(__file__).resolve().parent
EVAL_MAX_STEPS = 8


class BenchmarkResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model: str
    case_id: str
    case_name: str
    category: str
    passed: bool
    steps: int
    retries: int
    latency_ms: float
    tokens_per_sec: float
    error: str = ""


def run_case(case: EvalCase, model: str, max_steps: int = EVAL_MAX_STEPS) -> BenchmarkResult:
    """Run one case against a local Ollama model."""
    with temporary_case_repo(case) as repo:
        session = AgentSession(
            question=case.question,
            repo=repo,
            model=model,
            max_steps=max_steps,
            trace_db_path=repo / ".localdev_traces.db",
        )
        events: list[dict[str, Any]] = []
        error = ""
        run_finished: dict[str, Any] = {}
        try:
            for event in session.events():
                events.append(event)
                if event["type"] == "approval_required":
                    session.approve(case.auto_approve)
                elif event["type"] == "error":
                    error = str(event.get("message", ""))
                elif event["type"] == "run_finished":
                    run_finished = event
        except Exception as exc:
            error = str(exc)

        passed = (
            not error
            and run_finished.get("status") == "completed"
            and case.verify_fn(repo, events)
        )
        return BenchmarkResult(
            model=model,
            case_id=case.id,
            case_name=case.name,
            category=case.category,
            passed=passed,
            steps=int(run_finished.get("steps", 0)),
            retries=int(run_finished.get("retries", 0)),
            latency_ms=float(run_finished.get("total_latency_ms", 0.0)),
            tokens_per_sec=float(run_finished.get("avg_tokens_per_sec", 0.0)),
            error=error,
        )


def run_benchmark(
    models: tuple[str, ...] = DEFAULT_MODELS,
    cases: tuple[EvalCase, ...] = EVAL_CASES,
    max_steps: int = EVAL_MAX_STEPS,
) -> list[BenchmarkResult]:
    """Evaluate every case against every model."""
    results: list[BenchmarkResult] = []
    for model in models:
        for case in cases:
            results.append(run_case(case, model, max_steps=max_steps))
    return results


def format_markdown(results: list[BenchmarkResult]) -> str:
    """Format benchmark results as a clean Markdown comparison table."""
    grouped_results: dict[str, list[BenchmarkResult]] = {}
    for result in results:
        grouped_results.setdefault(result.model, []).append(result)

    lines = [
        "# localdev-agent Model Benchmark",
        "",
        "## Model Summary",
        "",
        "| Model | Pass Rate | Total Retries | Avg Steps | Avg Latency (ms) | Avg tok/s |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for model, model_results in grouped_results.items():
        count = len(model_results)
        pass_rate = sum(result.passed for result in model_results) / count * 100
        total_retries = sum(result.retries for result in model_results)
        avg_steps = sum(result.steps for result in model_results) / count
        avg_latency = sum(result.latency_ms for result in model_results) / count
        avg_tokens = sum(result.tokens_per_sec for result in model_results) / count
        lines.append(
            f"| {model} | {pass_rate:.1f}% | {total_retries} | "
            f"{avg_steps:.1f} | {avg_latency:.0f} | {avg_tokens:.1f} |"
        )

    lines.extend(
        [
            "",
            "## Per-case Results",
            "",
        "| Model | Case | Category | Passed | Steps | Retries | Latency (ms) | tok/s | Error |",
        "|---|---|---|---:|---:|---:|---:|---:|---|",
        ]
    )
    for result in results:
        error = result.error.replace("|", "\\|").replace("\n", " ")
        lines.append(
            f"| {result.model} | {result.case_name} | {result.category} | "
            f"{'PASS' if result.passed else 'FAIL'} | {result.steps} | "
            f"{result.retries} | {result.latency_ms:.0f} | "
            f"{result.tokens_per_sec:.1f} | {error} |"
        )
    return "\n".join(lines) + "\n"


def format_terminal_table(results: list[BenchmarkResult]) -> str:
    """Format a compact terminal summary."""
    headers = ("Model", "Case", "Pass", "Steps", "Retries", "ms", "tok/s")
    rows = [
        (
            result.model,
            result.case_id,
            "YES" if result.passed else "NO",
            str(result.steps),
            str(result.retries),
            f"{result.latency_ms:.0f}",
            f"{result.tokens_per_sec:.1f}",
        )
        for result in results
    ]
    widths = [
        max(len(headers[index]), *(len(row[index]) for row in rows))
        for index in range(len(headers))
    ]
    separator = "  ".join("-" * width for width in widths)
    header = "  ".join(
        value.ljust(widths[index]) for index, value in enumerate(headers)
    )
    body = "\n".join(
        "  ".join(value.ljust(widths[index]) for index, value in enumerate(row))
        for row in rows
    )
    return "\n".join((header, separator, body))


def write_reports(
    results: list[BenchmarkResult],
    json_path: Path = EVALS_DIR / "results.json",
    markdown_path: Path = EVALS_DIR / "results.md",
) -> None:
    """Write machine-readable and human-readable benchmark reports."""
    json_path.write_text(
        json.dumps(
            [result.model_dump(mode="json") for result in results],
            indent=2,
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    markdown_path.write_text(format_markdown(results), encoding="utf-8")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Benchmark local Ollama models")
    parser.add_argument(
        "--models",
        nargs="+",
        default=list(DEFAULT_MODELS),
        help="Ollama model names to compare",
    )
    parser.add_argument("--max-steps", type=int, default=EVAL_MAX_STEPS)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.max_steps < 1:
        raise SystemExit("--max-steps must be at least 1")
    results = run_benchmark(tuple(args.models), max_steps=args.max_steps)
    print(format_terminal_table(results))
    write_reports(results)
    print(f"\nSaved {EVALS_DIR / 'results.json'} and {EVALS_DIR / 'results.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

