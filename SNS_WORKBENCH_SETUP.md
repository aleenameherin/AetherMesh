# SNS Agent Workbench Backend Setup Guide

This platform uses **SNS Agent Workbench** (`https://agents.snsihub.ai/`) as its **only backend** with full build-time (`.env`) and runtime (UI) connection configurability.

---

## Configurable Connection Options

You can configure the backend connection in **two ways** (runtime UI settings override `.env` defaults and can be reset back to `.env` anytime):

1. **Build-time via `frontend/.env`** (see [frontend/.env.example](file:///e:/GhostApp/frontend/.env.example)):
   - `VITE_SNS_WEBHOOK_URL` — Primary Orchestrator Webhook URL
   - `VITE_SNS_INSTRUCTION_WEBHOOK_URL` — Optional override for `human_instruction` events
   - `VITE_SNS_APPROVAL_WEBHOOK_URL` — Optional override for `approval_decision` events
   - `VITE_SNS_HEALTH_WEBHOOK_URL` — Optional override for connection test (`ping`)
   - `VITE_SNS_AUTH_TYPE` — `bearer`, `header`, or `none`
   - `VITE_SNS_API_KEY` — Bearer token or raw API key
   - `VITE_SNS_AUTH_HEADER` — Header name (default `Authorization`)
   - `VITE_SNS_HTTP_METHOD` — `POST` (default) or `PUT`
   - `VITE_SNS_TIMEOUT_SECONDS` — Request timeout in seconds (`5`–`300`, default `90`)
   - `VITE_SNS_EXECUTION_MODE` — `auto`, `orchestrator`, or `per_agent`
   - `VITE_SNS_SOURCE_ID` — Payload `source` identifier
   - `VITE_SNS_CUSTOM_HEADERS` — JSON object of extra HTTP headers

2. **Runtime via the `SNS Workbench` Tab in the UI**:
   - Switch between saved **Connection Profiles** (e.g., Dev / Staging / Production)
   - Export/Import connection configs as JSON
   - Reset back to `.env` defaults in one click
   - Test live connectivity with round-trip latency (`ms`) and response inspection

---

## Option 1: Single Orchestrator Webhook (Recommended)

In `https://agents.snsihub.ai/`, build one Multi-Agent Orchestrator workflow:

1. **Webhook Trigger Node** (HTTP `POST`, JSON body)
2. **Router / Orchestrator Agent Node(s)** connecting your specialized agents:
   - Research Agent (`research`)
   - Data Analysis Agent (`data_analysis`)
   - Finance Agent (`finance`)
   - Marketing Agent (`marketing`)
   - Content Creation Agent (`content_creation`)
   - Customer Support Agent (`customer_support`)
3. **Webhook Response Node** returning JSON to the frontend.

### Request Payload Sent to Your SNS Webhook

```json
{
  "source": "nexus-agents-frontend",
  "event": "multi_agent_task",
  "action": "run_task",
  "timestamp": "2026-12-18T10:15:00.000Z",
  "task": {
    "id": "...",
    "title": "Q3 Product Launch",
    "objective": "Plan research, ROI budget, GTM campaign, copy, and support FAQ.",
    "priority": "high",
    "require_approval": true
  },
  "agents": [
    {
      "id": "...",
      "name": "Nova Research",
      "role": "research",
      "specialty": "Market intelligence...",
      "instructions": "...",
      "capabilities": ["Market Research"],
      "can_delegate": true
    }
  ],
  "human_instructions": ["Keep Q1 paid spend under $15k"]
}
```

### Supported Response Formats

The frontend parses both **rich multi-agent JSON** and **simple text/summary responses**:

```json
{
  "status": "success",
  "executionId": "exec_12345",
  "subtasks": [
    {
      "agent_role": "research",
      "agent_name": "Nova Research",
      "title": "Market & Competitor Brief",
      "output": "...",
      "key_findings": ["Finding 1", "Finding 2"]
    }
  ],
  "messages": [
    {
      "sender_name": "Nova Research",
      "recipient_name": "Pulse Marketing",
      "message_type": "handoff",
      "content": "Sharing competitive positioning summary."
    }
  ],
  "result": {
    "summary": "Executive summary of consolidated plan.",
    "final_document": "# Consolidated Plan\n...",
    "action_items": ["Action 1", "Action 2"]
  }
}
```

---

## Option 2: Per-Agent SNS Workbench Webhooks

If you prefer separate flows in `agents.snsihub.ai` for Marketing, Finance, Research, Content Creation, Customer Support, and Data Analysis:

1. Publish a Webhook Trigger workflow per specialized agent in `agents.snsihub.ai`.
2. In the app's **AI Agents** tab, edit each agent and paste its **Dedicated SNS Workbench Webhook URL**.
3. When you run a task, the frontend calls each agent's SNS Workbench webhook in sequence, passing `peer_context` from earlier agents and `human_instructions`.
4. To trigger dynamic delegation from an agent's SNS Workbench response, include:

```json
{
  "summary": "Initial marketing positioning completed.",
  "findings": ["Target B2B SaaS teams"],
  "delegate_to_role": "content_creation",
  "delegated_title": "Draft launch announcement and landing page copy"
}
```

---

## Human Instruction & Approval Events

- **Human Instruction** (dispatched when *Send webhook event on human instructions* is enabled, using `instructionWebhookUrl` or falling back to `orchestratorWebhookUrl`):
  ```json
  {
    "source": "nexus-agents-frontend",
    "event": "human_instruction",
    "action": "human_instruction",
    "task": { "id": "...", "title": "..." },
    "target_agent": { "id": "...", "name": "Pulse Marketing", "role": "marketing" },
    "instruction": "Focus on organic channels.",
    "sent_by": "Alex Rivera"
  }
  ```
- **Human Approval** (dispatched when *Send webhook event on human approval/rejection* is enabled, using `approvalWebhookUrl` or falling back to `orchestratorWebhookUrl`):
  ```json
  {
    "source": "nexus-agents-frontend",
    "event": "human_approval",
    "action": "approval_decision",
    "task": { "id": "...", "title": "..." },
    "decision": "approved",
    "notes": "Approved for Q1 rollout.",
    "reviewed_by": "Alex Rivera"
  }
  ```
