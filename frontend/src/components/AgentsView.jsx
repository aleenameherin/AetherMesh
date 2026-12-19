import { useState } from "react";
import { api } from "../api";

const ROLE_OPTIONS = [
  { value: "marketing", label: "Marketing" },
  { value: "finance", label: "Finance" },
  { value: "research", label: "Research" },
  { value: "content_creation", label: "Content Creation" },
  { value: "customer_support", label: "Customer Support" },
  { value: "data_analysis", label: "Data Analysis" },
  { value: "custom", label: "Custom Specialist" },
];

const COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f97316", "#ec4899", "#8b5cf6", "#14b8a6"];

export default function AgentsView({ agents, presets, onRefresh }) {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState("marketing");
  const [specialty, setSpecialty] = useState("");
  const [instructions, setInstructions] = useState("");
  const [capabilitiesText, setCapabilitiesText] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [canDelegate, setCanDelegate] = useState(true);
  const [avatarColor, setAvatarColor] = useState(COLORS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function resetForm() {
    setEditingId(null);
    setName("");
    setRole("marketing");
    setSpecialty("");
    setInstructions("");
    setCapabilitiesText("");
    setWebhookUrl("");
    setCanDelegate(true);
    setAvatarColor(COLORS[0]);
    setError("");
  }

  function startEdit(agent) {
    setEditingId(agent.id);
    setName(agent.name);
    setRole(agent.role);
    setSpecialty(agent.specialty || "");
    setInstructions(agent.instructions);
    setCapabilitiesText((agent.capabilities || []).join(", "));
    setWebhookUrl(agent.webhook_url || "");
    setCanDelegate(agent.can_delegate);
    setAvatarColor(agent.avatar_color || COLORS[0]);
    setShowForm(true);
    setError("");
  }

  function applyPreset(preset) {
    setEditingId(null);
    setName(preset.name);
    setRole(preset.role);
    setSpecialty(preset.specialty);
    setInstructions(preset.instructions);
    setCapabilitiesText((preset.capabilities || []).join(", "));
    setWebhookUrl("");
    setCanDelegate(true);
    setAvatarColor(preset.avatar_color || COLORS[0]);
    setShowForm(true);
    setError("");
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const payload = {
      name,
      role,
      specialty,
      instructions,
      capabilities: capabilitiesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      webhook_url: webhookUrl.trim(),
      can_delegate: canDelegate,
      avatar_color: avatarColor,
    };

    try {
      if (editingId) {
        await api.updateAgent(editingId, payload);
      } else {
        await api.createAgent(payload);
      }
      resetForm();
      setShowForm(false);
      await onRefresh();
    } catch (err) {
      setError(err.message || "Failed to save agent");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(agent) {
    await api.updateAgent(agent.id, { is_active: !agent.is_active });
    await onRefresh();
  }

  async function handleDelete(agent) {
    if (!window.confirm(`Delete agent "${agent.name}"?`)) return;
    await api.deleteAgent(agent.id);
    await onRefresh();
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Specialized AI Agent Team</h2>
          <div className="muted" style={{ fontSize: "0.9rem" }}>
            Configure agent responsibilities, instructions, and optional per-agent SNS Workbench
            webhook URLs.
          </div>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => {
            if (showForm) {
              setShowForm(false);
              resetForm();
            } else {
              resetForm();
              setShowForm(true);
            }
          }}
        >
          {showForm ? "Close Editor" : "+ Create Specialized Agent"}
        </button>
      </div>

      {presets.length > 0 && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: 10 }}>
            Quick-Load Role Template
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {presets.map((p) => (
              <button
                key={p.key}
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => applyPreset(p)}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 99,
                    background: p.avatar_color,
                    display: "inline-block",
                  }}
                />
                {p.name} ({p.role.replace("_", " ")})
              </button>
            ))}
          </div>
        </div>
      )}

      {showForm && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 style={{ marginTop: 0 }}>{editingId ? "Edit Agent" : "Create New AI Agent"}</h3>
          {error && <div className="alert alert-error">{error}</div>}
          <form onSubmit={handleSubmit} style={{ display: "grid", gap: 14 }}>
            <div className="grid-2">
              <div>
                <label className="label">Agent Name</label>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Pulse Marketing"
                  required
                  minLength={2}
                />
              </div>
              <div>
                <label className="label">Role / Domain</label>
                <select className="select" value={role} onChange={(e) => setRole(e.target.value)}>
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid-2">
              <div>
                <label className="label">Specialty Summary</label>
                <input
                  className="input"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  placeholder="e.g., GTM strategy, channel mix, growth campaigns"
                />
              </div>
              <div>
                <label className="label">Capabilities (comma-separated)</label>
                <input
                  className="input"
                  value={capabilitiesText}
                  onChange={(e) => setCapabilitiesText(e.target.value)}
                  placeholder="Market Research, ROI Modeling, Copywriting"
                />
              </div>
            </div>

            <div>
              <label className="label">
                Dedicated SNS Workbench Webhook URL (optional — overrides global Orchestrator URL)
              </label>
              <input
                className="input"
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://agents.snsihub.ai/webhook/..."
              />
            </div>

            <div>
              <label className="label">System Instructions & Responsibility</label>
              <textarea
                className="textarea"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Describe how this agent operates, what outputs it produces, and how it collaborates with peers..."
                required
                minLength={5}
              />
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
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={canDelegate}
                    onChange={(e) => setCanDelegate(e.target.checked)}
                  />
                  <span>Allow agent to delegate subtasks to peers</span>
                </label>

                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span className="muted" style={{ fontSize: "0.82rem" }}>
                    Color:
                  </span>
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAvatarColor(c)}
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 99,
                        background: c,
                        border: avatarColor === c ? "2px solid #fff" : "2px solid transparent",
                        cursor: "pointer",
                      }}
                    />
                  ))}
                </div>
              </div>

              <button className="btn btn-primary" type="submit" disabled={saving}>
                {saving ? "Saving..." : editingId ? "Save Changes" : "Add Agent to Team"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="grid-3">
        {agents.map((agent) => (
          <div className="card" key={agent.id} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div className="agent-avatar" style={{ background: agent.avatar_color }}>
                  {agent.name.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontWeight: 700 }}>{agent.name}</div>
                  <div className="muted" style={{ fontSize: "0.8rem", textTransform: "capitalize" }}>
                    {agent.role.replace("_", " ")}
                  </div>
                </div>
              </div>
              <span className={`badge badge-${agent.is_active ? agent.status : "failed"}`}>
                {agent.is_active ? agent.status : "paused"}
              </span>
            </div>

            {agent.specialty && (
              <div style={{ fontSize: "0.85rem", color: "#cbd5e1" }}>{agent.specialty}</div>
            )}

            <div className="muted" style={{ fontSize: "0.83rem", flex: 1 }}>
              {agent.instructions}
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {agent.webhook_url && (
                <span
                  className="chip"
                  style={{ borderColor: "rgba(16, 185, 129, 0.45)", color: "#6ee7b7" }}
                >
                  Dedicated SNS Webhook
                </span>
              )}
              {(agent.capabilities || []).map((cap) => (
                <span className="chip" key={cap}>
                  {cap}
                </span>
              ))}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                borderTop: "1px solid var(--border-soft)",
                paddingTop: 10,
                fontSize: "0.8rem",
              }}
            >
              <span className="muted">
                {agent.can_delegate ? "Can delegate" : "No delegation"} • {agent.tasks_completed} done
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn btn-ghost btn-sm" onClick={() => toggleActive(agent)}>
                  {agent.is_active ? "Pause" : "Enable"}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => startEdit(agent)}>
                  Edit
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => handleDelete(agent)}>
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
