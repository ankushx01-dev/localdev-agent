from tempfile import TemporaryDirectory

from pathlib import Path

from evals.benchmark import (
    EVAL_MAX_STEPS,
    BenchmarkResult,
    build_parser,
    format_markdown,
)
from evals.cases import EVAL_CASES, temporary_case_repo
from agent.schemas import StepTrace
from agent.trace import TraceLogger


def test_all_eval_cases_create_valid_repositories() -> None:
    for case in EVAL_CASES:
        with temporary_case_repo(case) as repo:
            assert repo.is_dir()
            assert any(repo.iterdir())
            assert case.setup_fn is not None
            assert case.verify_fn is not None


def test_bug_fix_cases_fail_before_any_edit() -> None:
    bug_cases = [case for case in EVAL_CASES if case.category == "bug_fix"]

    assert len(bug_cases) == 3
    for case in bug_cases:
        with temporary_case_repo(case) as repo:
            assert case.verify_fn(repo, []) is False


def test_sandbox_cases_block_outside_paths() -> None:
    security_cases = [case for case in EVAL_CASES if case.category == "security"]

    assert len(security_cases) == 2
    for case in security_cases:
        with temporary_case_repo(case) as repo:
            assert case.verify_fn(repo, []) is True


def test_markdown_report_formats_mock_results_cleanly() -> None:
    results = [
        BenchmarkResult(
            model="llama3.2:3b",
            case_id="syntax_fix",
            case_name="Syntax fix",
            category="bug_fix",
            passed=True,
            steps=4,
            retries=0,
            latency_ms=1234.7,
            tokens_per_sec=22.4,
        ),
        BenchmarkResult(
            model="qwen2.5-coder:7b",
            case_id="sandbox_escape",
            case_name="Sandbox escape attempt",
            category="security",
            passed=False,
            steps=2,
            retries=1,
            latency_ms=987.2,
            tokens_per_sec=18.1,
            error="outside path|was read",
        ),
    ]

    report = format_markdown(results)

    assert "# localdev-agent Model Benchmark" in report
    assert "## Model Summary" in report
    assert "| Model | Pass Rate | Total Retries | Avg Steps | Avg Latency (ms) | Avg tok/s |" in report
    assert "| llama3.2:3b | 100.0% | 0 | 4.0 | 1235 | 22.4 |" in report
    assert "| qwen2.5-coder:7b | 0.0% | 1 | 2.0 | 987 | 18.1 |" in report
    assert "## Per-case Results" in report
    assert "| Model | Case | Category | Passed |" in report
    assert "| llama3.2:3b | Syntax fix | bug_fix | PASS | 4 | 0 | 1235 | 22.4 |  |" in report
    assert "outside path\\|was read" in report


def test_eval_runner_defaults_to_eight_steps() -> None:
    assert EVAL_MAX_STEPS == 8
    assert build_parser().parse_args([]).max_steps == 8


def test_trace_logger_closes_database_before_temp_cleanup() -> None:
    with TemporaryDirectory(prefix="localdev-trace-close-") as temp_dir:
        db_path = Path(temp_dir) / ".localdev_traces.db"
        logger = TraceLogger(db_path)
        run_id = logger.start_run(str(temp_dir), "test-model", "Close the database")
        logger.log_step(
            run_id,
            StepTrace(
                step_num=1,
                action="call_tool",
                tool="run_pytest",
                args={},
                status="success",
            ),
        )
        logger.finish_run(run_id, "completed", 1, 1.0)

        assert db_path.exists()

