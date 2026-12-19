import { useCallback, useEffect, useState } from "react";
import { api, getToken, setToken } from "./api";
import AgentsView from "./components/AgentsView";
import AuthView from "./components/AuthView";
import DashboardView from "./components/DashboardView";
import SnsSettingsView from "./components/SnsSettingsView";
import TaskWorkspace from "./components/TaskWorkspace";
import UserManualView from "./components/UserManualView";
import UsersView from "./components/UsersView";

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [summary, setSummary] = useState(null);
  const [agents, setAgents] = useState([]);
  const [presets, setPresets] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [showNewTaskModal, setShowNewTaskModal] = useState(false);

  const loadWorkspaceData = useCallback(async () => {
    const [sumData, agentData, presetData, taskData] = await Promise.all([
      api.dashboardSummary(),
      api.listAgents(),
      api.listAgentPresets(),
      api.listTasks(),
    ]);
    setSummary(sumData);
    setAgents(agentData);
    setPresets(presetData);
    setTasks(taskData);
    setSelectedTaskId((prev) => {
      if (prev && taskData.some((t) => t.id === prev)) return prev;
      return taskData[0]?.id || "";
    });
  }, []);

  useEffect(() => {
    async function bootstrap() {
      const token = getToken();
      if (!token) {
        setBooting(false);
        return;
      }
      try {
        const me = await api.me();
        await api.hydrateFromSupabase();
        setUser(me);
        await loadWorkspaceData();
      } catch {
        setToken("");
        setUser(null);
      } finally {
        setBooting(false);
      }
    }
    bootstrap();
  }, [loadWorkspaceData]);

  async function handleAuthenticated(loggedInUser) {
    setUser(loggedInUser);
    await loadWorkspaceData();
  }

  function handleLogout() {
    setToken("");
    setUser(null);
    setAgents([]);
    setTasks([]);
    setSummary(null);
    setSelectedTaskId("");
  }

  function openTaskInWorkspace(taskId) {
    setSelectedTaskId(taskId);
    setShowNewTaskModal(false);
    setActiveTab("tasks");
  }

  function openQuickNewTask() {
    setActiveTab("tasks");
    setShowNewTaskModal(true);
  }

  if (booting) {
    return (
      <div className="auth-page">
        <div className="card">Loading AetherMesh Workspace...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthView onAuthenticated={handleAuthenticated} />;
  }

  const pendingCount = tasks.filter((t) => t.status === "awaiting_approval").length;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div>
          <div className="brand">
            <div className="brand-mark">AM</div>
            <div>
              <strong>AetherMesh</strong>
              <div className="muted" style={{ fontSize: "0.75rem" }}>
                SNS Workbench Edition
              </div>
            </div>
          </div>

          <nav className="nav-list">
            <button
              className={`nav-item ${activeTab === "dashboard" ? "active" : ""}`}
              onClick={() => setActiveTab("dashboard")}
            >
              <span>Dashboard</span>
            </button>
            <button
              className={`nav-item ${activeTab === "tasks" ? "active" : ""}`}
              onClick={() => setActiveTab("tasks")}
            >
              <span>Collaboration</span>
              {pendingCount > 0 && <span className="badge badge-awaiting_approval">{pendingCount}</span>}
            </button>
            <button
              className={`nav-item ${activeTab === "agents" ? "active" : ""}`}
              onClick={() => setActiveTab("agents")}
            >
              <span>AI Agents</span>
              <span className="chip">{agents.length}</span>
            </button>
            <button
              className={`nav-item ${activeTab === "sns" ? "active" : ""}`}
              onClick={() => setActiveTab("sns")}
            >
              <span>SNS Workbench</span>
              <span className={`badge ${summary?.sns_connected ? "badge-completed" : "badge-failed"}`}>
                {summary?.sns_connected ? "On" : "Off"}
              </span>
            </button>
            <button
              className={`nav-item ${activeTab === "users" ? "active" : ""}`}
              onClick={() => setActiveTab("users")}
            >
              <span>User Management</span>
            </button>
            <button
              className={`nav-item ${activeTab === "manual" ? "active" : ""}`}
              onClick={() => setActiveTab("manual")}
            >
              <span>User Manual</span>
              <span className="chip">Guide</span>
            </button>
          </nav>
        </div>

        <div
          style={{
            borderTop: "1px solid var(--border-soft)",
            paddingTop: 14,
            display: "grid",
            gap: 10,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>{user.name}</span>
              <span className="chip" style={{ textTransform: "capitalize" }}>
                {user.role || "admin"}
              </span>
            </div>
            <div className="muted" style={{ fontSize: "0.78rem" }}>
              {user.email}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="btn btn-ghost btn-sm"
              style={{ flex: 1 }}
              onClick={() => setActiveTab("manual")}
            >
              User Manual
            </button>
            <button className="btn btn-ghost btn-sm" style={{ flex: 1 }} onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        {activeTab === "dashboard" && (
          <DashboardView
            summary={summary}
            agents={agents}
            tasks={tasks}
            onNavigate={setActiveTab}
            onSelectTask={openTaskInWorkspace}
            onQuickCreateTask={openQuickNewTask}
          />
        )}

        {activeTab === "agents" && (
          <AgentsView agents={agents} presets={presets} onRefresh={loadWorkspaceData} />
        )}

        {activeTab === "tasks" && (
          <TaskWorkspace
            agents={agents}
            tasks={tasks}
            selectedTaskId={selectedTaskId}
            onSelectTask={setSelectedTaskId}
            onTasksChanged={loadWorkspaceData}
            showNewTaskModal={showNewTaskModal}
            onToggleNewTaskModal={setShowNewTaskModal}
            snsConnected={Boolean(summary?.sns_connected)}
            onOpenSnsSettings={() => setActiveTab("sns")}
          />
        )}

        {activeTab === "sns" && <SnsSettingsView onSaved={loadWorkspaceData} />}

        {activeTab === "users" && (
          <UsersView
            currentUser={user}
            onUserUpdated={(updated) => setUser(updated)}
          />
        )}

        {activeTab === "manual" && <UserManualView onNavigate={setActiveTab} />}
      </main>
    </div>
  );
}
