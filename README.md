# localdev-agent — Phase 1

localdev-agent is a local, read-only Python coding assistant that uses Ollama. Phase 1 can list repository files, read file slices, inspect `git diff`, and run pytest. It does not edit files or send repository data to a hosted model service.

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

## Phase 1 safety

Repository paths are resolved and constrained to the selected root. The available tools are read-only; `run_pytest` invokes pytest locally and `git_diff` reads the working-tree diff. No file-editing tools, web service, or web UI are included.

