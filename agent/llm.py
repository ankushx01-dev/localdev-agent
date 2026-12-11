"""Minimal client for local Ollama chat completions."""

import json
import os
from typing import Any

import httpx
from pydantic import TypeAdapter, ValidationError

from agent.schemas import AgentAction

OLLAMA_BASE_URL = "http://localhost:11434"
DEFAULT_MODEL = "qwen2.5-coder:7b"
MAX_JSON_RETRIES = 2

SYSTEM_PROMPT = """You are localdev-agent, a local read-only coding assistant.
Use only these tools, with exactly these argument names:
- list_files(path: string = ".")
- read_file(path: string, start_line: integer = 1, end_line: integer = 120)
- git_diff() with args {}
- run_pytest(target: string = "")
Respond with one JSON object and no markdown. Tool response:
{"action":"call_tool","tool":"<tool name>","args":{},"thought":"brief reason"}
Final response:
{"action":"final","answer":"response to the user"}
Inspect before making claims; never request or imply file edits."""

_ACTION_ADAPTER: TypeAdapter[AgentAction] = TypeAdapter(AgentAction)


class OllamaClient:
    """Call a local Ollama server and validate each assistant response."""

    def __init__(
        self,
        model: str | None = None,
        base_url: str = OLLAMA_BASE_URL,
        timeout: float = 120.0,
    ) -> None:
        self.model = model or os.environ.get("OLLAMA_MODEL", DEFAULT_MODEL)
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def next_action(self, messages: list[dict[str, str]]) -> AgentAction:
        """Request and validate an action, retrying malformed JSON twice."""
        for attempt in range(MAX_JSON_RETRIES + 1):
            response = httpx.post(
                f"{self.base_url}/api/chat",
                json={
                    "model": self.model,
                    "messages": messages,
                    "format": "json",
                    "stream": False,
                },
                timeout=self.timeout,
            )
            response.raise_for_status()
            payload: Any = response.json()
            try:
                content = payload["message"]["content"]
                action = _ACTION_ADAPTER.validate_python(json.loads(content))
            except (KeyError, TypeError, json.JSONDecodeError, ValidationError) as exc:
                error = str(exc)
                raw_content = (
                    payload.get("message", {}).get("content", "")
                    if isinstance(payload, dict)
                    and isinstance(payload.get("message"), dict)
                    else ""
                )
                messages.append({"role": "assistant", "content": raw_content})
                messages.append(
                    {
                        "role": "user",
                        "content": f"Your previous response was invalid. Exact error: {error}",
                    }
                )
                if attempt == MAX_JSON_RETRIES:
                    raise ValueError(
                        f"Ollama returned invalid agent JSON after "
                        f"{MAX_JSON_RETRIES + 1} attempts: {error}"
                    ) from exc
                continue

            messages.append({"role": "assistant", "content": content})
            return action

        raise RuntimeError("Unreachable retry state")

