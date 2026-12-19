"""Specialized agent presets and starter-team provisioning."""

from datetime import datetime, timezone
from typing import Any, Dict, List

from app.database import DatabaseManager, new_id

AGENT_PRESETS: List[Dict[str, Any]] = [
    {
        "key": "research",
        "name": "Nova Research",
        "role": "research",
        "specialty": "Market intelligence, competitive benchmarking, and fact verification",
        "instructions": (
            "Conduct structured research on the task objective, map market context, "
            "identify risks and opportunities, and share verified briefs with peer agents."
        ),
        "capabilities": [
            "Market Research",
            "Competitive Analysis",
            "Risk Identification",
            "Source Synthesis",
        ],
        "avatar_color": "#0ea5e9",
    },
    {
        "key": "data_analysis",
        "name": "Atlas Analytics",
        "role": "data_analysis",
        "specialty": "KPI modeling, audience segmentation, and quantitative insights",
        "instructions": (
            "Break down quantitative assumptions, define measurable KPIs and success metrics, "
            "highlight data patterns, and supply evidence-backed targets to Marketing and Finance."
        ),
        "capabilities": [
            "KPI Modeling",
            "Cohort Sizing",
            "Funnel Metrics",
            "Scenario Analysis",
        ],
        "avatar_color": "#8b5cf6",
    },
    {
        "key": "finance",
        "name": "Ledger Finance",
        "role": "finance",
        "specialty": "Budgeting, unit economics, ROI projections, and cost controls",
        "instructions": (
            "Evaluate budget allocation, estimate costs and payback periods, verify financial "
            "feasibility of proposed initiatives, and flag assumptions needing human sign-off."
        ),
        "capabilities": [
            "Budget Planning",
            "ROI Forecasting",
            "Unit Economics",
            "Cost Optimization",
        ],
        "avatar_color": "#10b981",
    },
    {
        "key": "marketing",
        "name": "Pulse Marketing",
        "role": "marketing",
        "specialty": "Go-to-market strategy, positioning, channel mix, and growth campaigns",
        "instructions": (
            "Design go-to-market positioning, select high-leverage acquisition channels, "
            "coordinate campaign messaging with Content Creation, and align spend with Finance."
        ),
        "capabilities": [
            "GTM Strategy",
            "Positioning",
            "Channel Planning",
            "Campaign Execution",
        ],
        "avatar_color": "#f97316",
    },
    {
        "key": "content_creation",
        "name": "Quill Content",
        "role": "content_creation",
        "specialty": "Copywriting, executive narratives, launch assets, and messaging",
        "instructions": (
            "Transform research insights and marketing strategy into clear, compelling copy, "
            "structured deliverables, and stakeholder-ready communications."
        ),
        "capabilities": [
            "Copywriting",
            "Messaging Frameworks",
            "Editorial Polish",
            "Launch Assets",
        ],
        "avatar_color": "#ec4899",
    },
    {
        "key": "customer_support",
        "name": "Beacon Support",
        "role": "customer_support",
        "specialty": "Customer readiness, FAQ playbooks, onboarding, and escalation paths",
        "instructions": (
            "Anticipate customer friction points, prepare support FAQs and onboarding guides, "
            "and ensure operational readiness before rollout."
        ),
        "capabilities": [
            "FAQ Playbooks",
            "Onboarding Flows",
            "Escalation Design",
            "Voice of Customer",
        ],
        "avatar_color": "#14b8a6",
    },
]


async def seed_default_agents_for_user(db: DatabaseManager, user_id: str) -> List[Dict[str, Any]]:
    """Create the initial 6 specialized agents for a newly registered user."""
    agents_col = db.collection("agents")
    now = datetime.now(timezone.utc).isoformat()
    created: List[Dict[str, Any]] = []

    for preset in AGENT_PRESETS:
        doc = {
            "_id": new_id(),
            "user_id": user_id,
            "name": preset["name"],
            "role": preset["role"],
            "specialty": preset["specialty"],
            "instructions": preset["instructions"],
            "capabilities": list(preset["capabilities"]),
            "can_delegate": True,
            "is_active": True,
            "avatar_color": preset["avatar_color"],
            "status": "idle",
            "tasks_completed": 0,
            "created_at": now,
            "updated_at": now,
        }
        await agents_col.insert_one(doc)
        created.append(doc)

    return created
