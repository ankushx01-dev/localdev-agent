"""Validated model actions and trace records for localdev-agent."""

from typing import Annotated, Any, Literal, TypeAlias

from pydantic import BaseModel, ConfigDict, Field


class ToolCallAction(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    action: Literal["call_tool"]
    tool: Literal[
        "list_files", "read_file", "git_diff", "run_pytest", "propose_edit"
    ]
    args: dict[str, Any]
    thought: str


class EditProposal(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    path: str
    old_text: str
    new_text: str
    reason: str


class FinalAnswerAction(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    action: Literal["final"]
    answer: str


class StepTrace(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    step_num: int
    action: str
    tool: str
    args: dict[str, Any]
    status: str
    retries: int = 0
    latency_ms: float = 0.0
    tokens_per_sec: float = 0.0
    approved: bool | None = None
    result_preview: str = ""


class RunTrace(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    id: int
    repo_path: str
    model: str
    question: str
    status: str
    total_steps: int
    total_latency_ms: float
    created_at: str
    steps: list[StepTrace] = Field(default_factory=list)


AgentAction: TypeAlias = Annotated[
    ToolCallAction | FinalAnswerAction,
    Field(discriminator="action"),
]

