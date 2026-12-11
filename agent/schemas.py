"""Structured response models used by the localdev-agent assistant."""

from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ToolCallAction(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    action: Literal["call_tool"]
    tool: Literal["list_files", "read_file", "git_diff", "run_pytest"]
    args: dict[str, Any]
    thought: str


class FinalAnswerAction(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    action: Literal["final"]
    answer: str


AgentAction: TypeAlias = Annotated[
    ToolCallAction | FinalAnswerAction,
    Field(discriminator="action"),
]

