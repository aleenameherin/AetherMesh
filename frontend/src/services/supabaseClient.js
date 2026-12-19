import { createClient } from "@supabase/supabase-js";

const SUPABASE_CONFIG_KEY = "nexus_supabase_config_v1";

let cachedClient = null;
let cachedKey = "";

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function getSupabaseEnvDefaults() {
  return {
    url: (import.meta.env.VITE_SUPABASE_URL || "").trim(),
    anonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim(),
  };
}

export function getSupabaseConfig() {
  const defaults = getSupabaseEnvDefaults();
  const saved = parseJsonSafe(localStorage.getItem(SUPABASE_CONFIG_KEY), {});
  return {
    url: (saved?.url ?? defaults.url ?? "").trim(),
    anonKey: (saved?.anonKey ?? defaults.anonKey ?? "").trim(),
  };
}

export function saveSupabaseConfig(next) {
  const cleaned = {
    url: (next?.url || "").trim(),
    anonKey: (next?.anonKey || "").trim(),
  };
  localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify(cleaned));
  cachedClient = null;
  cachedKey = "";
  return cleaned;
}

export function resetSupabaseConfigToEnv() {
  localStorage.removeItem(SUPABASE_CONFIG_KEY);
  cachedClient = null;
  cachedKey = "";
  return getSupabaseConfig();
}

export function isSupabaseConfigured() {
  const cfg = getSupabaseConfig();
  return Boolean(cfg.url && cfg.anonKey);
}

export function getSupabaseClient() {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) return null;
  const sig = `${cfg.url}|${cfg.anonKey}`;
  if (!cachedClient || cachedKey !== sig) {
    cachedClient = createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: false },
    });
    cachedKey = sig;
  }
  return cachedClient;
}

export async function testSupabaseConnection(overrideCfg) {
  const cfg = overrideCfg
    ? { url: (overrideCfg.url || "").trim(), anonKey: (overrideCfg.anonKey || "").trim() }
    : getSupabaseConfig();

  if (!cfg.url || !cfg.anonKey) {
    throw new Error("Supabase Project URL and Anon Key are required.");
  }

  const client = createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false } });
  const started = performance.now();
  const { error } = await client.from("nexus_users").select("id").limit(1);
  if (error) {
    throw new Error(
      `Supabase error: ${error.message}. Ensure supabase_schema.sql has been executed in your Supabase SQL Editor.`
    );
  }
  return {
    url: cfg.url,
    latencyMs: Math.round(performance.now() - started),
  };
}

export async function upsertUserToSupabase(userRecord) {
  const client = getSupabaseClient();
  if (!client || !userRecord) return;
  const basePayload = {
    id: userRecord.id,
    name: userRecord.name,
    email: userRecord.email,
    password_hash: userRecord.password_hash,
    created_at: userRecord.created_at,
  };
  const extendedPayload = {
    ...basePayload,
    role: userRecord.role || "admin",
    is_active: userRecord.is_active ?? true,
  };
  const { error } = await client.from("nexus_users").upsert(extendedPayload);
  if (error) {
    // Fallback if optional role/is_active columns haven't been added yet
    const { error: fallbackErr } = await client.from("nexus_users").upsert(basePayload);
    if (fallbackErr) throw new Error(fallbackErr.message);
  }
}

export async function listUsersFromSupabase() {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from("nexus_users")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) return null;
  return data || [];
}

export async function deleteUserFromSupabase(userId) {
  const client = getSupabaseClient();
  if (!client || !userId) return;
  const { error } = await client.from("nexus_users").delete().eq("id", userId);
  if (error) throw new Error(error.message);
}

export async function findUserByEmailInSupabase(email) {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from("nexus_users")
    .select("*")
    .eq("email", email.trim().toLowerCase())
    .maybeSingle();
  if (error) return null;
  return data || null;
}

export async function loadWorkspaceFromSupabase(userId) {
  const client = getSupabaseClient();
  if (!client || !userId) return null;

  const [agentsRes, tasksRes, subtasksRes, messagesRes, resultsRes, approvalsRes] =
    await Promise.all([
      client.from("nexus_agents").select("*").eq("user_id", userId),
      client.from("nexus_tasks").select("*").eq("user_id", userId),
      client.from("nexus_subtasks").select("*").eq("user_id", userId),
      client.from("nexus_messages").select("*").eq("user_id", userId),
      client.from("nexus_results").select("*").eq("user_id", userId),
      client.from("nexus_approvals").select("*").eq("user_id", userId),
    ]);

  const firstError = [
    agentsRes.error,
    tasksRes.error,
    subtasksRes.error,
    messagesRes.error,
    resultsRes.error,
    approvalsRes.error,
  ].find(Boolean);

  if (firstError) {
    throw new Error(firstError.message);
  }

  return {
    agents: agentsRes.data || [],
    tasks: tasksRes.data || [],
    subtasks: (subtasksRes.data || []).map((st) => ({
      ...st,
      order: st.sort_order ?? st.order ?? 0,
    })),
    messages: messagesRes.data || [],
    results: resultsRes.data || [],
    approvals: approvalsRes.data || [],
  };
}

