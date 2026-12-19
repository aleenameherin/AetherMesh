import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

const ROLE_LABELS = {
  admin: "Admin (Full Access)",
  supervisor: "Supervisor (Approve & Guide)",
  member: "Member (Create & Run Tasks)",
};

export default function UsersView({ currentUser, onUserUpdated }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingUser, setEditingUser] = useState(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("member");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listUsers();
      setUsers(list);
    } catch (err) {
      setErrorMsg(err.message || "Failed to load users.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  function resetForm() {
    setEditingUser(null);
    setName("");
    setEmail("");
    setPassword("");
    setRole("member");
    setErrorMsg("");
  }

  function startCreate() {
    resetForm();
    setShowForm(true);
  }

  function startEdit(u) {
    setEditingUser(u);
    setName(u.name);
    setEmail(u.email);
    setPassword("");
    setRole(u.role || "member");
    setErrorMsg("");
    setStatusMsg("");
    setShowForm(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      if (editingUser) {
        const updated = await api.updateUser(editingUser.id, {
          name,
          role,
          password: password.trim() || undefined,
        });
        setStatusMsg(`Updated user "${updated.name}".`);
        if (updated.id === currentUser.id && onUserUpdated) {
          await onUserUpdated(updated);
        }
      } else {
        const created = await api.createUser({
          name,
          email,
          password,
          role,
        });
        setStatusMsg(`Created user "${created.name}" (${created.email}) with starter AI agents.`);
      }
      resetForm();
      setShowForm(false);
      await loadUsers();
    } catch (err) {
      setErrorMsg(err.message || "Failed to save user.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(u) {
    if (u.id === currentUser.id) return;
    setErrorMsg("");
    setStatusMsg("");
    try {
      await api.updateUser(u.id, { is_active: !(u.is_active ?? true) });
      setStatusMsg(
        `${u.name} is now ${(u.is_active ?? true) ? "deactivated" : "active"}.`
      );
      await loadUsers();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update user status.");
    }
  }

  async function handleDelete(u) {
    if (u.id === currentUser.id) return;
    if (!window.confirm(`Delete user "${u.name}" (${u.email})?`)) return;
    setErrorMsg("");
    setStatusMsg("");
    try {
      await api.deleteUser(u.id);
      setStatusMsg(`Removed user "${u.name}".`);
      await loadUsers();
    } catch (err) {
      setErrorMsg(err.message || "Failed to delete user.");
    }
  }

  const activeCount = users.filter((u) => u.is_active !== false).length;
  const adminCount = users.filter((u) => (u.role || "admin") === "admin").length;

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>User Management</h2>
          <div className="muted" style={{ fontSize: "0.9rem" }}>
            Manage workspace members, roles (Admin, Supervisor, Member), and account status.
            {api.isSupabaseConfigured()
              ? " Synced with Supabase PostgreSQL."
              : " Stored in local browser workspace."}
          </div>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => (showForm ? setShowForm(false) : startCreate())}
        >
          {showForm ? "Close Form" : "+ Add User"}
        </button>
      </div>

      <div className="stats-grid" style={{ marginBottom: 18 }}>
        <div className="stat-card">
          <div className="stat-label">Total Users</div>
          <div className="stat-value">{users.length}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Active Accounts</div>
          <div className="stat-value" style={{ color: "#34d399" }}>
            {activeCount}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Administrators</div>
          <div className="stat-value" style={{ color: "#818cf8" }}>
            {adminCount}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Your Role</div>
          <div className="stat-value" style={{ fontSize: "1.25rem", textTransform: "capitalize" }}>
            {currentUser?.role || "admin"}
          </div>
        </div>
      </div>

      {statusMsg && <div className="alert alert-info">{statusMsg}</div>}
      {errorMsg && <div className="alert alert-error">{errorMsg}</div>}

      {showForm && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 style={{ marginTop: 0 }}>
            {editingUser ? `Edit User: ${editingUser.name}` : "Add New Workspace User"}
          </h3>
          <form onSubmit={handleSubmit} style={{ display: "grid", gap: 14 }}>
            <div className="grid-2">
              <div>
                <label className="label">Full Name</label>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Mohammed Anas M"
                  required
                  minLength={2}
                />
              </div>
              <div>
                <label className="label">Email Address</label>
                <input
                  className="input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="member@company.com"
                  required
                  disabled={Boolean(editingUser)}
                />
              </div>
            </div>

            <div className="grid-2">
              <div>
                <label className="label">Role</label>
                <select
                  className="select"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="admin">{ROLE_LABELS.admin}</option>
                  <option value="supervisor">{ROLE_LABELS.supervisor}</option>
                  <option value="member">{ROLE_LABELS.member}</option>
                </select>
              </div>
              <div>
                <label className="label">
                  {editingUser ? "New Password (leave blank to keep current)" : "Password (min 6 chars)"}
                </label>
                <input
                  className="input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  required={!editingUser}
                  minLength={editingUser ? 0 : 6}
                />
              </div>
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn btn-primary" type="submit" disabled={saving}>
                {saving ? "Saving..." : editingUser ? "Update User" : "Create User"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Workspace Users ({users.length})</h3>
        {loading ? (
          <div className="muted">Loading users...</div>
        ) : users.length === 0 ? (
          <div className="muted">No users found.</div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {users.map((u) => {
              const isSelf = u.id === currentUser?.id;
              const isActive = u.is_active !== false;
              return (
                <div
                  key={u.id}
                  className="subtask-card"
                  style={{
                    marginBottom: 0,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div
                      className="agent-avatar"
                      style={{ background: isSelf ? "#6366f1" : "#0ea5e9" }}
                    >
                      {u.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <strong>{u.name}</strong>
                        {isSelf && <span className="chip">You</span>}
                        <span className="chip" style={{ textTransform: "capitalize" }}>
                          {u.role || "admin"}
                        </span>
                        <span className={`badge ${isActive ? "badge-completed" : "badge-failed"}`}>
                          {isActive ? "Active" : "Deactivated"}
                        </span>
                      </div>
                      <div className="muted" style={{ fontSize: "0.82rem", marginTop: 3 }}>
                        {u.email} • Joined {new Date(u.created_at).toLocaleDateString()}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => startEdit(u)}
                    >
                      Edit
                    </button>
                    {!isSelf && (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleToggleActive(u)}
                        >
                          {isActive ? "Deactivate" : "Activate"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(u)}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
