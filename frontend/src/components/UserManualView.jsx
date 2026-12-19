export default function UserManualView({ onNavigate }) {
  return (
    <div>
      <div className="page-header">
        <div>
          <h2>AetherMesh User Manual</h2>
          <div className="muted" style={{ fontSize: "0.9rem" }}>
            Step-by-step guide to running multi-agent teams, SNS Agent Workbench, Supabase DB, and
            User Management.
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <a
            className="btn btn-ghost"
            href="https://agents.snsihub.ai/"
            target="_blank"
            rel="noreferrer"
          >
            Open SNS Agent Workbench ↗
          </a>
          <button className="btn btn-primary" onClick={() => onNavigate("tasks")}>
            Go to Collaboration Workspace
          </button>
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>1. Quick Start Workflow</h3>
          <ol className="manual-list">
            <li>
              <strong>Connect SNS Workbench:</strong> Open{" "}
              <button type="button" className="link-btn" onClick={() => onNavigate("sns")}>
                SNS Workbench
              </button>{" "}
              in the sidebar, paste your live <code>https://agents.snsihub.ai/webhook/...</code> URL,
              configure any auth header/key, and click <strong>Test Webhook Connection</strong>.
            </li>
            <li>
              <strong>Review Your AI Team:</strong> Open{" "}
              <button type="button" className="link-btn" onClick={() => onNavigate("agents")}>
                AI Agents
              </button>{" "}
              to customize the 6 starter specialists (Research, Data Analysis, Finance, Marketing,
              Content Creation, Customer Support) or add custom agents.
            </li>
            <li>
              <strong>Launch a Collaborative Task:</strong> Open{" "}
              <button type="button" className="link-btn" onClick={() => onNavigate("tasks")}>
                Collaboration
              </button>
              , click <strong>+ New Collaborative Task</strong>, enter a title and shared objective,
              and click <strong>Create &amp; Run on SNS Workbench</strong>.
            </li>
            <li>
              <strong>Guide &amp; Approve:</strong> Monitor agent subtasks and handoffs, send
              mid-flight human instructions, and click <strong>Approve Result</strong>,{" "}
              <strong>Request Revision &amp; Re-run</strong>, or <strong>Reject Output</strong>.
            </li>
          </ol>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>2. User Management &amp; Roles</h3>
          <p className="muted" style={{ fontSize: "0.88rem", marginTop: 0 }}>
            Open{" "}
            <button type="button" className="link-btn" onClick={() => onNavigate("users")}>
              Users
            </button>{" "}
            in the sidebar to add team members, assign roles, reset passwords, or deactivate
            accounts:
          </p>
          <ul className="manual-list">
            <li>
              <strong>Admin:</strong> Full access to manage users, agents, SNS Workbench endpoints,
              Supabase settings, and all tasks.
            </li>
            <li>
              <strong>Supervisor:</strong> Guides agents mid-flight and approves or requests
              revisions at the Human Review gate.
            </li>
            <li>
              <strong>Member:</strong> Creates collaborative objectives, runs AI agent teams, and
              reviews generated deliverables.
            </li>
          </ul>
          <div className="alert alert-info" style={{ marginBottom: 0, marginTop: 10 }}>
            Every new user created in <strong>User Management</strong> is automatically provisioned
            with the 6 specialized starter AI agents and synced to Supabase when configured.
          </div>
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>3. SNS Agent Workbench Pipeline</h3>
          <p className="muted" style={{ fontSize: "0.88rem", marginTop: 0 }}>
            Your SNS Workbench workflow should connect nodes in this order:
          </p>
          <div className="doc-preview" style={{ maxHeight: 220 }}>
            {`Webhook Trigger (POST, Respond: Using 'Respond to Webhook' Node)
  → Code 1 (Normalize payload & handle ping / approval events)
  → Code 2 (Split into per-agent items with department & prompt)
  → Switch (Route 0-5 on {{$json.department}})
  → AI Agent 1-6 (Google Gemini 3.5 Flash Lite)
  → Merge (Append)
  → Code 3 (Aggregate subtasks, messages & final_document)
  → Respond to Webhook (First Incoming Item)`}
          </div>
          <p className="muted" style={{ fontSize: "0.82rem", marginBottom: 0, marginTop: 10 }}>
            Always click <strong>Save</strong> and <strong>Update Live</strong> in SNS Workbench
            after editing nodes so the production <code>/webhook/...</code> endpoint reflects your
            changes.
          </p>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>4. Supabase Cloud Persistence</h3>
          <ul className="manual-list">
            <li>
              All users, agents, tasks, subtasks, messages, deliverables, and approvals cache
              locally in <code>localStorage</code> and sync automatically to{" "}
              <strong>Supabase PostgreSQL</strong>.
            </li>
            <li>
              You can check connection latency or trigger a manual full sync anytime under{" "}
              <button type="button" className="link-btn" onClick={() => onNavigate("sns")}>
                SNS Workbench → Supabase Cloud Database
              </button>
              .
            </li>
            <li>
              Tables stored in Supabase: <code>nexus_users</code>, <code>nexus_agents</code>,{" "}
              <code>nexus_tasks</code>, <code>nexus_subtasks</code>, <code>nexus_messages</code>,{" "}
              <code>nexus_results</code>, and <code>nexus_approvals</code>.
            </li>
          </ul>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>5. Troubleshooting Tips</h3>
        <ul className="manual-list" style={{ marginBottom: 0 }}>
          <li>
            <strong>401 Unauthorized from SNS Workbench:</strong> Ensure the workflow is published
            via <strong>Update Live</strong> and enter the matching Bearer Token or Custom Header in{" "}
            <strong>SNS Workbench</strong> settings.
          </li>
          <li>
            <strong>Pending Workflow Step card shown in Deliverable:</strong> This means SNS
            Workbench returned <code>status: &quot;pending&quot;</code> before the AI Agent ran.
            Verify all Switch routes (<code>0–5</code>) connect to the AI Agent and{" "}
            <strong>Respond to Webhook</strong> is placed after <strong>Code 3</strong>.
          </li>
          <li>
            <strong>Data not appearing across browsers:</strong> Verify the{" "}
            <strong>DB: Supabase</strong> badge is active on the{" "}
            <button type="button" className="link-btn" onClick={() => onNavigate("dashboard")}>
              Dashboard
            </button>{" "}
            and sign in with the same email address.
          </li>
        </ul>
      </div>
    </div>
  );
}
