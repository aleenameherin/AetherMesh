"""Integration tests for auth, agent management, multi-agent collaboration, and approvals."""

import asyncio
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import Settings
from app.database import DatabaseManager, get_db
from app.main import create_app


@pytest.fixture()
def client(tmp_path: Path):
    settings = Settings(
        storage_backend="local",
        local_data_dir=str(tmp_path / "db"),
        ai_provider="mock",
        jwt_secret="test-secret-key-for-unit-tests-123456",
    )
    test_db = DatabaseManager(settings=settings)
    asyncio.run(test_db.connect())

    app = create_app()
    app.dependency_overrides[get_db] = lambda: test_db

    with TestClient(app) as tc:
        yield tc

    asyncio.run(test_db.disconnect())


def test_health_and_auth_provisions_default_agents(client: TestClient):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    reg = client.post(
        "/api/auth/register",
        json={
            "name": "Test Lead",
            "email": "lead@example.com",
            "password": "password123",
        },
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["access_token"]
    headers = {"Authorization": f"Bearer {data['access_token']}"}

    agents_resp = client.get("/api/agents", headers=headers)
    assert agents_resp.status_code == 200
    agents = agents_resp.json()
    assert len(agents) == 6
    roles = {a["role"] for a in agents}
    assert {
        "research",
        "data_analysis",
        "finance",
        "marketing",
        "content_creation",
        "customer_support",
    }.issubset(roles)


def test_multi_agent_collaboration_delegation_and_approval(client: TestClient):
    reg = client.post(
        "/api/auth/register",
        json={
            "name": "Supervisor",
            "email": "supervisor@example.com",
            "password": "password123",
        },
    )
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Create a custom agent too
    created_agent = client.post(
        "/api/agents",
        headers=headers,
        json={
            "name": "Legal Guard",
            "role": "custom",
            "specialty": "Compliance and contract review",
            "instructions": "Review deliverables for regulatory and privacy risks.",
            "capabilities": ["Compliance", "Privacy"],
            "can_delegate": False,
        },
    )
    assert created_agent.status_code == 201

    # Create and run task
    task_resp = client.post(
        "/api/tasks",
        headers=headers,
        json={
            "title": "Launch AI Collaboration Suite",
            "objective": "Plan market research, ROI budget, GTM launch messaging, and support readiness.",
            "priority": "high",
            "require_approval": True,
            "auto_run": False,
        },
    )
    assert task_resp.status_code == 201
    task_id = task_resp.json()["id"]

    # Post human instruction before running
    instruct_resp = client.post(
        f"/api/tasks/{task_id}/instruct",
        headers=headers,
        json={"instruction": "Prioritize self-serve onboarding and transparent pricing."},
    )
    assert instruct_resp.status_code == 201

    run_resp = client.post(f"/api/tasks/{task_id}/run", headers=headers)
    assert run_resp.status_code == 200

    # Wait briefly for background asyncio task to finish
    import time

    detail = None
    for _ in range(40):
        detail_resp = client.get(f"/api/tasks/{task_id}", headers=headers)
        assert detail_resp.status_code == 200
        detail = detail_resp.json()
        if detail["task"]["status"] in ("awaiting_approval", "completed", "failed"):
            break
        time.sleep(0.1)

    assert detail is not None
    assert detail["task"]["status"] == "awaiting_approval"
    assert len(detail["subtasks"]) >= 7
    assert any(st["delegated_by_name"] is not None for st in detail["subtasks"])
    assert len(detail["messages"]) > 0
    assert detail["result"] is not None
    assert detail["result"]["final_document"]

    # Human approval
    approve_resp = client.post(
        f"/api/tasks/{task_id}/approve",
        headers=headers,
        json={"decision": "approved", "notes": "Looks solid for Q1 rollout."},
    )
    assert approve_resp.status_code == 200
    assert approve_resp.json()["status"] == "completed"


def test_user_isolation(client: TestClient):
    u1 = client.post(
        "/api/auth/register",
        json={"name": "User One", "email": "u1@example.com", "password": "password123"},
    ).json()
    u2 = client.post(
        "/api/auth/register",
        json={"name": "User Two", "email": "u2@example.com", "password": "password123"},
    ).json()

    t1 = client.post(
        "/api/tasks",
        headers={"Authorization": f"Bearer {u1['access_token']}"},
        json={
            "title": "Private Task",
            "objective": "Confidential roadmap analysis for User One only.",
            "auto_run": False,
        },
    ).json()

    forbidden = client.get(
        f"/api/tasks/{t1['id']}",
        headers={"Authorization": f"Bearer {u2['access_token']}"},
    )
    assert forbidden.status_code == 404
