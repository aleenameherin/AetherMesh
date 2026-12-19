export default function DashboardView({
  summary,
  agents,
  tasks,
  onNavigate,
  onSelectTask,
  onQuickCreateTask,
}) {
  const pendingApprovals = tasks.filter((t) => t.status === "awaiting_approval");
  const recentTasks = tasks.slice(0, 5);

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Centralized Command Dashboard</h2>
          <div className="muted" style={{ fontSize: "0.9rem" }}>
            Monitor SNS Workbench agent executions, delegations, and pending human approvals.
          </div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="btn btn-ghost" onClick={() => onNavigate("sns")}>
            SNS Workbench {summary?.sns_connected ? "Connected" : "Setup"}
          </button>
          <button className="btn btn-ghost" onClick={() => onNavigate("agents")}>
            Manage Agents ({agents.length})
          </button>
          <button className="btn btn-primary" onClick={onQuickCreateTask}>
            + New Collaborative Task
          </button>
        </div>
      </div>

      {summary && !summary.sns_connected && (
        <div
          className="alert alert-info"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span>
            <strong>Connect SNS Workbench Backend:</strong> Paste your{" "}
            <code>agents.snsihub.ai</code> Webhook URL to execute multi-agent workflows.
          </span>
          <button className="btn btn-primary btn-sm" onClick={() => onNavigate("sns")}>
            Open SNS Workbench Setup
          </button>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Active AI Agents</div>
          <div className="stat-value">
            {summary?.active_agents ?? 0}
            <span className="muted" style={{ fontSize: "0.95rem" }}>
              {" "}
              / {summary?.total_agents ?? 0}
            </span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Running Tasks</div>
          <div className="stat-value" style={{ color: "#38bdf8" }}>
            {summary?.running_tasks ?? 0}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Awaiting Approval</div>
          <div className="stat-value" style={{ color: "#fbbf24" }}>
            {summary?.pending_approval_tasks ?? 0}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Completed Tasks</div>
          <div className="stat-value" style={{ color: "#34d399" }}>
            {summary?.completed_tasks ?? 0}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Agent Messages</div>
          <div className="stat-value">{summary?.total_messages ?? 0}</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 14,
            }}
          >
            <h3 style={{ margin: 0 }}>Human Approval Queue</h3>
            <span className="badge badge-awaiting_approval">{pendingApprovals.length} pending</span>
          </div>
          {pendingApprovals.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No tasks waiting for review right now. Launch a task to collaborate with your team.
            </p>
          ) : (
            pendingApprovals.map((task) => (
              <div key={task.id} className="subtask-card">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <strong>{task.title}</strong>
                  <button
                    className="btn btn-warning btn-sm"
                    onClick={() => onSelectTask(task.id)}
                  >
                    Review & Approve
                  </button>
                </div>
                <div className="muted" style={{ fontSize: "0.84rem", marginTop: 6 }}>
                  {task.objective.slice(0, 140)}
                  {task.objective.length > 140 ? "..." : ""}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="card">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 14,
            }}
          >
            <h3 style={{ margin: 0 }}>Specialized Agent Roster</h3>
            <span className="chip">Backend: {summary?.ai_mode || "sns-workbench"}</span>
            <span className="chip">
              DB: {summary?.supabase_connected ? "Supabase" : "Browser Local"}
            </span>
          </div>
          <div style={{ display: "grid", gap: 10 }}>
            {agents.map((agent) => (
              <div
                key={agent.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "8px 10px",
                  borderRadius: 9,
                  background: "var(--bg-input)",
                  border: "1px solid var(--border-soft)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div className="agent-avatar" style={{ background: agent.avatar_color }}>
                    {agent.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.92rem" }}>{agent.name}</div>
                    <div className="muted" style={{ fontSize: "0.78rem" }}>
                      {agent.role.replace("_", " ")} • {agent.tasks_completed} subtasks done
                    </div>
                  </div>
                </div>
                <span className={`badge badge-${agent.is_active ? agent.status : "failed"}`}>
                  {agent.is_active ? agent.status : "paused"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0 }}>Recent Collaborative Tasks</h3>
          <button className="btn btn-ghost btn-sm" onClick={() => onNavigate("tasks")}>
            Open Task Workspace
          </button>
        </div>
        {recentTasks.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No tasks created yet. Click &ldquo;+ New Collaborative Task&rdquo; to begin.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {recentTasks.map((task) => (
              <div
                key={task.id}
                className="subtask-card"
                style={{
                  marginBottom: 0,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <strong>{task.title}</strong>
                    <span className={`badge badge-${task.status}`}>
                      {task.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: "0.82rem", marginTop: 4 }}>
                    {task.current_phase} ({task.progress_pct}%)
                  </div>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => onSelectTask(task.id)}>
                  Inspect
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
