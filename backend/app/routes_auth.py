"""Authentication endpoints: register, login, and current user profile."""

from datetime import datetime, timezone
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, status

from app.database import DatabaseManager, get_db, new_id
from app.schemas import AuthResponse, LoginRequest, RegisterRequest, UserPublic
from app.security import (
    create_access_token,
    get_current_user_claims,
    hash_password,
    verify_password,
)
from app.agent_presets import seed_default_agents_for_user

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_user_public(doc: Dict[str, Any]) -> UserPublic:
    return UserPublic(
        id=str(doc["_id"]),
        name=doc["name"],
        email=doc["email"],
        created_at=doc["created_at"],
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest,
    db: DatabaseManager = Depends(get_db),
) -> AuthResponse:
    """Register a new user account and provision starter specialized agents."""
    users = db.collection("users")
    normalized_email = payload.email.strip().lower()
    existing = await users.find_one({"email": normalized_email})
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user_id = new_id()
    now = _now_iso()
    user_doc = {
        "_id": user_id,
        "name": payload.name.strip(),
        "email": normalized_email,
        "password_hash": hash_password(payload.password),
        "created_at": now,
    }
    await users.insert_one(user_doc)

    # Seed specialized starter team so a new user can collaborate immediately.
    await seed_default_agents_for_user(db, user_id)

    token = create_access_token(
        subject=user_id,
        email=normalized_email,
        name=user_doc["name"],
    )
    return AuthResponse(access_token=token, user=_to_user_public(user_doc))


@router.post("/login", response_model=AuthResponse)
async def login(
    payload: LoginRequest,
    db: DatabaseManager = Depends(get_db),
) -> AuthResponse:
    """Authenticate user credentials and return a signed JWT token."""
    users = db.collection("users")
    normalized_email = payload.email.strip().lower()
    user_doc = await users.find_one({"email": normalized_email})
    if not user_doc or not verify_password(payload.password, user_doc.get("password_hash", "")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    token = create_access_token(
        subject=str(user_doc["_id"]),
        email=user_doc["email"],
        name=user_doc["name"],
    )
    return AuthResponse(access_token=token, user=_to_user_public(user_doc))


@router.get("/me", response_model=UserPublic)
async def get_me(
    claims: Dict[str, Any] = Depends(get_current_user_claims),
    db: DatabaseManager = Depends(get_db),
) -> UserPublic:
    """Return the authenticated user's profile."""
    users = db.collection("users")
    user_doc = await users.find_one({"_id": claims["sub"]})
    if not user_doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found.",
        )
    return _to_user_public(user_doc)
