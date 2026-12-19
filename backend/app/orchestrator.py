"""Multi-agent orchestration engine: decomposition, delegation, collaboration, and consolidation."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.ai_client import AIClient, build_role_output_fallback
from app.database import DatabaseManager, new_id

# Role execution order so upstream agents (research/data) inform downstream agents (finance/marketing/content/support)
ROLE_PRIORITY: Dict[str, int] = {
    "research": 1,
    "data_analysis": 2,
    "finance": 3,
    "marketing": 4,
    "content_creation": 5,
    "customer_support": 6,
}

# Natural peer delegation pairs to demonstrate autonomous subtask delegation across specialized agents
DELEGATION_MAP: Dict[str, Tuple[str, str]] = {
    "marketing": (
        "content_creation",
        "Draft launch messaging & campaign copy aligned with GTM positioning",
    ),
    "research": (
        "data_analysis",
        "Quantify market segment sizing and validation KPIs from research findings",
    ),
    "finance": (
        "customer_support",
        "Estimate support staffing & onboarding cost impact for launch projection",
    ),
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class MultiAgentOrchestrator:
    """Coordinates specialized AI agents on a shared task with human-in-the-loop oversight."""

    def __init__(self, db: DatabaseManager, ai_client: Optional[AIClient] = None) -> None:
        self.db = db
        self.ai_client = ai_client or AIClient()
        self._running_jobs: Dict[str, asyncio.Task[Any]] = {}

    def start_task_background(self, task_id: str, user_id: str, revision_note: str = "") -> bool:
        """Schedule asynchronous task execution if not already running."""
        existing = self._running_jobs.get(task_id)
        if existing and not existing.done():
            return False

        job = asyncio.create_task(self.run_task(task_id=task_id, user_id=user_id, revision_note=revision_note))
        self._running_jobs[task_id] = job
        return True

    async def _post_message(
        self,
        task_id: str,
        user_id: str,
        sender_type: str,
        sender_id: str,
        sender_name: str,
        sender_role: str,
        message_type: str,
        content: str,
        recipient_id: Optional[str] = None,
        recipient_name: str = "All Agents",
        subtask_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        doc = {
            "_id": new_id(),
            "task_id": task_id,
            "user_id": user_id,
            "sender_type": sender_type,
            "sender_id": sender_id,
            "sender_name": sender_name,
            "sender_role": sender_role,
            "recipient_id": recipient_id,
            "recipient_name": recipient_name,
            "message_type": message_type,
            "content": content,
            "subtask_id": subtask_id,
            "created_at": _now_iso(),
        }
        await self.db.collection("messages").insert_one(doc)
        return doc

    async def _update_task_state(
        self,
        task_id: str,
        status: Optional[str] = None,
        progress_pct: Optional[int] = None,
        current_phase: Optional[str] = None,
        error_message: Optional[str] = None,
    ) -> None:
        patch: Dict[str, Any] = {"updated_at": _now_iso()}
        if status is not None:
            patch["status"] = status
        if progress_pct is not None:
            patch["progress_pct"] = progress_pct
        if current_phase is not None:
            patch["current_phase"] = current_phase
        if error_message is not None:
            patch["error_message"] = error_message
        await self.db.collection("tasks").update_one({"_id": task_id}, {"$set": patch})

    async def _set_agent_status(self, agent_id: str, status: str, increment_completed: bool = False) -> None:
        agent = await self.db.collection("agents").find_one({"_id": agent_id})
        if not agent:
            return
        patch: Dict[str, Any] = {"status": status, "updated_at": _now_iso()}
        if increment_completed:
            patch["tasks_completed"] = int(agent.get("tasks_completed", 0)) + 1
        await self.db.collection("agents").update_one({"_id": agent_id}, {"$set": patch})

    async def _resolve_task_agents(self, task: Dict[str, Any], user_id: str) -> List[Dict[str, Any]]:
        agents_col = self.db.collection("agents")
        all_user_agents = await agents_col.find_many({"user_id": user_id, "is_active": True})
        selected_ids = set(task.get("agent_ids") or [])
        if selected_ids:
            agents = [a for a in all_user_agents if str(a["_id"]) in selected_ids]
        else:
            agents = all_user_agents

        agents.sort(key=lambda a: (ROLE_PRIORITY.get(str(a.get("role", "")).lower(), 99), a.get("name", "")))
        return agents

    async def _plan_subtasks(
        self,
        task: Dict[str, Any],
        agents: List[Dict[str, Any]],
        human_instructions: List[str],
    ) -> List[Dict[str, Any]]:
        """Decompose the main task into specialized subtasks mapped to team agents."""
        agent_briefs = "\n".join(
            f"- id={a['_id']}, name={a['name']}, role={a['role']}, specialty={a.get('specialty', '')}"
            for a in agents
        )
        llm_plan = await self.ai_client.generate_json(
            system_prompt=(
                "You are an AI Orchestrator decomposing a complex business objective into specialized "
                "subtasks for a multi-agent team. Return JSON: "
                '{"subtasks": [{"agent_id": "...", "title": "...", "description": "..."}]}'
            ),
            user_prompt=(
                f"Task Title: {task['title']}\n"
                f"Objective: {task['objective']}\n"
                f"Human Instructions: {human_instructions or ['None']}\n"
                f"Available Agents:\n{agent_briefs}"
            ),
        )

        by_id = {str(a["_id"]): a for a in agents}
        planned: List[Dict[str, Any]] = []
        if llm_plan and isinstance(llm_plan.get("subtasks"), list):
            for idx, item in enumerate(llm_plan["subtasks"], start=1):
                aid = str(item.get("agent_id", ""))
                if aid not in by_id:
                    continue
                planned.append(
                    {
                        "agent": by_id[aid],
                        "title": str(item.get("title") or f"{by_id[aid]['role'].title()} Workstream")[:120],
                        "description": str(item.get("description") or task["objective"])[:800],
                        "order": idx,
                    }
                )

        # Ensure every selected agent participates even if LLM omitted one or fallback is active.
        covered_ids = {p["agent"]["_id"] for p in planned}
        order_counter = len(planned)
        for agent in agents:
            if agent["_id"] in covered_ids:
                continue
            order_counter += 1
            role_label = str(agent.get("role", "specialist")).replace("_", " ").title()
            planned.append(
                {
                    "agent": agent,
                    "title": f"{role_label}: {task['title'][:64]}",
                    "description": (
                        f"Apply {agent.get('specialty') or role_label} expertise to objective: "
                        f"{task['objective']}"
                    ),
                    "order": order_counter,
                }
            )

        return planned

    async def _execute_subtask(
        self,
        task: Dict[str, Any],
        subtask: Dict[str, Any],
        agent: Dict[str, Any],
        peer_outputs: List[Dict[str, Any]],
        human_instructions: List[str],
    ) -> Dict[str, Any]:
        """Run a single agent's subtask using LLM if available or structured role engine."""
        peer_digest = "\n".join(
            f"- {p['agent_name']} ({p['agent_role']}): {p['summary']}"
            for p in peer_outputs[-5:]
        ) or "No peer updates yet."
        human_digest = "\n".join(f"- {note}" for note in human_instructions) or "None."

        llm_result = await self.ai_client.generate_json(
            system_prompt=(
                f"You are {agent['name']}, a specialized {agent['role']} AI agent.\n"
                f"Instructions: {agent.get('instructions', '')}\n"
                "Return JSON with keys: "
                '{"summary": "concise 2-4 sentence result", '
                '"findings": ["bullet 1", "bullet 2", "bullet 3"], '
                '"handoff": "1-sentence message to peer agents"}'
            ),
            user_prompt=(
                f"Main Task: {task['title']}\nObjective: {task['objective']}\n"
                f"Your Subtask: {subtask['title']} — {subtask['description']}\n"
                f"Peer Context:\n{peer_digest}\n"
                f"Human Instructions:\n{human_digest}"
            ),
        )

        if llm_result and llm_result.get("summary"):
            findings = llm_result.get("findings")
            return {
                "summary": str(llm_result["summary"]),
                "findings": [str(x) for x in findings[:5]] if isinstance(findings, list) else [],
                "handoff": str(llm_result.get("handoff") or "Shared completed findings with the team."),
            }

        return build_role_output_fallback(
            agent=agent,
            task=task,
            subtask=subtask,
            peer_context=peer_outputs,
            human_instructions=human_instructions,
        )

    async def _consolidate_results(
        self,
        task: Dict[str, Any],
        completed_subtasks: List[Dict[str, Any]],
        human_instructions: List[str],
    ) -> Dict[str, Any]:
        """Synthesize all agent outputs into one unified deliverable."""
        contributions_text = "\n\n".join(
            f"### {st['agent_name']} ({st['agent_role']}) — {st['title']}\n"
            f"{st['output']}\n"
            + "\n".join(f"- {f}" for f in st.get("key_findings", []))
            for st in completed_subtasks
        )
        llm_final = await self.ai_client.generate_json(
            system_prompt=(
                "You are the Lead AI Orchestrator consolidating outputs from specialized agents "
                "into one executive final deliverable. Return JSON: "
                '{"summary": "executive summary", "final_document": "markdown report", '
                '"action_items": ["action 1", "action 2", "action 3"]}'
            ),
            user_prompt=(
                f"Task: {task['title']}\nObjective: {task['objective']}\n"
                f"Human Instructions: {human_instructions or ['None']}\n\n"
                f"Agent Contributions:\n{contributions_text}"
            ),
        )

        if llm_final and llm_final.get("final_document"):
            action_items = llm_final.get("action_items")
            return {
                "summary": str(llm_final.get("summary") or f"Consolidated result for {task['title']}"),
                "final_document": str(llm_final["final_document"]),
                "action_items": [str(a) for a in action_items[:6]] if isinstance(action_items, list) else [],
            }

        # Deterministic structured executive synthesis
        bullets: List[str] = []
        sections: List[str] = [
            f"# Executive Deliverable: {task['title']}",
            f"**Objective:** {task['objective']}",
        ]
        if human_instructions:
            sections.append(
                "**Human Directives Applied:**\n"
                + "\n".join(f"- {note}" for note in human_instructions)
            )
        sections.append("## Team Contributions")
        for st in completed_subtasks:
            role_label = str(st["agent_role"]).replace("_", " ").title()
            sections.append(f"### {st['agent_name']} ({role_label}) — {st['title']}\n{st['output']}")
            for finding in st.get("key_findings", []):
                sections.append(f"- {finding}")
                if len(bullets) < 6:
                    bullets.append(f"[{st['agent_name']}] {finding}")

        summary = (
            f"Collaboratively completed '{task['title']}' across {len(completed_subtasks)} workstreams "
            f"with cross-agent handoffs and delegated verification. Ready for human review."
        )
        return {
            "summary": summary,
            "final_document": "\n\n".join(sections),
            "action_items": bullets or ["Review agent outputs and approve final rollout."],
        }

    async def run_task(self, task_id: str, user_id: str, revision_note: str = "") -> None:
        """Execute full multi-agent workflow: decompose -> collaborate -> delegate -> consolidate."""
        tasks_col = self.db.collection("tasks")
        subtasks_col = self.db.collection("subtasks")
        messages_col = self.db.collection("messages")
        results_col = self.db.collection("results")

        task = await tasks_col.find_one({"_id": task_id, "user_id": user_id})
        if not task:
            return

        agents: List[Dict[str, Any]] = []
        try:
            agents = await self._resolve_task_agents(task, user_id)
            if not agents:
                await self._update_task_state(
                    task_id,
                    status="failed",
                    progress_pct=0,
                    current_phase="Failed: No active agents assigned",
                    error_message="Select or activate at least one AI agent before running this task.",
                )
                return

            # Clear prior auto-generated subtasks on re-run while preserving message audit trail
            await subtasks_col.delete_many({"task_id": task_id, "user_id": user_id})

            # Collect any human instructions posted on the task
            existing_msgs = await messages_col.find_many(
                {"task_id": task_id, "user_id": user_id},
                sort=[("created_at", 1)],
            )
            human_instructions = [
                m["content"] for m in existing_msgs if m.get("sender_type") == "human"
            ]
            if revision_note:
                human_instructions.append(revision_note)

            await self._update_task_state(
                task_id,
                status="running",
                progress_pct=10,
                current_phase="Decomposing objective & assigning agents",
                error_message="",
            )

            await self._post_message(
                task_id=task_id,
                user_id=user_id,
                sender_type="orchestrator",
                sender_id="orchestrator",
                sender_name="AI Orchestrator",
                sender_role="orchestrator",
                message_type="status",
                content=(
                    f"Initiating multi-agent collaboration for '{task['title']}' with "
                    f"{len(agents)} specialized agents: "
                    + ", ".join(f"{a['name']} ({a['role']})" for a in agents)
                    + "."
                ),
            )

            # Phase 1: Task Decomposition
            plan = await self._plan_subtasks(task, agents, human_instructions)
            created_subtasks: List[Dict[str, Any]] = []
            for item in plan:
                agent = item["agent"]
                now = _now_iso()
                st_doc = {
                    "_id": new_id(),
                    "task_id": task_id,
                    "user_id": user_id,
                    "title": item["title"],
                    "description": item["description"],
                    "agent_id": str(agent["_id"]),
                    "agent_name": agent["name"],
                    "agent_role": agent["role"],
                    "delegated_by_agent_id": None,
                    "delegated_by_name": None,
                    "depends_on": [],
                    "status": "pending",
                    "progress_pct": 0,
                    "output": "",
                    "key_findings": [],
                    "order": item["order"],
                    "created_at": now,
                    "updated_at": now,
                }
                await subtasks_col.insert_one(st_doc)
                created_subtasks.append(st_doc)
                await self._post_message(
                    task_id=task_id,
                    user_id=user_id,
                    sender_type="orchestrator",
                    sender_id="orchestrator",
                    sender_name="AI Orchestrator",
                    sender_role="orchestrator",
                    recipient_id=str(agent["_id"]),
                    recipient_name=agent["name"],
                    message_type="delegation",
                    content=f"Assigned subtask '{st_doc['title']}' to {agent['name']}.",
                    subtask_id=str(st_doc["_id"]),
                )

            await self._update_task_state(
                task_id,
                progress_pct=25,
                current_phase="Agents executing specialized subtasks",
            )

            # Phase 2: Sequential + Collaborative Execution with Peer Information Sharing & Subtask Delegation
            by_id = {str(a["_id"]): a for a in agents}
            by_role: Dict[str, Dict[str, Any]] = {}
            for a in agents:
                by_role.setdefault(str(a.get("role", "")).lower(), a)

            peer_outputs: List[Dict[str, Any]] = []
            delegated_pairs_done: set[Tuple[str, str]] = set()
            primary_subtasks = list(created_subtasks)
            total_steps = max(len(primary_subtasks), 1)

            for idx, st_doc in enumerate(primary_subtasks, start=1):
                agent = by_id[st_doc["agent_id"]]
                await self._set_agent_status(str(agent["_id"]), "working")
                await subtasks_col.update_one(
                    {"_id": st_doc["_id"]},
                    {"$set": {"status": "in_progress", "progress_pct": 40, "updated_at": _now_iso()}},
                )

                await asyncio.sleep(0.15)
                result_data = await self._execute_subtask(
                    task=task,
                    subtask=st_doc,
                    agent=agent,
                    peer_outputs=peer_outputs,
                    human_instructions=human_instructions,
                )

                updated_st = {
                    "status": "completed",
                    "progress_pct": 100,
                    "output": result_data["summary"],
                    "key_findings": result_data["findings"],
                    "updated_at": _now_iso(),
                }
                await subtasks_col.update_one({"_id": st_doc["_id"]}, {"$set": updated_st})
                st_doc.update(updated_st)

                peer_outputs.append(
                    {
                        "agent_id": str(agent["_id"]),
                        "agent_name": agent["name"],
                        "agent_role": agent["role"],
                        "summary": result_data["summary"],
                    }
                )

                await self._post_message(
                    task_id=task_id,
                    user_id=user_id,
                    sender_type="agent",
                    sender_id=str(agent["_id"]),
                    sender_name=agent["name"],
                    sender_role=agent["role"],
                    message_type="handoff",
                    content=f"{result_data['summary']} — {result_data['handoff']}",
                    subtask_id=str(st_doc["_id"]),
                )

                # Autonomous Agent-to-Agent Subtask Delegation when peer role exists and agent can delegate
                agent_role = str(agent.get("role", "")).lower()
                if agent.get("can_delegate", True) and agent_role in DELEGATION_MAP:
                    target_role, deleg_title = DELEGATION_MAP[agent_role]
                    target_agent = by_role.get(target_role)
                    pair_key = (str(agent["_id"]), str(target_agent["_id"])) if target_agent else None
                    if target_agent and pair_key and pair_key not in delegated_pairs_done:
                        delegated_pairs_done.add(pair_key)
                        deleg_now = _now_iso()
                        deleg_st = {
                            "_id": new_id(),
                            "task_id": task_id,
                            "user_id": user_id,
                            "title": f"Delegated: {deleg_title}",
                            "description": (
                                f"Delegated by {agent['name']} ({agent['role']}) based on initial findings: "
                                f"{result_data['summary'][:240]}"
                            ),
                            "agent_id": str(target_agent["_id"]),
                            "agent_name": target_agent["name"],
                            "agent_role": target_agent["role"],
                            "delegated_by_agent_id": str(agent["_id"]),
                            "delegated_by_name": agent["name"],
                            "depends_on": [str(st_doc["_id"])],
                            "status": "in_progress",
                            "progress_pct": 50,
                            "output": "",
                            "key_findings": [],
                            "order": len(created_subtasks) + 1,
                            "created_at": deleg_now,
                            "updated_at": deleg_now,
                        }
                        await subtasks_col.insert_one(deleg_st)

                        await self._post_message(
                            task_id=task_id,
                            user_id=user_id,
                            sender_type="agent",
                            sender_id=str(agent["_id"]),
                            sender_name=agent["name"],
                            sender_role=agent["role"],
                            recipient_id=str(target_agent["_id"]),
                            recipient_name=target_agent["name"],
                            message_type="delegation",
                            content=f"@{target_agent['name']}, delegating follow-up subtask: {deleg_title}.",
                            subtask_id=str(deleg_st["_id"]),
                        )

                        await self._set_agent_status(str(target_agent["_id"]), "working")
                        deleg_out = await self._execute_subtask(
                            task=task,
                            subtask=deleg_st,
                            agent=target_agent,
                            peer_outputs=peer_outputs,
                            human_instructions=human_instructions,
                        )
                        deleg_patch = {
                            "status": "completed",
                            "progress_pct": 100,
                            "output": deleg_out["summary"],
                            "key_findings": deleg_out["findings"],
                            "updated_at": _now_iso(),
                        }
                        await subtasks_col.update_one({"_id": deleg_st["_id"]}, {"$set": deleg_patch})
                        deleg_st.update(deleg_patch)
                        created_subtasks.append(deleg_st)
                        peer_outputs.append(
                            {
                                "agent_id": str(target_agent["_id"]),
                                "agent_name": target_agent["name"],
                                "agent_role": target_agent["role"],
                                "summary": deleg_out["summary"],
                            }
                        )

                        await self._post_message(
                            task_id=task_id,
                            user_id=user_id,
                            sender_type="agent",
                            sender_id=str(target_agent["_id"]),
                            sender_name=target_agent["name"],
                            sender_role=target_agent["role"],
                            recipient_id=str(agent["_id"]),
                            recipient_name=agent["name"],
                            message_type="insight",
                            content=f"Completed delegated check for {agent['name']}: {deleg_out['summary']}",
                            subtask_id=str(deleg_st["_id"]),
                        )
                        await self._set_agent_status(str(target_agent["_id"]), "idle", increment_completed=True)

                await self._set_agent_status(str(agent["_id"]), "idle", increment_completed=True)
                pct = 25 + int((idx / total_steps) * 55)
                await self._update_task_state(
                    task_id,
                    progress_pct=min(pct, 82),
                    current_phase=f"Collaborating ({idx}/{total_steps} primary workstreams completed)",
                )

            # Phase 3: Consolidation
            await self._update_task_state(
                task_id,
                progress_pct=90,
                current_phase="Consolidating multi-agent deliverables",
            )

            all_subtasks = await subtasks_col.find_many(
                {"task_id": task_id, "user_id": user_id},
                sort=[("order", 1)],
            )
            consolidated = await self._consolidate_results(task, all_subtasks, human_instructions)

            existing_result = await results_col.find_one({"task_id": task_id})
            next_version = int(existing_result.get("version", 0)) + 1 if existing_result else 1
            now = _now_iso()
            contributors = [
                {
                    "agent_id": str(a["_id"]),
                    "name": a["name"],
                    "role": a["role"],
                    "avatar_color": a.get("avatar_color", "#6366f1"),
                }
                for a in agents
            ]
            result_doc = {
                "_id": existing_result["_id"] if existing_result else new_id(),
                "task_id": task_id,
                "user_id": user_id,
                "summary": consolidated["summary"],
                "final_document": consolidated["final_document"],
                "action_items": consolidated["action_items"],
                "contributing_agents": contributors,
                "version": next_version,
                "created_at": existing_result["created_at"] if existing_result else now,
                "updated_at": now,
            }
            await results_col.upsert_one({"task_id": task_id}, result_doc)

            require_approval = bool(task.get("require_approval", True))
            final_status = "awaiting_approval" if require_approval else "completed"
            final_phase = (
                "Awaiting human review & approval"
                if require_approval
                else "Completed"
            )

            await self._post_message(
                task_id=task_id,
                user_id=user_id,
                sender_type="orchestrator",
                sender_id="orchestrator",
                sender_name="AI Orchestrator",
                sender_role="orchestrator",
                message_type="status",
                content=(
                    f"Consolidated final deliverable (v{next_version}). "
                    + (
                        "Submitted for human approval."
                        if require_approval
                        else "Task marked completed."
                    )
                ),
            )
            await self._update_task_state(
                task_id,
                status=final_status,
                progress_pct=100,
                current_phase=final_phase,
            )

        except Exception as exc:
            for a in agents:
                await self._set_agent_status(str(a["_id"]), "idle")
            await self._post_message(
                task_id=task_id,
                user_id=user_id,
                sender_type="orchestrator",
                sender_id="orchestrator",
                sender_name="AI Orchestrator",
                sender_role="orchestrator",
                message_type="status",
                content=f"Workflow failed safely: {exc}",
            )
            await self._update_task_state(
                task_id,
                status="failed",
                current_phase="Failed",
                error_message=str(exc),
            )
        finally:
            self._running_jobs.pop(task_id, None)
