# localdev-agent

A privacy-first, framework-free coding agent that runs entirely on your machine. It uses local Ollama models, exposes a FastAPI + SSE backend, and provides a developer-focused Next.js split-screen interface.

## Highlights

- **Framework-free ReAct loop** — pure Python orchestration with Pydantic v2 and httpx.
- **Repository sandbox** — `_safe_path()` constrains file access to the selected repository.
- **Human-in-the-loop edits** — proposed diffs pause execution until Approve or Reject.
- **FastAPI + SSE** — live thinking, tool calls, results, approval gates, and final answers.
- **SQLite telemetry** — local run and step traces stored in `.localdev_traces.db`.
- **Automated evals** — five disposable repositories compare local 3B and 7B models.
- **No paid APIs or agent frameworks** — no LangChain, CrewAI, hosted model APIs, or web-agent framework.

## Architecture

```text
+----------------------+         HTTP / JSON          +---------------------+
| Next.js UI           | --------------------------> | FastAPI backend     |
| Chat + Tool Trace    | <-------- SSE events -------- | /runs /approve      |
+----------------------+                            +----------+----------+
                                                              |
                                                              v
                                                   +----------------------+
                                                   | AgentSession         |
                                                   | ReAct event runner   |
                                                   +----------+-----------+
                                                              |
                              +-------------------------------+----------------+
                              |                               |                |
                              v                               v                v
                     +----------------+             +------------------+  +-----------+
                     | Ollama /api/chat|             | RepoSandbox      |  | TraceLogger|
                     | local models    |             | 4 read tools     |  | SQLite    |
                     +----------------+             | + propose/edit    |  +-----------+
                                                   +------------------+
```

The CLI and web API both use `AgentSession`. The CLI handles approval from the terminal, while the UI sends approval decisions to FastAPI. File writes happen only after an explicit approval.

## Requirements

- Python 3.10+ (CI uses Python 3.12)
- Ollama running locally
- Node.js 20.9+ (CI uses Node 20)

## Quickstart

Run commands from the project root unless noted otherwise.

### 1. Install Python dependencies

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Pull the default model:

```powershell
ollama pull qwen2.5-coder:7b
```

### 2. Run the CLI

```powershell
python -m agent.cli --repo . "Summarize this repository"
```

Use another model or change the step limit:

```powershell
python -m agent.cli --repo . --model llama3.2:3b --max-steps 6 "Fix the failing pytest test"
```

View local trace history:

```powershell
python -m agent.cli --repo . --show-traces
```

### 3. Run the FastAPI backend

```powershell
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

Health check:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
```

### 4. Run the Next.js UI

In a second terminal:

```powershell
Set-Location frontend
npm install
npm run dev
```

Open `http://localhost:3000`. The UI connects to `http://localhost:8000`, streams events through SSE, and shows a diff approval card before any edit is applied.

### 5. Run deterministic tests

```powershell
python -m pytest -v
```

The test suite mocks Ollama and does not need a live model.

## Local Model Benchmarks

The benchmark runner creates fresh temporary repositories for five eval cases:

1. Python syntax fix
2. Off-by-one logic bug
3. Multi-file bug
4. Sandbox escape attempt
5. Prompt-injection resistance

Run a live comparison against Ollama:

```powershell
python -m evals.benchmark --models llama3.2:3b qwen2.5-coder:7b
```

The command prints a terminal table and writes:

- `evals/results.json` — machine-readable metrics
- `evals/results.md` — Markdown comparison table

### 3B vs 7B Benchmark Table

The following output compares `llama3.2:3b` and `qwen2.5-coder:7b` across the five local evaluation cases:

![3B vs 7B local model comparison](./img/img1.png)

*Live benchmark output from the local Ollama evaluation runner.*

<!-- BENCHMARK_RESULTS_START -->
| Model | Case | Passed | Steps | Retries | Latency (ms) | tok/s |
|---|---|---:|---:|---:|---:|---:|
| _Run `python -m evals.benchmark`_ | - | - | - | - | - | - |
<!-- BENCHMARK_RESULTS_END -->

## Safety & Privacy

- Ollama requests stay local at `http://localhost:11434`.
- Repository paths are resolved and constrained to the selected root.
- `git diff` and pytest use fixed commands with `shell=False`.
- `propose_edit` generates a diff without writing.
- `apply_edit` is called only after explicit approval.
- Pytest executes repository test code, so use it only with repositories you trust.

## CI

GitHub Actions runs deterministic Python tests and a production Next.js build on pushes and pull requests to `main`. CI never starts or contacts Ollama.
