"""Agent management endpoints: list, presets, create, update, delete."""

from datetime import datetime, timezone
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.agent_presets import AGENT_PRESETS
from app.database import DatabaseManager, get_db, new_id
from app.schemas import AgentCreate, AgentOut, AgentPresetOut, AgentUpdate
from app.security import get_current_user_claims

router = APIRouter(prefix="/api/agents", tags=["Agents"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def to_agent_out(doc: Dict[str, Any]) -> AgentOut:
    return AgentOut(
        id=str(doc["_id"]),
        user_id=str(doc["user_id"]),
        name=doc["name"],
        role=doc["role"],
        specialty=doc.get("specialty", ""),
        instructions=doc["instructions"],
        capabilities=list(doc.get("capabilities", [])),
        can_delegate=bool(doc.get("can_delegate", True)),
        is_active=bool(doc.get("is_active", True)),
        avatar_color=doc.get("avatar_color", "#6366f1"),
        status=doc.get("status", "idle"),
        tasks_completed=int(doc.get("tasks_completed", 0)),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


@router.get("/presets", response_model=List[AgentPresetOut])
async def list_agent_presets() -> List[AgentPresetOut]:
    """Return built-in specialized agent role templates."""
    return [AgentPresetOut(**preset) for preset in AGENT_PRESETS]


@router.get("", response_model=List[AgentOut])
async def list_agents(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> List[AgentOut]:
    """List all agents owned by the authenticated user."""
    docs = await db.collection("agents").find_many(
        {"user_id": claims["sub"]},
        sort=[("created_at", 1)],
        skip=skip,
        limit=limit,
    )
    return [to_agent_out(doc) for doc in docs]


@router.post("", response_model=AgentOut, status_code=status.HTTP_201_CREATED)
async def create_agent(
    payload: AgentCreate,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> AgentOut:
    """Create a new specialized AI agent for the authenticated user."""
    now = _now_iso()
    doc = {
        "_id": new_id(),
        "user_id": claims["sub"],
        "name": payload.name.strip(),
        "role": payload.role.strip().lower().replace(" ", "_"),
        "specialty": payload.specialty.strip(),
        "instructions": payload.instructions.strip(),
        "capabilities": [c.strip() for c in payload.capabilities if c.strip()],
        "can_delegate": payload.can_delegate,
        "is_active": payload.is_active,
        "avatar_color": payload.avatar_color,
        "status": "idle",
        "tasks_completed": 0,
        "created_at": now,
        "updated_at": now,
    }
    await db.collection("agents").insert_one(doc)
    return to_agent_out(doc)


@router.patch("/{agent_id}", response_model=AgentOut)
async def update_agent(
    agent_id: str,
    payload: AgentUpdate,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> AgentOut:
    """Update an existing agent owned by the authenticated user."""
    agents_col = db.collection("agents")
    existing = await agents_col.find_one({"_id": agent_id, "user_id": claims["sub"]})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found.")

    updates: Dict[str, Any] = {"updated_at": _now_iso()}
    if payload.name is not None:
        updates["name"] = payload.name.strip()
    if payload.role is not None:
        updates["role"] = payload.role.strip().lower().replace(" ", "_")
    if payload.specialty is not None:
        updates["specialty"] = payload.specialty.strip()
    if payload.instructions is not None:
        updates["instructions"] = payload.instructions.strip()
    if payload.capabilities is not None:
        updates["capabilities"] = [c.strip() for c in payload.capabilities if c.strip()]
    if payload.can_delegate is not None:
        updates["can_delegate"] = payload.can_delegate
    if payload.is_active is not None:
        updates["is_active"] = payload.is_active
    if payload.avatar_color is not None:
        updates["avatar_color"] = payload.avatar_color

    await agents_col.update_one({"_id": agent_id, "user_id": claims["sub"]}, {"$set": updates})
    updated = await agents_col.find_one({"_id": agent_id, "user_id": claims["sub"]})
    return to_agent_out(updated)


@router.delete("/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_agent(
    agent_id: str,
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> None:
    """Delete an agent owned by the authenticated user."""
    deleted = await db.collection("agents").delete_one({"_id": agent_id, "user_id": claims["sub"]})
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found.")
