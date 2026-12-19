/**
 * Client-side persistent workspace store (localStorage) paired with SNS Agent Workbench.
 * Manages user auth, specialized agent definitions, tasks, subtasks, messages, results, and approvals.
 */

import {
  deleteUserFromSupabase,
  findUserByEmailInSupabase,
  isSupabaseConfigured,
  listUsersFromSupabase,
  loadWorkspaceFromSupabase,
  syncWorkspaceToSupabase,
  upsertUserToSupabase,
} from "./supabaseClient";

const USERS_KEY = "nexus_users_v1";
const SESSION_KEY = "nexus_session_user_id_v1";

function nowIso() {
  return new Date().toISOString();
}

export function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export const AGENT_PRESETS = [
  {
    key: "research",
    name: "Nova Research",
    role: "research",
    specialty: "Market intelligence, competitive benchmarking, and fact verification",
    instructions:
      "Conduct structured research on the task objective, map market context, identify risks and opportunities, and share verified briefs with peer agents.",
    capabilities: ["Market Research", "Competitive Analysis", "Risk Identification", "Source Synthesis"],
    avatar_color: "#0ea5e9",
  },
  {
    key: "data_analysis",
    name: "Atlas Analytics",
    role: "data_analysis",
    specialty: "KPI modeling, audience segmentation, and quantitative insights",
    instructions:
      "Break down quantitative assumptions, define measurable KPIs and success metrics, highlight data patterns, and supply evidence-backed targets to Marketing and Finance.",
    capabilities: ["KPI Modeling", "Cohort Sizing", "Funnel Metrics", "Scenario Analysis"],
    avatar_color: "#8b5cf6",
  },
  {
    key: "finance",
    name: "Ledger Finance",
    role: "finance",
    specialty: "Budgeting, unit economics, ROI projections, and cost controls",
    instructions:
      "Evaluate budget allocation, estimate costs and payback periods, verify financial feasibility of proposed initiatives, and flag assumptions needing human sign-off.",
    capabilities: ["Budget Planning", "ROI Forecasting", "Unit Economics", "Cost Optimization"],
    avatar_color: "#10b981",
  },
  {
    key: "marketing",
    name: "Pulse Marketing",
    role: "marketing",
    specialty: "Go-to-market strategy, positioning, channel mix, and growth campaigns",
    instructions:
      "Design go-to-market positioning, select high-leverage acquisition channels, coordinate campaign messaging with Content Creation, and align spend with Finance.",
    capabilities: ["GTM Strategy", "Positioning", "Channel Planning", "Campaign Execution"],
    avatar_color: "#f97316",
  },
  {
    key: "content_creation",
    name: "Quill Content",
    role: "content_creation",
    specialty: "Copywriting, executive narratives, launch assets, and messaging",
    instructions:
      "Transform research insights and marketing strategy into clear, compelling copy, structured deliverables, and stakeholder-ready communications.",
    capabilities: ["Copywriting", "Messaging Frameworks", "Editorial Polish", "Launch Assets"],
    avatar_color: "#ec4899",
  },
  {
    key: "customer_support",
    name: "Beacon Support",
    role: "customer_support",
    specialty: "Customer readiness, FAQ playbooks, onboarding, and escalation paths",
    instructions:
      "Anticipate customer friction points, prepare support FAQs and onboarding guides, and ensure operational readiness before rollout.",
    capabilities: ["FAQ Playbooks", "Onboarding Flows", "Escalation Design", "Voice of Customer"],
    avatar_color: "#14b8a6",
  },
];

async function sha256Hex(text) {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return `fallback_${btoa(unescape(encodeURIComponent(text)))}`;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function workspaceKey(userId) {
  return `nexus_ws_${userId}_v1`;
}

function sanitizeUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role || "admin",
    is_active: u.is_active ?? true,
    created_at: u.created_at,
  };
}

