import { useState } from "react";
import { api } from "../api";

const ORCHESTRATOR_REQUEST_SAMPLE = `{
  "source": "aethermesh-frontend",
  "event": "multi_agent_task",
  "action": "run_task",
  "task": {
    "id": "...",
    "title": "Q3 Product Launch",
    "objective": "Plan research, ROI budget, GTM campaign, copy, and support FAQ."
  },
  "agents": [
    { "id": "...", "name": "Nova Research", "role": "research", "instructions": "..." }
  ],
  "human_instructions": ["Keep Q1 paid spend under $15k"]
}`;

const ORCHESTRATOR_RESPONSE_SAMPLE = `{
  "status": "success",
  "executionId": "exec_abc123",
  "subtasks": [
    {
      "agent_role": "research",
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
      "content": "Sharing market sizing brief."
    }
  ],
  "result": {
    "summary": "Executive summary of consolidated plan.",
    "final_document": "# Consolidated Plan\\n...",
    "action_items": ["Action 1", "Action 2"]
  }
}`;

export default function SnsSettingsView({ onSaved }) {
  const initial = api.getSnsConfig();
  const [form, setForm] = useState(initial);
  const [customHeadersText, setCustomHeadersText] = useState(
    JSON.stringify(initial.customHeaders || {}, null, 2)
  );
  const [profiles, setProfiles] = useState(() => api.listSnsProfiles());
  const [profileName, setProfileName] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  // Supabase DB state
  const [sbForm, setSbForm] = useState(() => api.getSupabaseConfig());
  const [sbStatusMsg, setSbStatusMsg] = useState("");
  const [sbErrorMsg, setSbErrorMsg] = useState("");
  const [sbTesting, setSbTesting] = useState(false);
  const [sbSyncing, setSbSyncing] = useState(false);

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setSavedMsg("");
    setErrorMsg("");
  }

  function parseHeadersInput() {
    const trimmed = customHeadersText.trim();
    if (!trimmed) return {};
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Custom Headers must be a JSON object (e.g. {\"x-workspace\": \"prod\"}).");
    }
    return parsed;
  }

  async function handleSave(e) {
    e.preventDefault();
    setErrorMsg("");
    setSavedMsg("");
    try {
      const headersObj = parseHeadersInput();
      const saved = api.saveSnsConfig({
        ...form,
        orchestratorWebhookUrl: form.orchestratorWebhookUrl.trim(),
        instructionWebhookUrl: form.instructionWebhookUrl.trim(),
        approvalWebhookUrl: form.approvalWebhookUrl.trim(),
        healthWebhookUrl: form.healthWebhookUrl.trim(),
        apiKey: form.apiKey.trim(),
        authHeader: form.authHeader.trim() || "Authorization",
        sourceId: form.sourceId.trim() || "aethermesh-frontend",
        customHeaders: headersObj,
      });
      setForm(saved);
      setSavedMsg("SNS Workbench backend configuration saved.");
      if (onSaved) await onSaved();
    } catch (err) {
      setErrorMsg(err.message || "Invalid configuration.");
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    setErrorMsg("");
    try {
      const headersObj = parseHeadersInput();
      const cfg = api.saveSnsConfig({
        ...form,
        orchestratorWebhookUrl: form.orchestratorWebhookUrl.trim(),
        instructionWebhookUrl: form.instructionWebhookUrl.trim(),
        approvalWebhookUrl: form.approvalWebhookUrl.trim(),
        healthWebhookUrl: form.healthWebhookUrl.trim(),
        apiKey: form.apiKey.trim(),
        authHeader: form.authHeader.trim() || "Authorization",
        customHeaders: headersObj,
      });
      const res = await api.testSnsConnection(
        cfg.healthWebhookUrl || cfg.orchestratorWebhookUrl,
        cfg
      );
      setTestResult(res);
      if (onSaved) await onSaved();
    } catch (err) {
      setErrorMsg(err.message || "Failed to reach SNS Workbench webhook.");
    } finally {
      setTesting(false);
    }
  }

  async function handleResetToEnv() {
    const defaults = api.resetSnsConfigToEnv();
    setForm(defaults);
    setCustomHeadersText(JSON.stringify(defaults.customHeaders || {}, null, 2));
    setTestResult(null);
    setErrorMsg("");
    setSavedMsg("Reset connection settings to .env defaults.");
    if (onSaved) await onSaved();
  }

  function handleSaveProfile() {
    setErrorMsg("");
    try {
      const headersObj = parseHeadersInput();
      const nextList = api.saveSnsProfile(profileName, {
        ...form,
        customHeaders: headersObj,
      });
      setProfiles(nextList);
      setProfileName("");
      setSavedMsg("Saved connection profile.");
    } catch (err) {
      setErrorMsg(err.message || "Could not save profile.");
    }
  }

  async function handleLoadProfile(profile) {
    const saved = api.saveSnsConfig(profile.config);
    setForm(saved);
    setCustomHeadersText(JSON.stringify(saved.customHeaders || {}, null, 2));
    setSavedMsg(`Loaded profile "${profile.name}".`);
    setErrorMsg("");
    if (onSaved) await onSaved();
  }

  function handleDeleteProfile(profileId) {
    setProfiles(api.deleteSnsProfile(profileId));
  }

  function handleExportConfig() {
    const payload = JSON.stringify(api.getSnsConfig(), null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sns-workbench-connection.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImportConfig(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const saved = api.saveSnsConfig(parsed);
        setForm(saved);
        setCustomHeadersText(JSON.stringify(saved.customHeaders || {}, null, 2));
        setSavedMsg("Imported SNS Workbench configuration.");
        setErrorMsg("");
        if (onSaved) await onSaved();
      } catch {
        setErrorMsg("Selected file is not valid JSON configuration.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  const canTest = Boolean((form.healthWebhookUrl || form.orchestratorWebhookUrl || "").trim());

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Configurable SNS Workbench Backend</h2>
          <div className="muted" style={{ fontSize: "0.9rem" }}>
            Configure endpoints, auth headers, timeouts, execution mode, and environment profiles
            for <code>https://agents.snsihub.ai/</code>.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleExportConfig}>
            Export Config
          </button>
          <label className="btn btn-ghost btn-sm" style={{ cursor: "pointer" }}>
            Import Config
            <input
              type="file"
              accept="application/json"
              onChange={handleImportConfig}
              style={{ display: "none" }}
            />
          </label>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleResetToEnv}>
            Reset to .env Defaults
          </button>
        </div>
      </div>

      {/* Saved Connection Profiles */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 10,
          }}
        >
          <strong>Connection Profiles (Dev / Staging / Production)</strong>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="input"
              style={{ width: 200, padding: "6px 10px" }}
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="Profile name (e.g. Prod)"
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!profileName.trim()}
              onClick={handleSaveProfile}
            >
              Save Current as Profile
            </button>
          </div>
        </div>
        {profiles.length === 0 ? (
          <div className="muted" style={{ fontSize: "0.84rem" }}>
            No saved profiles yet. Save your active settings to switch quickly between SNS
            Workbench environments.
          </div>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {profiles.map((p) => (
              <div
                key={p.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 8px",
                  borderRadius: 8,
                  background: "var(--bg-input)",
                  border: "1px solid var(--border)",
                }}
              >
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ border: "none", padding: "2px 6px" }}
                  onClick={() => handleLoadProfile(p)}
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ border: "none", padding: "2px 6px", color: "#f87171" }}
                  onClick={() => handleDeleteProfile(p.id)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <h3 style={{ marginTop: 0 }}>Endpoints, Auth & Transport Settings</h3>
        {savedMsg && <div className="alert alert-info">{savedMsg}</div>}
        {errorMsg && <div className="alert alert-error">{errorMsg}</div>}
        {testResult && (
          <div className="alert alert-info">
            <strong>
              Connected to {testResult.target} ({testResult.latencyMs} ms)
            </strong>
            <pre style={{ margin: "8px 0 0", whiteSpace: "pre-wrap", fontSize: "0.82rem" }}>
              {JSON.stringify(testResult.response, null, 2)}
            </pre>
          </div>
        )}

        <form onSubmit={handleSave} style={{ display: "grid", gap: 14 }}>
          <div>
            <label className="label">Primary Orchestrator Webhook URL</label>
            <input
              className="input"
              type="url"
              value={form.orchestratorWebhookUrl}
              onChange={(e) => updateField("orchestratorWebhookUrl", e.target.value)}
              placeholder="https://agents.snsihub.ai/webhook/..."
            />
          </div>

          <div className="grid-3">
            <div>
              <label className="label">Human Instruction Webhook (optional override)</label>
              <input
                className="input"
                type="url"
                value={form.instructionWebhookUrl}
                onChange={(e) => updateField("instructionWebhookUrl", e.target.value)}
                placeholder="Defaults to Primary URL"
              />
            </div>
            <div>
              <label className="label">Approval Decision Webhook (optional override)</label>
              <input
                className="input"
                type="url"
                value={form.approvalWebhookUrl}
                onChange={(e) => updateField("approvalWebhookUrl", e.target.value)}
                placeholder="Defaults to Primary URL"
              />
            </div>
            <div>
              <label className="label">Health / Ping Webhook (optional override)</label>
              <input
                className="input"
                type="url"
                value={form.healthWebhookUrl}
                onChange={(e) => updateField("healthWebhookUrl", e.target.value)}
                placeholder="Defaults to Primary URL"
              />
            </div>
          </div>

          <div className="grid-3">
            <div>
              <label className="label">Execution Mode</label>
              <select
                className="select"
                value={form.executionMode}
                onChange={(e) => updateField("executionMode", e.target.value)}
              >
                <option value="auto">Auto (per-agent if URLs set, else orchestrator)</option>
                <option value="orchestrator">Single Orchestrator Webhook</option>
                <option value="per_agent">Per-Agent Webhooks (sequential handoff)</option>
              </select>
            </div>
            <div>
              <label className="label">HTTP Method</label>
              <select
                className="select"
                value={form.httpMethod}
                onChange={(e) => updateField("httpMethod", e.target.value)}
              >
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
              </select>
            </div>
            <div>
              <label className="label">Request Timeout (seconds)</label>
              <input
                className="input"
                type="number"
                min={5}
                max={300}
                value={form.timeoutSeconds}
                onChange={(e) => updateField("timeoutSeconds", Number(e.target.value))}
              />
            </div>
          </div>

          <div className="grid-3">
            <div>
              <label className="label">Authentication Mode</label>
              <select
                className="select"
                value={form.authType}
                onChange={(e) => updateField("authType", e.target.value)}
              >
                <option value="bearer">Bearer Token</option>
                <option value="header">Raw API Key Header</option>
                <option value="none">None (Open Webhook)</option>
              </select>
            </div>
            <div>
              <label className="label">Auth Header Name</label>
              <input
                className="input"
                value={form.authHeader}
                onChange={(e) => updateField("authHeader", e.target.value)}
                disabled={form.authType === "none"}
                placeholder="Authorization or x-api-key"
              />
            </div>
            <div>
              <label className="label">API Key / Token</label>
              <input
                className="input"
                type="password"
                value={form.apiKey}
                onChange={(e) => updateField("apiKey", e.target.value)}
                disabled={form.authType === "none"}
                placeholder="Leave blank if open"
              />
            </div>
          </div>

          <div className="grid-2">
            <div>
              <label className="label">Custom HTTP Headers (JSON object)</label>
              <textarea
                className="textarea"
                style={{ minHeight: 82, fontFamily: "monospace", fontSize: "0.84rem" }}
                value={customHeadersText}
                onChange={(e) => {
                  setCustomHeadersText(e.target.value);
                  setSavedMsg("");
                  setErrorMsg("");
                }}
                placeholder='{"x-workspace": "default"}'
              />
            </div>
            <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
              <div>
                <label className="label">Payload Source Identifier</label>
                <input
                  className="input"
                  value={form.sourceId}
                  onChange={(e) => updateField("sourceId", e.target.value)}
                  placeholder="aethermesh-frontend"
                />
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={Boolean(form.notifyOnInstruction)}
                  onChange={(e) => updateField("notifyOnInstruction", e.target.checked)}
                />
                <span>Send webhook event on human instructions</span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={Boolean(form.notifyOnApproval)}
                  onChange={(e) => updateField("notifyOnApproval", e.target.checked)}
                />
                <span>Send webhook event on human approval/rejection</span>
              </label>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button className="btn btn-primary" type="submit">
              Save Connection
            </button>
            <button
              className="btn btn-ghost"
              type="button"
              disabled={testing || !canTest}
              onClick={handleTest}
            >
              {testing ? "Testing..." : "Test Webhook Connection"}
            </button>
          </div>
        </form>
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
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
            <h3 style={{ margin: 0 }}>Supabase Cloud Database (Optional Persistence)</h3>
            <div className="muted" style={{ fontSize: "0.82rem", marginTop: 2 }}>
              Sync accounts, agents, tasks, subtasks, messages, deliverables, and approvals to
              Supabase PostgreSQL. Run <code>supabase_schema.sql</code> in your Supabase SQL Editor
              first.
            </div>
          </div>
          <span
            className={`badge ${
              sbForm.url && sbForm.anonKey ? "badge-completed" : "badge-idle"
            }`}
          >
            {sbForm.url && sbForm.anonKey ? "Configured" : "Local Only"}
          </span>
        </div>

        {sbStatusMsg && <div className="alert alert-info">{sbStatusMsg}</div>}
        {sbErrorMsg && <div className="alert alert-error">{sbErrorMsg}</div>}

        <div className="grid-2" style={{ marginBottom: 12 }}>
          <div>
            <label className="label">Supabase Project URL</label>
            <input
              className="input"
              type="url"
              value={sbForm.url}
              onChange={(e) => {
                setSbForm((prev) => ({ ...prev, url: e.target.value }));
                setSbStatusMsg("");
                setSbErrorMsg("");
              }}
              placeholder="https://your-project-ref.supabase.co"
            />
          </div>
          <div>
            <label className="label">Supabase Anon / Publishable Key</label>
            <input
              className="input"
              type="password"
              value={sbForm.anonKey}
              onChange={(e) => {
                setSbForm((prev) => ({ ...prev, anonKey: e.target.value }));
                setSbStatusMsg("");
                setSbErrorMsg("");
              }}
              placeholder="eyJhbGciOi..."
            />
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={async () => {
              setSbErrorMsg("");
              setSbStatusMsg("");
              const saved = api.saveSupabaseConfig(sbForm);
              setSbForm(saved);
              setSbStatusMsg("Supabase settings saved.");
              if (onSaved) await onSaved();
            }}
          >
            Save Supabase Config
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={sbTesting || !sbForm.url.trim() || !sbForm.anonKey.trim()}
            onClick={async () => {
              setSbTesting(true);
              setSbErrorMsg("");
              setSbStatusMsg("");
              try {
                api.saveSupabaseConfig(sbForm);
                const res = await api.testSupabaseConnection(sbForm);
                setSbStatusMsg(`Connected to Supabase (${res.latencyMs} ms).`);
                if (onSaved) await onSaved();
              } catch (err) {
                setSbErrorMsg(err.message || "Supabase connection failed.");
              } finally {
                setSbTesting(false);
              }
            }}
          >
            {sbTesting ? "Testing..." : "Test Supabase"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={sbSyncing || !sbForm.url.trim() || !sbForm.anonKey.trim()}
            onClick={async () => {
              setSbSyncing(true);
              setSbErrorMsg("");
              setSbStatusMsg("");
              try {
                api.saveSupabaseConfig(sbForm);
                const stats = await api.syncNowToSupabase();
                setSbStatusMsg(
                  `Synced workspace to Supabase (${stats.agents} agents, ${stats.tasks} tasks, ${stats.messages} messages).`
                );
                if (onSaved) await onSaved();
              } catch (err) {
                setSbErrorMsg(err.message || "Supabase sync failed.");
              } finally {
                setSbSyncing(false);
              }
            }}
          >
            {sbSyncing ? "Syncing..." : "Sync Workspace Now"}
          </button>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Request Sent to SNS Workbench</h3>
          <div className="muted" style={{ fontSize: "0.82rem", marginBottom: 10 }}>
            Configure your Webhook Trigger node in <code>agents.snsihub.ai</code> to receive this
            JSON body:
          </div>
          <pre className="doc-preview" style={{ margin: 0 }}>
            {ORCHESTRATOR_REQUEST_SAMPLE}
          </pre>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Expected Response from SNS Workbench</h3>
          <div className="muted" style={{ fontSize: "0.82rem", marginBottom: 10 }}>
            Return structured multi-agent JSON (or plain <code>summary</code> / <code>output</code>{" "}
            / text) from your Webhook Response node:
          </div>
          <pre className="doc-preview" style={{ margin: 0 }}>
            {ORCHESTRATOR_RESPONSE_SAMPLE}
          </pre>
        </div>
      </div>
    </div>
  );
}
