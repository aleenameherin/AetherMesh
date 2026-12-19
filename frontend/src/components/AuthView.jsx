import { useState } from "react";
import { api, setToken } from "../api";

const ROLES = [
  "Marketing",
  "Finance",
  "Research",
  "Content Creation",
  "Customer Support",
  "Data Analysis",
];

export default function AuthView({ onAuthenticated }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res =
        mode === "register"
          ? await api.register({ name, email, password })
          : await api.login({ email, password });
      setToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-hero">
          <div className="brand" style={{ marginBottom: 16 }}>
            <div className="brand-mark">AM</div>
            <div>
              <strong>AetherMesh</strong>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                AI-Powered Multi-Agent Collaboration Platform
              </div>
            </div>
          </div>
          <h1>Orchestrate a Team of Specialized AI Agents in One Workspace</h1>
          <p>
            Create domain-specific agents that decompose objectives, share findings, delegate
            subtasks to peers, and deliver consolidated results with human-in-the-loop approval.
          </p>
          <div className="role-pills">
            {ROLES.map((r) => (
              <span className="role-pill" key={r}>
                {r}
              </span>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${mode === "login" ? "active" : ""}`}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`tab-btn ${mode === "register" ? "active" : ""}`}
              onClick={() => {
                setMode("register");
                setError("");
              }}
            >
              Create Account
            </button>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {mode === "register" && (
            <div className="alert alert-info">
              New accounts automatically receive 6 starter specialized AI agents ready to
              collaborate.
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: "grid", gap: 13 }}>
            {mode === "register" && (
              <div>
                <label className="label">Full Name</label>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  required
                  minLength={2}
                />
              </div>
            )}
            <div>
              <label className="label">Email Address</label>
              <input
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                required
              />
            </div>
            <div>
              <label className="label">Password</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                required
                minLength={mode === "register" ? 6 : 1}
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={loading}>
              {loading
                ? "Please wait..."
                : mode === "register"
                  ? "Create Workspace & Provision Agents"
                  : "Enter Workspace"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
