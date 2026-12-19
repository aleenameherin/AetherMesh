"""AI model client supporting Gemini, OpenAI, and a rich deterministic fallback."""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

import httpx

from app.config import Settings, get_settings


class AIClient:
    """Unified async text/JSON generation client for multi-agent orchestration."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()

    @property
    def active_provider(self) -> str:
        pref = self.settings.ai_provider.lower()
        if pref == "gemini" and self.settings.gemini_api_key:
            return "gemini"
        if pref == "openai" and self.settings.openai_api_key:
            return "openai"
        if pref == "auto":
            if self.settings.gemini_api_key:
                return "gemini"
            if self.settings.openai_api_key:
                return "openai"
        return "local-simulator"

    async def generate_text(self, system_prompt: str, user_prompt: str) -> Optional[str]:
        """Call configured LLM provider; return None when running in local-simulator mode."""
        provider = self.active_provider
        if provider == "gemini":
            return await self._call_gemini(system_prompt, user_prompt)
        if provider == "openai":
            return await self._call_openai(system_prompt, user_prompt)
        return None

    async def generate_json(self, system_prompt: str, user_prompt: str) -> Optional[Dict[str, Any]]:
        """Generate and parse JSON output from configured LLM provider, if active."""
        raw = await self.generate_text(
            system_prompt + "\nRespond strictly with valid JSON and no markdown fences.",
            user_prompt,
        )
        if not raw:
            return None
        cleaned = raw.strip()
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
        try:
            parsed = json.loads(cleaned)
            return parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError:
            return None

    async def _call_gemini(self, system_prompt: str, user_prompt: str) -> Optional[str]:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.settings.gemini_model}:generateContent"
        )
        payload = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {"temperature": 0.4, "maxOutputTokens": 1400},
        }
        try:
            async with httpx.AsyncClient(timeout=35.0) as client:
                resp = await client.post(
                    url,
                    params={"key": self.settings.gemini_api_key},
                    json=payload,
                )
                resp.raise_for_status()
                data = resp.json()
            candidates = data.get("candidates", [])
            if not candidates:
                return None
            parts = candidates[0].get("content", {}).get("parts", [])
            return "".join(part.get("text", "") for part in parts).strip() or None
        except Exception:
            return None

    async def _call_openai(self, system_prompt: str, user_prompt: str) -> Optional[str]:
        url = "https://api.openai.com/v1/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.settings.openai_api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self.settings.openai_model,
            "temperature": 0.4,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        try:
            async with httpx.AsyncClient(timeout=35.0) as client:
                resp = await client.post(url, headers=headers, json=payload)
                resp.raise_for_status()
                data = resp.json()
            choices = data.get("choices", [])
            if not choices:
                return None
            return str(choices[0].get("message", {}).get("content", "")).strip() or None
        except Exception:
            return None


def build_role_output_fallback(
    agent: Dict[str, Any],
    task: Dict[str, Any],
    subtask: Dict[str, Any],
    peer_context: List[Dict[str, Any]],
    human_instructions: List[str],
) -> Dict[str, Any]:
    """Deterministic specialized output when no external LLM API key is configured."""
    role = agent.get("role", "custom").lower()
    agent_name = agent.get("name", "Agent")
    title = task.get("title", "Initiative")
    objective = task.get("objective", "")
    peer_notes = (
        f" Incorporated {len(peer_context)} peer update(s) from the team."
        if peer_context
        else ""
    )
    human_note = (
        f" Applied human directive: '{human_instructions[-1]}'."
        if human_instructions
        else ""
    )

    templates: Dict[str, Dict[str, Any]] = {
        "research": {
            "summary": (
                f"[{agent_name}] Completed domain & competitive research for '{title}'. "
                f"Mapped 3 core market drivers, key audience pain points, and execution risks."
                f"{peer_notes}{human_note}"
            ),
            "findings": [
                f"Primary problem framing aligned to objective: {objective[:110]}",
                "Identified top 3 differentiation levers and competitor capability gaps",
                "Flagged compliance, timeline, and dependency risks for early mitigation",
            ],
            "handoff": "Sharing market landscape and risk matrix with Analytics, Marketing, and Content.",
        },
        "data_analysis": {
            "summary": (
                f"[{agent_name}] Built KPI framework and quantitative baseline for '{title}'. "
                f"Defined leading indicators, conversion targets, and tracking cadence."
                f"{peer_notes}{human_note}"
            ),
            "findings": [
                "North-star KPI: adoption/conversion lift (+18% target over 90-day baseline)",
                "Segmented target audience into 3 high-intent cohorts with sizing estimates",
                "Recommended weekly cohort instrumentation and anomaly alert thresholds",
            ],
            "handoff": "Providing cohort sizing and KPI targets to Finance for ROI modeling.",
        },
        "finance": {
            "summary": (
                f"[{agent_name}] Evaluated budget envelope, unit economics, and ROI forecast for '{title}'. "
                f"Outlined phased spend gates tied to measurable milestones."
                f"{peer_notes}{human_note}"
            ),
            "findings": [
                "Phased budget split: 40% validation/pilot, 40% launch scale, 20% contingency",
                "Projected break-even within 2 quarters under conservative conversion assumptions",
                "Recommended human approval threshold before scaling paid acquisition spend",
            ],
            "handoff": "Confirming approved budget guardrails to Marketing and Orchestrator.",
        },
        "marketing": {
            "summary": (
                f"[{agent_name}] Formulated go-to-market strategy and channel mix for '{title}'. "
                f"Aligned positioning pillars with research insights and finance guardrails."
                f"{peer_notes}{human_note}"
            ),
            "findings": [
                "Positioning anchored on measurable time savings and centralized human oversight",
                "Primary channels: organic thought leadership, targeted demos, and partner referrals",
                "30-60-90 day rollout schedule with clear channel attribution tags",
            ],
            "handoff": "Delegating launch messaging assets and customer FAQ alignment to Content & Support.",
        },
        "content_creation": {
            "summary": (
                f"[{agent_name}] Drafted executive narrative, value proposition copy, and launch assets "
                f"for '{title}' using peer research and positioning.{peer_notes}{human_note}"
            ),
            "findings": [
                "Created headline, 3 value pillars, and concise stakeholder pitch summary",
                "Structured deliverable outline ready for leadership review and external publication",
                "Aligned tone and terminology across product, marketing, and support touchpoints",
            ],
            "handoff": "Sharing finalized copy deck with Customer Support and Consolidation.",
        },
        "customer_support": {
            "summary": (
                f"[{agent_name}] Prepared customer readiness plan, onboarding checklist, and FAQ "
                f"playbook for '{title}' to prevent rollout friction.{peer_notes}{human_note}"
            ),
            "findings": [
                "Compiled top 8 anticipated customer questions and clear self-serve answers",
                "Defined Tier-1 / Tier-2 escalation matrix and SLA targets for launch week",
                "Added feedback loop tags to route early user issues back to product & analytics",
            ],
            "handoff": "Customer readiness sign-off submitted for final consolidation.",
        },
    }

    chosen = templates.get(
        role,
        {
            "summary": (
                f"[{agent_name}] Executed specialized subtask '{subtask.get('title', 'Analysis')}' "
                f"for '{title}'.{peer_notes}{human_note}"
            ),
            "findings": [
                f"Completed deliverable scoped to role '{agent.get('role', 'custom')}'",
                "Synthesized cross-team dependencies and actionable next steps",
                "Ready for human review and consolidation",
            ],
            "handoff": "Sharing specialized output with collaborating agents.",
        },
    )
    return chosen
