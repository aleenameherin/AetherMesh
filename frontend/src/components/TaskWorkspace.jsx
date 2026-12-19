import { useEffect, useState } from "react";
import { api, subscribeWorkspace } from "../api";
import FormattedText from "./FormattedText";

function hasPendingSnsOutput(detail) {
  if (!detail) return false;
  const checkText = (txt) =>
    typeof txt === "string" &&
    txt.includes('"status": "pending"') &&
    txt.includes('"result": null');
  return (
    checkText(detail.result?.final_document) ||
    detail.subtasks?.some((s) => checkText(s.output))
  );
}

function getStageIndex(status) {
  if (status === "running") return 1;
  if (status === "awaiting_approval") return 2;
  if (status === "completed" || status === "rejected") return 3;
  return 0;
}

export default function TaskWorkspace({
  agents,
  tasks,
  selectedTaskId,
  onSelectTask,
  onTasksChanged,
  showNewTaskModal,
  onToggleNewTaskModal,
  snsConnected,
  onOpenSnsSettings,
}) {
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState("");

  // Create task form
  const [title, setTitle] = useState("");
  const [objective, setObjective] = useState("");
  const [priority, setPriority] = useState("high");
  const [requireApproval, setRequireApproval] = useState(true);
  const [autoRun, setAutoRun] = useState(true);
  const [selectedAgentIds, setSelectedAgentIds] = useState([]);
  const [creating, setCreating] = useState(false);

  // Human instruction & approval inputs
  const [instruction, setInstruction] = useState("");
  const [targetAgentId, setTargetAgentId] = useState("");
  const [triggerRevision, setTriggerRevision] = useState(false);
  const [sendingInstruction, setSendingInstruction] = useState(false);

  const [approvalNotes, setApprovalNotes] = useState("");
  const [submittingApproval, setSubmittingApproval] = useState(false);

  // Readability controls
  const [expandObjective, setExpandObjective] = useState(false);
  const [copiedDoc, setCopiedDoc] = useState(false);
  const [rawDocMode, setRawDocMode] = useState(false);

  async function loadDetail(taskId, silent = false) {
    if (!taskId) {
      setDetail(null);
      return;
    }
    if (!silent) setLoadingDetail(true);
    try {
      const data = await api.getTaskDetail(taskId);
      setDetail(data);
    } catch (err) {
      setError(err.message || "Failed to load task workspace");
    } finally {
      if (!silent) setLoadingDetail(false);
    }
  }

  useEffect(() => {
    setExpandObjective(false);
    setRawDocMode(false);
    setCopiedDoc(false);
    loadDetail(selectedTaskId);
  }, [selectedTaskId]);

  useEffect(() => {
    const unsubscribe = subscribeWorkspace(() => {
      if (selectedTaskId) loadDetail(selectedTaskId, true);
      onTasksChanged();
    });
    return unsubscribe;
  }, [selectedTaskId, onTasksChanged]);

  function toggleAgentSelection(id) {
    setSelectedAgentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleCreateTask(e) {
    e.preventDefault();
    setCreating(true);
    setError("");
    try {
      const created = await api.createTask({
        title,
        objective,
        priority,
        require_approval: requireApproval,
        auto_run: autoRun,
        agent_ids: selectedAgentIds,
      });
      setTitle("");
      setObjective("");
      setSelectedAgentIds([]);
      onToggleNewTaskModal(false);
      await onTasksChanged();
      onSelectTask(created.id);
    } catch (err) {
      setError(err.message || "Failed to create task");
    } finally {
      setCreating(false);
    }
  }

  async function handleRunTask() {
    if (!detail) return;
    setError("");
    await api.runTask(detail.task.id);
    await loadDetail(detail.task.id, true);
    await onTasksChanged();
  }

  async function handleDeleteTask(taskId) {
    if (!window.confirm("Delete this task and its collaboration history?")) return;
    await api.deleteTask(taskId);
    if (selectedTaskId === taskId) onSelectTask("");
    await onTasksChanged();
  }

  async function handleSendInstruction(e) {
    e.preventDefault();
    if (!detail || !instruction.trim()) return;
    setSendingInstruction(true);
    try {
      await api.instructTask(detail.task.id, {
        instruction,
        target_agent_id: targetAgentId || null,
        trigger_revision: triggerRevision,
      });
      setInstruction("");
      setTriggerRevision(false);
      await loadDetail(detail.task.id, true);
      await onTasksChanged();
    } catch (err) {
      setError(err.message || "Failed to send instruction");
    } finally {
      setSendingInstruction(false);
    }
  }

  async function handleApproval(decision) {
    if (!detail) return;
    setSubmittingApproval(true);
    try {
      await api.approveTask(detail.task.id, {
        decision,
        notes: approvalNotes,
      });
      setApprovalNotes("");
      await loadDetail(detail.task.id, true);
      await onTasksChanged();
    } catch (err) {
      setError(err.message || "Failed to record decision");
    } finally {
      setSubmittingApproval(false);
    }
  }

  async function handleClearMessages() {
    if (!detail) return;
    await api.clearTaskMessages(detail.task.id);
    await loadDetail(detail.task.id, true);
    await onTasksChanged();
  }

  async function handleCopyDeliverable() {
    if (!detail?.result?.final_document) return;
    try {
      await navigator.clipboard.writeText(detail.result.final_document);
      setCopiedDoc(true);
      setTimeout(() => setCopiedDoc(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  const activeAgents = agents.filter((a) => a.is_active);
  const stageIdx = detail ? getStageIndex(detail.task.status) : 0;
  const showPendingBanner = hasPendingSnsOutput(detail);
  const agentMap = new Map(agents.map((a) => [a.id, a]));

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Multi-Agent Collaboration Workspace</h2>
          <div className="muted" style={{ fontSize: "0.9rem" }}>
            Execute objectives via SNS Agent Workbench, monitor handoffs, guide agents, and approve
            results.
          </div>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => onToggleNewTaskModal(!showNewTaskModal)}
        >
          {showNewTaskModal ? "Close New Task" : "+ New Collaborative Task"}
        </button>
      </div>

      {!snsConnected && (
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
            <strong>SNS Workbench not connected yet:</strong> Configure your{" "}
            <code>agents.snsihub.ai</code> Webhook URL before running tasks.
          </span>
          <button className="btn btn-primary btn-sm" onClick={onOpenSnsSettings}>
            Configure SNS Workbench
          </button>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      {showNewTaskModal && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 style={{ marginTop: 0 }}>Launch Collaborative Objective</h3>
          <form onSubmit={handleCreateTask} style={{ display: "grid", gap: 14 }}>
            <div className="grid-2">
              <div>
                <label className="label">Task Title</label>
                <input
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Q3 SaaS Product Launch Plan"
                  required
                  minLength={3}
                />
              </div>
              <div>
                <label className="label">Priority</label>
                <select
                  className="select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            </div>

            <div>
              <label className="label">Shared Team Objective</label>
              <textarea
                className="textarea"
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                placeholder="Describe the goal, constraints, target audience, and expected deliverables..."
                required
                minLength={10}
              />
            </div>

            <div>
              <label className="label">
                Select Participating Agents (leave all unchecked to include all {activeAgents.length}{" "}
                active agents)
              </label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {activeAgents.map((a) => {
                  const chosen = selectedAgentIds.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={`btn btn-sm ${chosen ? "btn-primary" : "btn-ghost"}`}
                      onClick={() => toggleAgentSelection(a.id)}
                    >
                      {a.name} ({a.role.replace("_", " ")})
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={requireApproval}
                    onChange={(e) => setRequireApproval(e.target.checked)}
                  />
                  <span>Require human approval gate</span>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={autoRun}
                    onChange={(e) => setAutoRun(e.target.checked)}
                  />
                  <span>Dispatch to SNS Workbench immediately</span>
                </label>
              </div>
              <button className="btn btn-primary" type="submit" disabled={creating}>
                {creating ? "Creating..." : autoRun ? "Create & Run on SNS Workbench" : "Save Task Draft"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="workspace-split">
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Tasks ({tasks.length})</div>
          {tasks.length === 0 ? (
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              No tasks yet. Create your first objective above.
            </p>
          ) : (
            tasks.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`task-list-item ${selectedTaskId === t.id ? "selected" : ""}`}
                onClick={() => onSelectTask(t.id)}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 6,
                  }}
                >
                  <strong style={{ fontSize: "0.92rem" }}>{t.title}</strong>
                  <span className={`badge badge-${t.status}`}>{t.status.replace("_", " ")}</span>
                </div>
                <div className="progress-track" style={{ marginBottom: 6 }}>
                  <div className="progress-fill" style={{ width: `${t.progress_pct}%` }} />
                </div>
                <div className="muted" style={{ fontSize: "0.76rem" }}>
                  {t.current_phase} • {t.progress_pct}%
                </div>
              </button>
            ))
          )}
        </div>

        <div>
          {!selectedTaskId ? (
            <div className="card">
              <p className="muted" style={{ margin: 0 }}>
                Select a task from the left panel or create a new collaborative task to inspect
                agent subtasks, inter-agent communication, and final deliverables.
              </p>
            </div>
          ) : loadingDetail && !detail ? (
            <div className="card">Loading workspace...</div>
          ) : detail ? (
            <div style={{ display: "grid", gap: 18 }}>
              {/* Task Status Banner */}
              <div className="card">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <h3 style={{ margin: 0 }}>{detail.task.title}</h3>
                      <span className={`badge badge-${detail.task.status}`}>
                        {detail.task.status.replace("_", " ")}
                      </span>
                      <span className="chip">Priority: {detail.task.priority}</span>
                      {detail.task.execution_id && (
                        <span className="chip">SNS Execution: {detail.task.execution_id}</span>
                      )}
                    </div>
                    <div className="objective-box">
                      <div className="muted" style={{ fontSize: "0.9rem", whiteSpace: "pre-line" }}>
                        {detail.task.objective.length > 260 && !expandObjective
                          ? `${detail.task.objective.slice(0, 260)}...`
                          : detail.task.objective}
                      </div>
                      {detail.task.objective.length > 260 && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setExpandObjective((v) => !v)}
                        >
                          {expandObjective ? "Show less" : "Show full objective"}
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={detail.task.status === "running"}
                      onClick={handleRunTask}
                    >
                      {detail.task.status === "running"
                        ? "Running on SNS Workbench..."
                        : detail.subtasks.length > 0
                          ? "Re-run on SNS Workbench"
                          : "Run on SNS Workbench"}
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleDeleteTask(detail.task.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {/* 4-Step Visual Stage Indicator */}
                <div className="stage-stepper">
                  {["1. Created", "2. SNS Agents", "3. Human Review", "4. Finalized"].map(
                    (label, idx) => (
                      <div
                        key={label}
                        className={`stage-step ${
                          detail.task.status === "failed" && idx === 1
                            ? "failed"
                            : idx < stageIdx
                              ? "done"
                              : idx === stageIdx
                                ? "active"
                                : ""
                        }`}
                      >
                        {label}
                      </div>
                    )
                  )}
                </div>

                {showPendingBanner && (
                  <div className="alert alert-warning" style={{ marginTop: 10, marginBottom: 10 }}>
                    <strong>SNS Workbench returned a pending workflow step instead of AI output:</strong>{" "}
                    Your live webhook returned <code>status: &quot;pending&quot;</code> and{" "}
                    <code>result: null</code>. In SNS Agent Workbench, verify{" "}
                    <strong>Switch → AI Agent → Code 3 → Respond to Webhook</strong>, click{" "}
                    <strong>Save</strong> + <strong>Update Live</strong>, then click{" "}
                    <strong>Re-run on SNS Workbench</strong>.
                  </div>
                )}

                {detail.task.error_message && (
                  <div className="alert alert-error" style={{ marginTop: 8 }}>
                    {detail.task.error_message}
                  </div>
                )}

                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${detail.task.progress_pct}%` }}
                  />
                </div>
                <div
                  className="muted"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "0.8rem",
                    marginTop: 6,
                  }}
                >
                  <span>Phase: {detail.task.current_phase}</span>
                  <span>{detail.task.progress_pct}%</span>
                </div>
              </div>

              {/* Subtasks & Inter-Agent Messages */}
              <div className="workspace-panels">
                <div className="card">
                  <h3 style={{ marginTop: 0 }}>
                    Subtasks & Delegations ({detail.subtasks.length})
                  </h3>
                  {detail.subtasks.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                      Click &ldquo;Run on SNS Workbench&rdquo; to dispatch this objective to your
                      SNS Workbench agents.
                    </p>
                  ) : (
                    detail.subtasks.map((st) => {
                      const owner = agentMap.get(st.agent_id);
                      return (
                        <div key={st.id} className="subtask-card">
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                              marginBottom: 6,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span
                                className="agent-dot"
                                style={{ background: owner?.avatar_color || "#6366f1" }}
                              />
                              <strong style={{ fontSize: "0.92rem" }}>{st.title}</strong>
                            </div>
                            <span className={`badge badge-${st.status}`}>
                              {st.status.replace("_", " ")}
                            </span>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              flexWrap: "wrap",
                              gap: 6,
                              marginBottom: 10,
                              fontSize: "0.78rem",
                            }}
                          >
                            <span className="chip">
                              {st.agent_name} • {st.agent_role.replace("_", " ")}
                            </span>
                            {st.delegated_by_name && (
                              <span
                                className="chip"
                                style={{
                                  borderColor: "rgba(139, 92, 246, 0.5)",
                                  color: "#ddd6fe",
                                }}
                              >
                                Delegated by {st.delegated_by_name}
                              </span>
                            )}
                          </div>
                          {st.output && (
                            <div style={{ fontSize: "0.86rem", marginBottom: 6 }}>
                              <FormattedText content={st.output} />
                            </div>
                          )}
                          {st.key_findings?.length > 0 && (
                            <ul
                              className="muted"
                              style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: "0.82rem" }}
                            >
                              {st.key_findings.map((f, idx) => (
                                <li key={idx}>{f}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="card">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 12,
                    }}
                  >
                    <h3 style={{ margin: 0 }}>
                      Agent Communication Stream ({detail.messages.length})
                    </h3>
                    {detail.messages.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleClearMessages}
                      >
                        Clear Log
                      </button>
                    )}
                  </div>
                  <div className="message-feed">
                    {detail.messages.length === 0 ? (
                      <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                        Agent handoffs, delegations, SNS Workbench status updates, and human
                        instructions appear here.
                      </p>
                    ) : (
                      detail.messages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`message-item ${
                            msg.sender_type === "human"
                              ? "human"
                              : msg.message_type === "delegation"
                                ? "delegation"
                                : ""
                          }`}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                              marginBottom: 6,
                              fontSize: "0.78rem",
                            }}
                          >
                            <strong>
                              {msg.sender_name} → {msg.recipient_name}
                            </strong>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span className="muted" style={{ fontSize: "0.72rem" }}>
                                {new Date(msg.created_at).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                              <span className="chip">{msg.message_type}</span>
                            </div>
                          </div>
                          <div style={{ fontSize: "0.85rem" }}>
                            <FormattedText content={msg.content} />
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Human Instruction Box */}
                  <form
                    onSubmit={handleSendInstruction}
                    style={{
                      marginTop: 14,
                      borderTop: "1px solid var(--border-soft)",
                      paddingTop: 12,
                      display: "grid",
                      gap: 10,
                    }}
                  >
                    <label className="label" style={{ marginBottom: 0 }}>
                      Provide Human Instruction to Agents
                    </label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 62 }}
                      value={instruction}
                      onChange={(e) => setInstruction(e.target.value)}
                      placeholder="e.g., Focus the marketing budget on organic channels and keep Q1 spend under $15k..."
                    />
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <select
                        className="select"
                        style={{ width: "auto", minWidth: 160 }}
                        value={targetAgentId}
                        onChange={(e) => setTargetAgentId(e.target.value)}
                      >
                        <option value="">All Participating Agents</option>
                        {detail.agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.role.replace("_", " ")})
                          </option>
                        ))}
                      </select>

                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: "0.82rem",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={triggerRevision}
                          onChange={(e) => setTriggerRevision(e.target.checked)}
                        />
                        <span>Re-run on SNS Workbench</span>
                      </label>

                      <button
                        className="btn btn-primary btn-sm"
                        type="submit"
                        disabled={sendingInstruction || !instruction.trim()}
                      >
                        {sendingInstruction ? "Sending..." : "Send Instruction"}
                      </button>
                    </div>
                  </form>
                </div>
              </div>

              {/* Consolidated Final Result & Human Approval Gate */}
              {detail.result && (
                <div className="card">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 10,
                      marginBottom: 12,
                    }}
                  >
                    <div>
                      <h3 style={{ margin: 0 }}>
                        Consolidated Final Deliverable (v{detail.result.version})
                      </h3>
                      <div className="muted" style={{ fontSize: "0.85rem", marginTop: 4 }}>
                        {detail.result.summary}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {detail.result.contributing_agents?.map((ca) => (
                        <span className="chip" key={ca.agent_id}>
                          {ca.name}
                        </span>
                      ))}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setRawDocMode((v) => !v)}
                      >
                        {rawDocMode ? "Formatted View" : "Raw Text"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleCopyDeliverable}
                      >
                        {copiedDoc ? "Copied!" : "Copy Deliverable"}
                      </button>
                    </div>
                  </div>

                  <div className="doc-preview">
                    {rawDocMode ? (
                      <pre className="json-pre" style={{ margin: 0 }}>
                        {detail.result.final_document}
                      </pre>
                    ) : (
                      <FormattedText content={detail.result.final_document} />
                    )}
                  </div>

                  {detail.result.action_items?.length > 0 && (
                    <div style={{ marginTop: 14 }}>
                      <strong style={{ fontSize: "0.88rem" }}>Recommended Action Items</strong>
                      <ul style={{ margin: "6px 0 0", paddingLeft: 20, fontSize: "0.86rem" }}>
                        {detail.result.action_items.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div
                    style={{
                      marginTop: 16,
                      borderTop: "1px solid var(--border-soft)",
                      paddingTop: 14,
                    }}
                  >
                    <label className="label">Human Review & Decision Gate</label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 62, marginBottom: 10 }}
                      value={approvalNotes}
                      onChange={(e) => setApprovalNotes(e.target.value)}
                      placeholder="Add approval sign-off notes or revision feedback for SNS Workbench..."
                    />
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <button
                        className="btn btn-success"
                        disabled={submittingApproval}
                        onClick={() => handleApproval("approved")}
                      >
                        Approve Result
                      </button>
                      <button
                        className="btn btn-warning"
                        disabled={submittingApproval}
                        onClick={() => handleApproval("revision_requested")}
                      >
                        Request Revision & Re-run
                      </button>
                      <button
                        className="btn btn-danger"
                        disabled={submittingApproval}
                        onClick={() => handleApproval("rejected")}
                      >
                        Reject Output
                      </button>
                    </div>

                    {detail.approvals?.length > 0 && (
                      <div style={{ marginTop: 14 }}>
                        <div className="muted" style={{ fontSize: "0.8rem", marginBottom: 6 }}>
                          Approval Audit History
                        </div>
                        {detail.approvals.map((ap) => (
                          <div
                            key={ap.id}
                            style={{
                              fontSize: "0.82rem",
                              padding: "6px 10px",
                              background: "var(--bg-input)",
                              borderRadius: 8,
                              marginBottom: 6,
                              display: "flex",
                              justifyContent: "space-between",
                              gap: 10,
                            }}
                          >
                            <span>
                              <strong>{ap.decision.replace("_", " ").toUpperCase()}</strong> by{" "}
                              {ap.reviewed_by}
                              {ap.notes ? ` — "${ap.notes}"` : ""}
                            </span>
                            <span className="muted">
                              {new Date(ap.created_at).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