export function getSessionUser() {
  const uid = localStorage.getItem(SESSION_KEY);
  if (!uid) return null;
  const users = readJson(USERS_KEY, []);
  const found = users.find((u) => u.id === uid);
  if (!found || found.is_active === false) return null;
  return sanitizeUser(found);
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

export async function registerUser({ name, email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const users = readJson(USERS_KEY, []);
  if (users.some((u) => u.email === normalizedEmail)) {
    throw new Error("An account with this email already exists.");
  }

  const id = newId();
  const createdAt = nowIso();
  const passwordHash = await sha256Hex(`${id}:${password}`);
  const assignedRole = users.length === 0 ? "admin" : "supervisor";
  const userRecord = {
    id,
    name: name.trim(),
    email: normalizedEmail,
    password_hash: passwordHash,
    role: assignedRole,
    is_active: true,
    created_at: createdAt,
  };
  users.push(userRecord);
  writeJson(USERS_KEY, users);

  const starterAgents = AGENT_PRESETS.map((p) => ({
    id: newId(),
    user_id: id,
    name: p.name,
    role: p.role,
    specialty: p.specialty,
    instructions: p.instructions,
    capabilities: [...p.capabilities],
    can_delegate: true,
    is_active: true,
    avatar_color: p.avatar_color,
    webhook_url: "",
    status: "idle",
    tasks_completed: 0,
    created_at: createdAt,
    updated_at: createdAt,
  }));

  writeJson(workspaceKey(id), {
    agents: starterAgents,
    tasks: [],
    subtasks: [],
    messages: [],
    results: [],
    approvals: [],
  });

  if (isSupabaseConfigured()) {
    try {
      await upsertUserToSupabase(userRecord);
      await syncWorkspaceToSupabase(id, loadUserWorkspace(id));
    } catch {
      // Keep local workspace working even if Supabase schema/credentials aren't ready yet
    }
  }

  localStorage.setItem(SESSION_KEY, id);
  return sanitizeUser(userRecord);
}

export async function loginUser({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const users = readJson(USERS_KEY, []);
  let user = users.find((u) => u.email === normalizedEmail);

  if (!user && isSupabaseConfigured()) {
    const remoteUser = await findUserByEmailInSupabase(normalizedEmail);
    if (remoteUser) {
      user = remoteUser;
      users.push(remoteUser);
      writeJson(USERS_KEY, users);
    }
  }

  if (!user) {
    throw new Error("Invalid email or password.");
  }
  if (user.is_active === false) {
    throw new Error("This user account is deactivated. Contact an administrator.");
  }
  const candidateHash = await sha256Hex(`${user.id}:${password}`);
  if (candidateHash !== user.password_hash) {
    throw new Error("Invalid email or password.");
  }

  if (isSupabaseConfigured()) {
    await hydrateWorkspaceFromSupabase(user.id);
  }

  localStorage.setItem(SESSION_KEY, user.id);
  return sanitizeUser(user);
}

export async function listAllUsers() {
  const localUsers = readJson(USERS_KEY, []);
  if (isSupabaseConfigured()) {
    try {
      const remoteUsers = await listUsersFromSupabase();
      if (Array.isArray(remoteUsers) && remoteUsers.length > 0) {
        const mergedMap = new Map();
        localUsers.forEach((u) => mergedMap.set(u.id, u));
        remoteUsers.forEach((ru) => {
          const existing = mergedMap.get(ru.id) || {};
          mergedMap.set(ru.id, {
            ...existing,
            ...ru,
            role: ru.role || existing.role || "admin",
            is_active: ru.is_active ?? existing.is_active ?? true,
          });
        });
        const merged = Array.from(mergedMap.values());
        writeJson(USERS_KEY, merged);
        return merged.map(sanitizeUser);
      }
    } catch {
      // Fallback to local users if Supabase query fails
    }
  }
  return localUsers.map(sanitizeUser);
}

export async function createManagedUser({ name, email, password, role = "member" }) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!name?.trim() || !normalizedEmail || !password || password.length < 6) {
    throw new Error("Name, valid email, and password (min 6 chars) are required.");
  }
  const users = readJson(USERS_KEY, []);
  if (users.some((u) => u.email === normalizedEmail)) {
    throw new Error("A user with this email already exists.");
  }

  const id = newId();
  const createdAt = nowIso();
  const passwordHash = await sha256Hex(`${id}:${password}`);
  const userRecord = {
    id,
    name: name.trim(),
    email: normalizedEmail,
    password_hash: passwordHash,
    role,
    is_active: true,
    created_at: createdAt,
  };
  users.push(userRecord);
  writeJson(USERS_KEY, users);

  const starterAgents = AGENT_PRESETS.map((p) => ({
    id: newId(),
    user_id: id,
    name: p.name,
    role: p.role,
    specialty: p.specialty,
    instructions: p.instructions,
    capabilities: [...p.capabilities],
    can_delegate: true,
    is_active: true,
    avatar_color: p.avatar_color,
    webhook_url: "",
    status: "idle",
    tasks_completed: 0,
    created_at: createdAt,
    updated_at: createdAt,
  }));

  const ws = {
    agents: starterAgents,
    tasks: [],
    subtasks: [],
    messages: [],
    results: [],
    approvals: [],
  };
  writeJson(workspaceKey(id), ws);

  if (isSupabaseConfigured()) {
    try {
      await upsertUserToSupabase(userRecord);
      await syncWorkspaceToSupabase(id, ws);
    } catch {
      // Non-blocking fallback
    }
  }
  return sanitizeUser(userRecord);
}

export async function updateManagedUser(userId, patch) {
  const users = readJson(USERS_KEY, []);
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) throw new Error("User not found.");

  const current = users[idx];
  const updated = {
    ...current,
    name: patch.name !== undefined ? patch.name.trim() : current.name,
    role: patch.role !== undefined ? patch.role : current.role || "admin",
    is_active: patch.is_active !== undefined ? Boolean(patch.is_active) : current.is_active ?? true,
  };
  if (patch.password && patch.password.length >= 6) {
    updated.password_hash = await sha256Hex(`${userId}:${patch.password}`);
  }
  users[idx] = updated;
  writeJson(USERS_KEY, users);

  if (isSupabaseConfigured()) {
    try {
      await upsertUserToSupabase(updated);
    } catch {
      // Non-blocking fallback
    }
  }
  return sanitizeUser(updated);
}

