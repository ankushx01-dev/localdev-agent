"""Read-only repository tools constrained to a single repository root."""

import os
import subprocess
from pathlib import Path
from typing import Callable


class RepoSandbox:
    """Expose read-only repository operations without leaving ``repo_root``."""

    _IGNORED_DIRECTORIES = {".git", "node_modules", "__pycache__", ".venv", "venv"}
    _OUTPUT_LIMIT = 4_000

    def __init__(self, repo_root: Path) -> None:
        self.repo_root = repo_root.resolve()
        if not self.repo_root.is_dir():
            raise NotADirectoryError(f"Repository root is not a directory: {self.repo_root}")

    def _safe_path(self, rel_path: str) -> Path:
        candidate = (self.repo_root / rel_path).resolve()
        try:
            candidate.relative_to(self.repo_root)
        except ValueError as exc:
            raise PermissionError(f"Path is outside the repository: {rel_path}") from exc
        return candidate

    def list_files(self, path: str = ".") -> str:
        directory = self._safe_path(path)
        if not directory.is_dir():
            raise NotADirectoryError(f"Not a directory: {path}")

        files: list[str] = []
        for current, directories, filenames in os.walk(directory, followlinks=False):
            directories[:] = sorted(
                name for name in directories if name not in self._IGNORED_DIRECTORIES
            )
            for filename in sorted(filenames):
                file_path = Path(current, filename)
                files.append(file_path.relative_to(self.repo_root).as_posix())
        return "\n".join(sorted(files))

    def read_file(
        self, path: str, start_line: int = 1, end_line: int = 120
    ) -> str:
        if start_line < 1 or end_line < start_line:
            raise ValueError("Line range must satisfy 1 <= start_line <= end_line")

        file_path = self._safe_path(path)
        if not file_path.is_file():
            raise FileNotFoundError(f"Not a file: {path}")

        lines = file_path.read_text(encoding="utf-8").splitlines()
        return "\n".join(
            f"{line_number}: {lines[line_number - 1]}"
            for line_number in range(start_line, min(end_line, len(lines)) + 1)
        )

    def git_diff(self) -> str:
        result = subprocess.run(
            ["git", "diff"],
            cwd=self.repo_root,
            shell=False,
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        return (result.stdout + result.stderr)[: self._OUTPUT_LIMIT]

    def run_pytest(self, target: str = "") -> str:
        command = ["pytest"]
        if target:
            command.append(str(self._safe_path(target)))

        result = subprocess.run(
            command,
            cwd=self.repo_root,
            shell=False,
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        return (result.stdout + result.stderr)[: self._OUTPUT_LIMIT]


TOOL_REGISTRY: dict[str, Callable[..., str]] = {
    "list_files": RepoSandbox.list_files,
    "read_file": RepoSandbox.read_file,
    "git_diff": RepoSandbox.git_diff,
    "run_pytest": RepoSandbox.run_pytest,
}

