"""Pydantic request and response schemas for all platform endpoints."""

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


# --- Auth ---

class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=5, max_length=160)
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    password: str = Field(..., min_length=1, max_length=128)


class UserPublic(BaseModel):
    id: str
    name: str
    email: str
    created_at: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic


# --- Agents ---

AgentRoleType = Literal[
    "marketing",
    "finance",
    "research",
    "content_creation",
    "customer_support",
    "data_analysis",
    "custom",
]


class AgentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    role: str = Field(..., min_length=2, max_length=60)
    specialty: str = Field(default="", max_length=140)
    instructions: str = Field(..., min_length=5, max_length=2000)
    capabilities: List[str] = Field(default_factory=list, max_length=12)
    can_delegate: bool = True
    is_active: bool = True
    avatar_color: str = Field(default="#6366f1", max_length=20)


class AgentUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    role: Optional[str] = Field(default=None, min_length=2, max_length=60)
    specialty: Optional[str] = Field(default=None, max_length=140)
    instructions: Optional[str] = Field(default=None, min_length=5, max_length=2000)
    capabilities: Optional[List[str]] = Field(default=None, max_length=12)
    can_delegate: Optional[bool] = None
    is_active: Optional[bool] = None
    avatar_color: Optional[str] = Field(default=None, max_length=20)


class AgentOut(BaseModel):
    id: str
    user_id: str
    name: str
    role: str
    specialty: str
    instructions: str
    capabilities: List[str]
    can_delegate: bool
    is_active: bool
    avatar_color: str
    status: str = "idle"
    tasks_completed: int = 0
    created_at: str
    updated_at: str


class AgentPresetOut(BaseModel):
    key: str
    name: str
    role: str
    specialty: str
    instructions: str
    capabilities: List[str]
    avatar_color: str


# --- Tasks, Subtasks, Messages, Results, Approvals ---

class TaskCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=160)
    objective: str = Field(..., min_length=10, max_length=4000)
    agent_ids: List[str] = Field(default_factory=list)
    priority: Literal["low", "medium", "high", "critical"] = "medium"
    require_approval: bool = True
    auto_run: bool = False


class TaskInstructRequest(BaseModel):
    instruction: str = Field(..., min_length=2, max_length=2000)
    target_agent_id: Optional[str] = None
    trigger_revision: bool = False


class TaskApproveRequest(BaseModel):
    decision: Literal["approved", "rejected", "revision_requested"]
    notes: str = Field(default="", max_length=2000)


class SubtaskOut(BaseModel):
    id: str
    task_id: str
    user_id: str
    title: str
    description: str
    agent_id: str
    agent_name: str
    agent_role: str
    delegated_by_agent_id: Optional[str] = None
    delegated_by_name: Optional[str] = None
    depends_on: List[str] = Field(default_factory=list)
    status: str
    progress_pct: int = 0
    output: str = ""
    key_findings: List[str] = Field(default_factory=list)
    order: int = 0
    created_at: str
    updated_at: str


class MessageOut(BaseModel):
    id: str
    task_id: str
    user_id: str
    sender_type: Literal["agent", "human", "orchestrator"]
    sender_id: str
    sender_name: str
    sender_role: str
    recipient_id: Optional[str] = None
    recipient_name: str = "All Agents"
    message_type: Literal[
        "delegation",
        "handoff",
        "insight",
        "question",
        "critique",
        "instruction",
        "status",
    ]
    content: str
    subtask_id: Optional[str] = None
    created_at: str


class ResultOut(BaseModel):
    id: str
    task_id: str
    user_id: str
    summary: str
    final_document: str
    action_items: List[str] = Field(default_factory=list)
    contributing_agents: List[Dict[str, Any]] = Field(default_factory=list)
    version: int = 1
    created_at: str
    updated_at: str


class ApprovalOut(BaseModel):
    id: str
    task_id: str
    user_id: str
    decision: str
    notes: str
    reviewed_by: str
    created_at: str


class TaskOut(BaseModel):
    id: str
    user_id: str
    title: str
    objective: str
    agent_ids: List[str]
    priority: str
    require_approval: bool
    status: str
    progress_pct: int = 0
    current_phase: str = "Created"
    error_message: Optional[str] = None
    created_at: str
    updated_at: str


class TaskDetailOut(BaseModel):
    task: TaskOut
    agents: List[AgentOut]
    subtasks: List[SubtaskOut]
    messages: List[MessageOut]
    result: Optional[ResultOut] = None
    approvals: List[ApprovalOut]


class DashboardSummaryOut(BaseModel):
    total_agents: int
    active_agents: int
    total_tasks: int
    running_tasks: int
    pending_approval_tasks: int
    completed_tasks: int
    failed_tasks: int
    total_messages: int
    storage_mode: str
    ai_mode: str