async function deleteMissingIds(client, table, userId, keepIds) {
  const { data } = await client.from(table).select("id").eq("user_id", userId);
  if (!data || data.length === 0) return;
  const keep = new Set(keepIds);
  const toDelete = data.map((r) => r.id).filter((id) => !keep.has(id));
  if (toDelete.length > 0) {
    await client.from(table).delete().in("id", toDelete);
  }
}

export async function syncWorkspaceToSupabase(userId, ws) {
  const client = getSupabaseClient();
  if (!client || !userId || !ws) return;

  const agents = (ws.agents || []).map((a) => ({
    id: a.id,
    user_id: userId,
    name: a.name,
    role: a.role,
    specialty: a.specialty || "",
    instructions: a.instructions || "",
    capabilities: a.capabilities || [],
    can_delegate: Boolean(a.can_delegate ?? true),
    is_active: Boolean(a.is_active ?? true),
    avatar_color: a.avatar_color || "#6366f1",
    webhook_url: a.webhook_url || "",
    status: a.status || "idle",
    tasks_completed: Number(a.tasks_completed || 0),
    created_at: a.created_at,
    updated_at: a.updated_at,
  }));

  const tasks = (ws.tasks || []).map((t) => ({
    id: t.id,
    user_id: userId,
    title: t.title,
    objective: t.objective,
    agent_ids: t.agent_ids || [],
    priority: t.priority || "medium",
    require_approval: Boolean(t.require_approval ?? true),
    status: t.status || "created",
    progress_pct: Number(t.progress_pct || 0),
    current_phase: t.current_phase || "",
    error_message: t.error_message || "",
    execution_id: t.execution_id || null,
    created_at: t.created_at,
    updated_at: t.updated_at,
  }));

  const subtasks = (ws.subtasks || []).map((s) => ({
    id: s.id,
    task_id: s.task_id,
    user_id: userId,
    title: s.title,
    description: s.description || "",
    agent_id: s.agent_id || null,
    agent_name: s.agent_name || "",
    agent_role: s.agent_role || "",
    delegated_by_agent_id: s.delegated_by_agent_id || null,
    delegated_by_name: s.delegated_by_name || null,
    depends_on: s.depends_on || [],
    status: s.status || "pending",
    progress_pct: Number(s.progress_pct || 0),
    output: s.output || "",
    key_findings: s.key_findings || [],
    sort_order: Number(s.order ?? s.sort_order ?? 0),
    created_at: s.created_at,
    updated_at: s.updated_at,
  }));

  const messages = (ws.messages || []).map((m) => ({
    id: m.id,
    task_id: m.task_id,
    user_id: userId,
    sender_type: m.sender_type,
    sender_id: m.sender_id || null,
    sender_name: m.sender_name,
    sender_role: m.sender_role || "",
    recipient_id: m.recipient_id || null,
    recipient_name: m.recipient_name || "All Agents",
    message_type: m.message_type,
    content: m.content || "",
    subtask_id: m.subtask_id || null,
    created_at: m.created_at,
  }));

  const results = (ws.results || []).map((r) => ({
    id: r.id,
    task_id: r.task_id,
    user_id: userId,
    summary: r.summary || "",
    final_document: r.final_document || "",
    action_items: r.action_items || [],
    contributing_agents: r.contributing_agents || [],
    execution_id: r.execution_id || null,
    version: Number(r.version || 1),
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));

  const approvals = (ws.approvals || []).map((ap) => ({
    id: ap.id,
    task_id: ap.task_id,
    user_id: userId,
    decision: ap.decision,
    notes: ap.notes || "",
    reviewed_by: ap.reviewed_by,
    created_at: ap.created_at,
  }));

  if (agents.length > 0) await client.from("nexus_agents").upsert(agents);
  if (tasks.length > 0) await client.from("nexus_tasks").upsert(tasks);
  if (subtasks.length > 0) await client.from("nexus_subtasks").upsert(subtasks);
  if (messages.length > 0) await client.from("nexus_messages").upsert(messages);
  if (results.length > 0) await client.from("nexus_results").upsert(results);
  if (approvals.length > 0) await client.from("nexus_approvals").upsert(approvals);

  await Promise.all([
    deleteMissingIds(client, "nexus_approvals", userId, approvals.map((x) => x.id)),
    deleteMissingIds(client, "nexus_results", userId, results.map((x) => x.id)),
    deleteMissingIds(client, "nexus_messages", userId, messages.map((x) => x.id)),
    deleteMissingIds(client, "nexus_subtasks", userId, subtasks.map((x) => x.id)),
    deleteMissingIds(client, "nexus_tasks", userId, tasks.map((x) => x.id)),
    deleteMissingIds(client, "nexus_agents", userId, agents.map((x) => x.id)),
  ]);
}
