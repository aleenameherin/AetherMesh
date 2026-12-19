"""Task, orchestration, human instruction, approval, and dashboard endpoints."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.ai_client import AIClient
from app.database import DatabaseManager, get_db, new_id
from app.orchestrator import MultiAgentOrchestrator
from app.routes_agents import to_agent_out
from app.schemas import (
    ApprovalOut,
    DashboardSummaryOut,
    MessageOut,
    ResultOut,
    SubtaskOut,
    TaskApproveRequest,
    TaskCreate,
    TaskDetailOut,
    TaskInstructRequest,
    TaskOut,
)
from app.security import get_current_user_claims

router = APIRouter(prefix="/api", tags=["Tasks & Collaboration"])
_orchestrator_instance: Optional[MultiAgentOrchestrator] = None


def get_orchestrator(db: DatabaseManager = Depends(get_db)) -> MultiAgentOrchestrator:
    global _orchestrator_instance
    if _orchestrator_instance is None or _orchestrator_instance.db is not db:
        _orchestrator_instance = MultiAgentOrchestrator(db=db, ai_client=AIClient())
    return _orchestrator_instance


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_task_out(doc: Dict[str, Any]) -> TaskOut:
    return TaskOut(
        id=str(doc["_id"]),
        user_id=str(doc["user_id"]),
        title=doc["title"],
        objective=doc["objective"],
        agent_ids=list(doc.get("agent_ids", [])),
        priority=doc.get("priority", "medium"),
        require_approval=bool(doc.get("require_approval", True)),
        status=doc.get("status", "created"),
        progress_pct=int(doc.get("progress_pct", 0)),
        current_phase=doc.get("current_phase", "Created"),
        error_message=doc.get("error_message") or None,
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


def _to_subtask_out(doc: Dict[str, Any]) -> SubtaskOut:
    return SubtaskOut(
        id=str(doc["_id"]),
        task_id=str(doc["task_id"]),
        user_id=str(doc["user_id"]),
        title=doc["title"],
        description=doc["description"],
        agent_id=str(doc["agent_id"]),
        agent_name=doc["agent_name"],
        agent_role=doc["agent_role"],
        delegated_by_agent_id=doc.get("delegated_by_agent_id"),
        delegated_by_name=doc.get("delegated_by_name"),
        depends_on=list(doc.get("depends_on", [])),
        status=doc.get("status", "pending"),
        progress_pct=int(doc.get("progress_pct", 0)),
        output=doc.get("output", ""),
        key_findings=list(doc.get("key_findings", [])),
        order=int(doc.get("order", 0)),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


def _to_message_out(doc: Dict[str, Any]) -> MessageOut:
    return MessageOut(
        id=str(doc["_id"]),
        task_id=str(doc["task_id"]),
        user_id=str(doc["user_id"]),
        sender_type=doc["sender_type"],
        sender_id=str(doc["sender_id"]),
        sender_name=doc["sender_name"],
        sender_role=doc["sender_role"],
        recipient_id=doc.get("recipient_id"),
        recipient_name=doc.get("recipient_name", "All Agents"),
        message_type=doc["message_type"],
        content=doc["content"],
        subtask_id=doc.get("subtask_id"),
        created_at=doc["created_at"],
    )


def _to_result_out(doc: Dict[str, Any]) -> ResultOut:
    return ResultOut(
        id=str(doc["_id"]),
        task_id=str(doc["task_id"]),
        user_id=str(doc["user_id"]),
        summary=doc["summary"],
        final_document=doc["final_document"],
        action_items=list(doc.get("action_items", [])),
        contributing_agents=list(doc.get("contributing_agents", [])),
        version=int(doc.get("version", 1)),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


def _to_approval_out(doc: Dict[str, Any]) -> ApprovalOut:
    return ApprovalOut(
        id=str(doc["_id"]),
        task_id=str(doc["task_id"]),
        user_id=str(doc["user_id"]),
        decision=doc["decision"],
        notes=doc.get("notes", ""),
        reviewed_by=doc.get("reviewed_by", ""),
        created_at=doc["created_at"],
    )


@router.get("/dashboard/summary", response_model=DashboardSummaryOut)
async def get_dashboard_summary(
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> DashboardSummaryOut:
    """Return high-level workspace telemetry for the authenticated user."""
    uid = claims["sub"]
    agents = await db.collection("agents").find_many({"user_id": uid})
    tasks = await db.collection("tasks").find_many({"user_id": uid})
    total_messages = await db.collection("messages").count_documents({"user_id": uid})

    ai_client = AIClient()
    return DashboardSummaryOut(
        total_agents=len(agents),
        active_agents=sum(1 for a in agents if a.get("is_active", True)),
        total_tasks=len(tasks),
        running_tasks=sum(1 for t in tasks if t.get("status") == "running"),
        pending_approval_tasks=sum(1 for t in tasks if t.get("status") == "awaiting_approval"),
        completed_tasks=sum(1 for t in tasks if t.get("status") == "completed"),
        failed_tasks=sum(1 for t in tasks if t.get("status") == "failed"),
        total_messages=total_messages,
        storage_mode=db.mode,
        ai_mode=ai_client.active_provider,
    )


@router.get("/tasks", response_model=List[TaskOut])
async def list_tasks(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> List[TaskOut]:
    """List all tasks belonging to the authenticated user."""
    docs = await db.collection("tasks").find_many(
        {"user_id": claims["sub"]},
        sort=[("created_at", -1)],
        skip=skip,
        limit=limit,
    )
    return [_to_task_out(doc) for doc in docs]


@router.post("/tasks", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskCreate,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
    orchestrator: MultiAgentOrchestrator = Depends(get_orchestrator),
) -> TaskOut:
    """Create a new collaborative objective and optionally start execution immediately."""
    uid = claims["sub"]
    # Validate requested agent IDs belong to the current user
    valid_agent_ids: List[str] = []
    if payload.agent_ids:
        user_agents = await db.collection("agents").find_many({"user_id": uid})
        owned_ids = {str(a["_id"]) for a in user_agents}
        for aid in payload.agent_ids:
            if aid not in owned_ids:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Unknown or unauthorized agent id: {aid}",
                )
            if aid not in valid_agent_ids:
                valid_agent_ids.append(aid)

    now = _now_iso()
    task_id = new_id()
    task_doc = {
        "_id": task_id,
        "user_id": uid,
        "title": payload.title.strip(),
        "objective": payload.objective.strip(),
        "agent_ids": valid_agent_ids,
        "priority": payload.priority,
        "require_approval": payload.require_approval,
        "status": "created",
        "progress_pct": 0,
        "current_phase": "Ready to launch",
        "error_message": "",
        "created_at": now,
        "updated_at": now,
    }
    await db.collection("tasks").insert_one(task_doc)

    if payload.auto_run:
        orchestrator.start_task_background(task_id=task_id, user_id=uid)
        task_doc["status"] = "running"
        task_doc["current_phase"] = "Starting multi-agent workflow"

    return _to_task_out(task_doc)


@router.get("/tasks/{task_id}", response_model=TaskDetailOut)
async def get_task_detail(
    task_id: str,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> TaskDetailOut:
    """Return full task workspace state: task, agents, subtasks, messages, result, and approvals."""
    uid = claims["sub"]
    task_doc = await db.collection("tasks").find_one({"_id": task_id, "user_id": uid})
    if not task_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")

    agents_docs = await db.collection("agents").find_many({"user_id": uid}, sort=[("created_at", 1)])
    subtasks_docs = await db.collection("subtasks").find_many(
        {"task_id": task_id, "user_id": uid},
        sort=[("order", 1)],
    )
    messages_docs = await db.collection("messages").find_many(
        {"task_id": task_id, "user_id": uid},
        sort=[("created_at", 1)],
        limit=500,
    )
    result_doc = await db.collection("results").find_one({"task_id": task_id, "user_id": uid})
    approvals_docs = await db.collection("approvals").find_many(
        {"task_id": task_id, "user_id": uid},
        sort=[("created_at", -1)],
    )

    return TaskDetailOut(
        task=_to_task_out(task_doc),
        agents=[to_agent_out(a) for a in agents_docs],
        subtasks=[_to_subtask_out(s) for s in subtasks_docs],
        messages=[_to_message_out(m) for m in messages_docs],
        result=_to_result_out(result_doc) if result_doc else None,
        approvals=[_to_approval_out(ap) for ap in approvals_docs],
    )


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: str,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> None:
    """Delete a task and its associated subtasks, messages, results, and approvals."""
    uid = claims["sub"]
    deleted = await db.collection("tasks").delete_one({"_id": task_id, "user_id": uid})
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    for col_name in ("subtasks", "messages", "results", "approvals"):
        await db.collection(col_name).delete_many({"task_id": task_id, "user_id": uid})


@router.post("/tasks/{task_id}/run", response_model=TaskOut)
async def run_task_workflow(
    task_id: str,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
    orchestrator: MultiAgentOrchestrator = Depends(get_orchestrator),
) -> TaskOut:
    """Start or re-run the multi-agent collaboration workflow asynchronously."""
    uid = claims["sub"]
    task_doc = await db.collection("tasks").find_one({"_id": task_id, "user_id": uid})
    if not task_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")

    started = orchestrator.start_task_background(task_id=task_id, user_id=uid)
    if started:
        await db.collection("tasks").update_one(
            {"_id": task_id, "user_id": uid},
            {
                "$set": {
                    "status": "running",
                    "current_phase": "Launching multi-agent workflow",
                    "updated_at": _now_iso(),
                }
            },
        )
    updated = await db.collection("tasks").find_one({"_id": task_id, "user_id": uid})
    return _to_task_out(updated)


@router.post("/tasks/{task_id}/instruct", response_model=MessageOut, status_code=status.HTTP_201_CREATED)
async def post_human_instruction(
    task_id: str,
    payload: TaskInstructRequest,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
    orchestrator: MultiAgentOrchestrator = Depends(get_orchestrator),
) -> MessageOut:
    """Post a human instruction into the agent collaboration channel and optionally trigger a revision."""
    uid = claims["sub"]
    task_doc = await db.collection("tasks").find_one({"_id": task_id, "user_id": uid})
    if not task_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")

    recipient_name = "All Agents"
    if payload.target_agent_id:
        agent = await db.collection("agents").find_one(
            {"_id": payload.target_agent_id, "user_id": uid}
        )
        if not agent:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target agent not found.")
        recipient_name = agent["name"]

    msg_doc = {
        "_id": new_id(),
        "task_id": task_id,
        "user_id": uid,
        "sender_type": "human",
        "sender_id": uid,
        "sender_name": claims.get("name", "Human Supervisor"),
        "sender_role": "human_supervisor",
        "recipient_id": payload.target_agent_id,
        "recipient_name": recipient_name,
        "message_type": "instruction",
        "content": payload.instruction.strip(),
        "subtask_id": None,
        "created_at": _now_iso(),
    }
    await db.collection("messages").insert_one(msg_doc)

    if payload.trigger_revision:
        orchestrator.start_task_background(
            task_id=task_id,
            user_id=uid,
            revision_note=payload.instruction.strip(),
        )

    return _to_message_out(msg_doc)


@router.post("/tasks/{task_id}/approve", response_model=TaskOut)
async def approve_task_result(
    task_id: str,
    payload: TaskApproveRequest,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
    orchestrator: MultiAgentOrchestrator = Depends(get_orchestrator),
) -> TaskOut:
    """Approve, reject, or request revision on a consolidated multi-agent result."""
    uid = claims["sub"]
    task_doc = await db.collection("tasks").find_one({"_id": task_id, "user_id": uid})
    if not task_doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")

    now = _now_iso()
    approval_doc = {
        "_id": new_id(),
        "task_id": task_id,
        "user_id": uid,
        "decision": payload.decision,
        "notes": payload.notes.strip(),
        "reviewed_by": claims.get("name", claims.get("email", "Supervisor")),
        "created_at": now,
    }
    await db.collection("approvals").insert_one(approval_doc)

    await db.collection("messages").insert_one(
        {
            "_id": new_id(),
            "task_id": task_id,
            "user_id": uid,
            "sender_type": "human",
            "sender_id": uid,
            "sender_name": claims.get("name", "Human Supervisor"),
            "sender_role": "human_supervisor",
            "recipient_id": None,
            "recipient_name": "All Agents",
            "message_type": "instruction",
            "content": f"Human review decision: {payload.decision.upper()}."
            + (f" Notes: {payload.notes.strip()}" if payload.notes.strip() else ""),
            "subtask_id": None,
            "created_at": now,
        }
    )

    if payload.decision == "approved":
        new_status = "completed"
        phase = "Approved & Completed"
    elif payload.decision == "rejected":
        new_status = "rejected"
        phase = "Rejected by Human Reviewer"
    else:
        new_status = "running"
        phase = "Revision requested — re-running agents"

    await db.collection("tasks").update_one(
        {"_id": task_id, "user_id": uid},
        {"$set": {"status": new_status, "current_phase": phase, "updated_at": now}},
    )

    if payload.decision == "revision_requested":
        orchestrator.start_task_background(
            task_id=task_id,
            user_id=uid,
            revision_note=payload.notes.strip(),
        )

    updated = await db.collection("tasks").find_one({"_id": task_id, "user_id": uid})
    return _to_task_out(updated)
