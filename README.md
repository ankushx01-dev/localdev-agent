# localdev-agent — Phase 3

localdev-agent is a local Python coding assistant that uses Ollama. Phase 3 adds a FastAPI backend with Server-Sent Events and a Next.js split-screen interface. It retains the multi-step CLI, repository tools, approval-gated edit proposals, and local SQLite traces.

## Requirements

- Python 3.10+
- [Ollama](https://ollama.com/) running locally
- Node.js 20.9+

## Quickstart

From this directory, install the dependencies and download the default model:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
ollama pull qwen2.5-coder:7b
```

Ask a question about a repository:

```powershell
python -m agent.cli --repo C:\path\to\repository "Summarize the current changes"
```

Set `OLLAMA_MODEL` or pass `--model` to use another locally available Ollama model:

```powershell
$env:OLLAMA_MODEL = "qwen2.5-coder:7b"
python -m agent.cli --repo C:\path\to\repository "What tests are present?"
```

The Ollama endpoint defaults to `http://localhost:11434`. From this directory, run the unit tests with:

```powershell
python -m pytest
```

## CLI usage

```powershell
python -m agent.cli --repo C:\path\to\repository --max-steps 6 "Fix the typo in README.md"
```

When the agent proposes a change, the CLI displays a unified diff and asks `Apply this edit? [y/N]:`. Only a `y` response applies the proposed file content. Rejecting the proposal leaves the target file untouched. After an approved edit, the model is instructed to run pytest before its final answer.

Run traces are saved to `.localdev_traces.db` in the selected repository. View the five most recent runs with:

```powershell
python -m agent.cli --repo C:\path\to\repository --show-traces
```

## Run the Phase 3 web app

Install the Python dependencies in the project virtual environment:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

In the first PowerShell terminal, start the FastAPI backend from the project root:

```powershell
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

In a second terminal, install frontend dependencies and start Next.js:

```powershell
Set-Location frontend
npm install
npm run dev
```

Open `http://localhost:3000`. Ollama must be running locally at `http://localhost:11434`, with the selected model available. The UI connects to the API at `http://localhost:8000`.

The UI streams run events through SSE. When the agent proposes an edit, the diff appears in the right pane and execution pauses. Only selecting **Approve & Apply** sends an approval decision that permits the edit; **Reject** resumes without writing the proposal.

## Safety notes

Repository paths are resolved and constrained to the selected root. There is no general shell tool; the command tools run fixed `git diff` and `pytest` commands. Pytest can execute repository code. Proposed edits are only written after an explicit approval decision. The API binds locally when run with the command above and enables CORS only for `http://localhost:3000`.

## Tests

```powershell
python -m pytest
```