export async function deleteManagedUser(userId, currentUserId) {
  if (userId === currentUserId) {
    throw new Error("You cannot delete your own active account.");
  }
  const users = readJson(USERS_KEY, []).filter((u) => u.id !== userId);
  writeJson(USERS_KEY, users);
  localStorage.removeItem(workspaceKey(userId));

  if (isSupabaseConfigured()) {
    try {
      await deleteUserFromSupabase(userId);
    } catch {
      // Non-blocking fallback
    }
  }
}

export async function hydrateWorkspaceFromSupabase(userId) {
  if (!isSupabaseConfigured() || !userId) return null;
  try {
    const remote = await loadWorkspaceFromSupabase(userId);
    if (!remote) return null;
    const hasRemoteData =
      remote.agents.length > 0 ||
      remote.tasks.length > 0 ||
      remote.messages.length > 0;
    if (hasRemoteData) {
      writeJson(workspaceKey(userId), remote);
      return remote;
    }
    const local = loadUserWorkspace(userId);
    if (local.agents.length > 0 || local.tasks.length > 0) {
      await syncWorkspaceToSupabase(userId, local);
    }
    return local;
  } catch {
    return null;
  }
}

export function loadUserWorkspace(userId) {
  return readJson(workspaceKey(userId), {
    agents: [],
    tasks: [],
    subtasks: [],
    messages: [],
    results: [],
    approvals: [],
  });
}

let syncTimer = null;
export function saveUserWorkspace(userId, ws) {
  writeJson(workspaceKey(userId), ws);
  if (isSupabaseConfigured() && userId) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncWorkspaceToSupabase(userId, ws).catch(() => {
        // Non-blocking background sync to Supabase
      });
    }, 250);
  }
}
