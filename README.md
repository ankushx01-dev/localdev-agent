# localdev-agent — Phase 2

localdev-agent is a local Python coding assistant that uses Ollama. Phase 2 adds a multi-step agent loop, approval-gated edit proposals, and local SQLite run traces. It still includes the Phase 1 repository-reading tools.

## Requirements

- Python 3.10+
- [Ollama](https://ollama.com/) running locally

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

## Phase 2 usage

```powershell
python -m agent.cli --repo C:\path\to\repository --max-steps 6 "Fix the typo in README.md"
```

When the agent proposes a change, the CLI displays a unified diff and asks `Apply this edit? [y/N]:`. Only a `y` response applies the proposed file content. Rejecting the proposal leaves the target file untouched. After an approved edit, the model is instructed to run pytest before its final answer.

Run traces are saved to `.localdev_traces.db` in the selected repository. View the five most recent runs with:

```powershell
python -m agent.cli --repo C:\path\to\repository --show-traces
```

## Safety notes

Repository paths are resolved and constrained to the selected root. There is no general shell tool; the retained command tools run fixed `git diff` and `pytest` commands. Pytest can execute repository code. The edit tool only proposes a diff; the CLI calls the file-writing method after explicit approval.

