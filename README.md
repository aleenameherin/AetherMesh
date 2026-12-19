# AI-Powered Multi-Agent Collaboration Platform (SNS Workbench Edition)

A **React.js (Vite)** multi-agent collaboration workspace that uses **SNS Agent Workbench (`https://agents.snsihub.ai/`)** as its **only backend** — no separate Python, FastAPI, or Node server is required.

## Architecture

- **Frontend Workspace (`frontend/`)**: React 18 + Vite UI with browser-local workspace persistence (`localStorage`) for accounts, agent rosters, task history, subtasks, communication streams, results, and approval audit logs.
- **Backend (`SNS Agent Workbench`)**: All AI agent execution, task orchestration, peer-to-peer handoffs, delegations, and human-approval webhook notifications run directly through your published `agents.snsihub.ai` webhook endpoint(s).

## Key Features

- **Specialized AI Agent Team**: Pre-provisioned starter team (**Research**, **Data Analysis**, **Finance**, **Marketing**, **Content Creation**, **Customer Support**) plus custom agent creation, role templates, instructions, capabilities, and optional **per-agent SNS Workbench Webhook URLs**.
- **Two SNS Workbench Execution Modes**:
  - **Single Orchestrator Webhook**: Dispatch the entire objective + active agent roster + human instructions to one `agents.snsihub.ai` workflow webhook.
  - **Per-Agent Webhooks**: Execute each specialized agent's dedicated `agents.snsihub.ai` webhook sequentially, sharing `peer_context` across agents and supporting dynamic `delegate_to_role` subtask delegation.
- **Centralized Workspace & Human-in-the-Loop**:
  - Live task progress, subtask & delegation tracking, and inter-agent communication feed.
  - Mid-flight human instructions targeted to all agents or a specific agent.
  - Human review & approval gate (**Approve**, **Request Revision & Re-run**, **Reject**) with approval audit trail and webhook notification back to SNS Workbench.
- **Built-in SNS Workbench Connection Manager**: Configure your Orchestrator Webhook URL, optional Auth Header / API Key, execution mode, and test connectivity directly in the **SNS Workbench** tab (or via `frontend/.env`).

## Project Structure

```text
├── frontend/
│   ├── src/
│   │   ├── services/
│   │   │   ├── snsWorkbench.js      # SNS Agent Workbench webhook client
│   │   │   └── workspaceStore.js    # Client-side auth & workspace persistence
│   │   ├── components/
│   │   │   ├── AuthView.jsx
│   │   │   ├── DashboardView.jsx
│   │   │   ├── AgentsView.jsx
│   │   │   ├── TaskWorkspace.jsx
│   │   │   └── SnsSettingsView.jsx  # SNS Workbench URL, auth & schema tester
│   │   ├── api.js                   # Unified workspace + SNS Workbench API
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── styles.css
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── SNS_WORKBENCH_SETUP.md           # Webhook request/response contract for agents.snsihub.ai
└── README.md
```

> Note: An earlier `backend/` prototype folder may still exist on disk if not removed locally; the frontend does **not** use or connect to `backend/` at all — SNS Agent Workbench is the sole backend.

## Quick Start

```powershell
cd frontend
copy .env.example .env
npm install
npm run dev
```

1. Open `http://localhost:5173`.
2. Create an account (provisions the 6 specialized agents).
3. Open **SNS Workbench** in the sidebar, paste your `https://agents.snsihub.ai/...` Webhook URL (or configure per-agent URLs in **AI Agents**), and click **Test Webhook Connection**.
4. Create a collaborative task and run your multi-agent team!

See [SNS_WORKBENCH_SETUP.md](file:///e:/GhostApp/SNS_WORKBENCH_SETUP.md) for the exact webhook JSON contracts.
