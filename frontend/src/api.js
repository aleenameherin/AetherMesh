import {
  deleteSnsProfile,
  extractAgentTextAndFindings,
  getEnvDefaults,
  getSnsConfig,
  hasAnySnsEndpoint,
  listSnsProfiles,
  normalizeSnsResponse,
  postToSnsWebhook,
  resetSnsConfigToEnv,
  saveSnsConfig,
  saveSnsProfile,
  testSnsConnection,
} from "./services/snsWorkbench";
import {
  AGENT_PRESETS,
  clearSession,
  createManagedUser,
  deleteManagedUser,
  getSessionUser,
  hydrateWorkspaceFromSupabase,
  listAllUsers,
  loadUserWorkspace,
  loginUser,
  newId,
  registerUser,
  saveUserWorkspace,
  updateManagedUser,
} from "./services/workspaceStore";
import {
  getSupabaseConfig,
  isSupabaseConfigured,
  resetSupabaseConfigToEnv,
  saveSupabaseConfig,
  syncWorkspaceToSupabase,
  testSupabaseConnection,
  upsertUserToSupabase,
} from "./services/supabaseClient";

const ROLE_PRIORITY = {
  research: 1,
  data_analysis: 2,
  finance: 3,
  marketing: 4,
  content_creation: 5,
  customer_support: 6,
};

const listeners = new Set();
const runningTasks = new Set();

export function subscribeWorkspace(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function notifyWorkspace() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  });
}

function nowIso() {
  return new Date().toISOString();
}

function requireUser() {
  const user = getSessionUser();
  if (!user) {
    throw new Error("Authentication required.");
  }
  return user;
}

export function getToken() {
  return getSessionUser() ? "sns-session" : "";
}

export function setToken(val) {
  if (!val) clearSession();
}

function appendMessage(ws, userId, msg) {
  const doc = {
    id: newId(),
    user_id: userId,
    created_at: nowIso(),
    recipient_id: null,
    recipient_name: "All Agents",
    subtask_id: null,
    ...msg,
  };
  ws.messages.push(doc);
  return doc;
}

function updateTask(ws, taskId, patch) {
  const idx = ws.tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) return null;
  ws.tasks[idx] = { ...ws.tasks[idx], ...patch, updated_at: nowIso() };
  return ws.tasks[idx];
}

function updateAgentStatus(ws, agentId, status, incrementCompleted = false) {
  const idx = ws.agents.findIndex((a) => a.id === agentId);
  if (idx === -1) return;
  const cur = ws.agents[idx];
  ws.agents[idx] = {
    ...cur,
    status,
    tasks_completed: incrementCompleted ? (cur.tasks_completed || 0) + 1 : cur.tasks_completed || 0,
    updated_at: nowIso(),
  };
}

async function executeWithSnsWorkbench(user, taskId, revisionNote = "") {
  if (runningTasks.has(taskId)) return;
  runningTasks.add(taskId);

  let ws = loadUserWorkspace(user.id);
  const task = ws.tasks.find((t) => t.id === taskId);
  if (!task) {
    runningTasks.delete(taskId);
    return;
  }

  const cfg = getSnsConfig();
  const activeAgents = ws.agents.filter((a) => a.is_active);
  const selectedIds = new Set(task.agent_ids || []);
  const participants = (
    selectedIds.size > 0 ? activeAgents.filter((a) => selectedIds.has(a.id)) : activeAgents
  ).sort(
    (a, b) =>
      (ROLE_PRIORITY[a.role] ?? 99) - (ROLE_PRIORITY[b.role] ?? 99) ||
      a.name.localeCompare(b.name)
  );

  try {
    if (participants.length === 0) {
      throw new Error("Select or activate at least one AI agent before running this task.");
    }

    if (!hasAnySnsEndpoint(participants)) {
      throw new Error(
        "No SNS Workbench Webhook URL configured. Open 'SNS Workbench' in the left sidebar and enter your agents.snsihub.ai Webhook URL."
      );
    }

    // Remove previous subtasks for this task on re-run
    ws.subtasks = ws.subtasks.filter((s) => s.task_id !== taskId);

    const humanInstructions = ws.messages
      .filter((m) => m.task_id === taskId && m.sender_type === "human")
      .map((m) => m.content);
    if (revisionNote) humanInstructions.push(revisionNote);

    updateTask(ws, taskId, {
      status: "running",
      progress_pct: 12,
      current_phase: "Connecting to SNS Agent Workbench backend",
      error_message: "",
    });
    appendMessage(ws, user.id, {
      task_id: taskId,
      sender_type: "orchestrator",
      sender_id: "sns-workbench",
      sender_name: "SNS Workbench Orchestrator",
      sender_role: "orchestrator",
      message_type: "status",
      content: `Dispatching '${task.title}' to SNS Agent Workbench with ${participants.length} specialized agents.`,
    });
    saveUserWorkspace(user.id, ws);
    notifyWorkspace();

    const anyPerAgentWebhook = participants.some((a) => Boolean(a.webhook_url?.trim()));
    const usePerAgent =
      cfg.executionMode === "per_agent" ||
      (cfg.executionMode === "auto" && anyPerAgentWebhook);

    if (!usePerAgent && cfg.orchestratorWebhookUrl.trim()) {
      await runViaOrchestratorWebhook(user, task, participants, humanInstructions, cfg);
    } else {
      await runViaPerAgentWebhooks(user, task, participants, humanInstructions, cfg);
    }
  } catch (err) {
    ws = loadUserWorkspace(user.id);
    participants.forEach((a) => updateAgentStatus(ws, a.id, "idle"));
    appendMessage(ws, user.id, {
      task_id: taskId,
      sender_type: "orchestrator",
      sender_id: "sns-workbench",
      sender_name: "SNS Workbench Orchestrator",
      sender_role: "orchestrator",
      message_type: "status",
      content: `SNS Workbench execution failed: ${err.message}`,
    });
    updateTask(ws, taskId, {
      status: "failed",
      current_phase: "SNS Workbench execution failed",
      error_message: err.message,
    });
    saveUserWorkspace(user.id, ws);
    notifyWorkspace();
  } finally {
    runningTasks.delete(taskId);
  }
}

async function runViaOrchestratorWebhook(user, task, participants, humanInstructions, cfg) {
  let ws = loadUserWorkspace(user.id);
  updateTask(ws, task.id, {
    progress_pct: 35,
    current_phase: "Executing multi-agent workflow on SNS Workbench",
  });
  saveUserWorkspace(user.id, ws);
  notifyWorkspace();

  const payload = {
    event: "multi_agent_task",
    action: "run_task",
    timestamp: nowIso(),
    source: "nexus-agents-frontend",
    task: {
      id: task.id,
      title: task.title,
      objective: task.objective,
      priority: task.priority,
      require_approval: task.require_approval,
    },
    agents: participants.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      specialty: a.specialty,
      instructions: a.instructions,
      capabilities: a.capabilities,
      can_delegate: a.can_delegate,
    })),
    human_instructions: humanInstructions,
  };

  participants.forEach((a) => updateAgentStatus(ws, a.id, "working"));
  saveUserWorkspace(user.id, ws);
  notifyWorkspace();

  const rawResp = await postToSnsWebhook(cfg.orchestratorWebhookUrl, payload, cfg);
  const resp = normalizeSnsResponse(rawResp);

  ws = loadUserWorkspace(user.id);
  participants.forEach((a) => updateAgentStatus(ws, a.id, "idle", true));

  const executionId = resp?.executionId || resp?.execution_id || resp?.run_id || null;
  const extracted = extractAgentTextAndFindings(resp, task.title);

  // Map returned subtasks if SNS Workbench provided an array, otherwise create per-agent subtask records
  const returnedSubtasks = Array.isArray(resp?.subtasks)
    ? resp.subtasks
    : Array.isArray(resp?.items)
      ? resp.items
      : null;
  if (returnedSubtasks && returnedSubtasks.length > 0) {
    returnedSubtasks.forEach((st, idx) => {
      const matchedAgent =
        participants.find(
          (a) => a.id === st.agent_id || a.role === st.agent_role || a.name === st.agent_name
        ) || participants[idx % participants.length];
      ws.subtasks.push({
        id: newId(),
        task_id: task.id,
        user_id: user.id,
        title: st.title || `${matchedAgent.name} Workstream`,
        description: st.description || task.objective,
        agent_id: matchedAgent.id,
        agent_name: st.agent_name || matchedAgent.name,
        agent_role: st.agent_role || matchedAgent.role,
        delegated_by_agent_id: st.delegated_by_agent_id || null,
        delegated_by_name: st.delegated_by_name || null,
        depends_on: [],
        status: st.status || "completed",
        progress_pct: 100,
        output: st.output || st.summary || "",
        key_findings: Array.isArray(st.key_findings || st.findings)
          ? (st.key_findings || st.findings).map(String)
          : [],
        order: idx + 1,
        created_at: nowIso(),
        updated_at: nowIso(),
      });
    });
  } else {
    participants.forEach((a, idx) => {
      ws.subtasks.push({
        id: newId(),
        task_id: task.id,
        user_id: user.id,
        title: `${a.role.replace("_", " ")} contribution`,
        description: task.objective,
        agent_id: a.id,
        agent_name: a.name,
        agent_role: a.role,
        delegated_by_agent_id: null,
        delegated_by_name: null,
        depends_on: [],
        status: "completed",
        progress_pct: 100,
        output: idx === 0 ? extracted.summary : `Completed via SNS Workbench${executionId ? ` (${executionId})` : ""}.`,
        key_findings: idx === 0 ? extracted.findings : [],
        order: idx + 1,
        created_at: nowIso(),
        updated_at: nowIso(),
      });
    });
  }

  // Map returned inter-agent messages if provided
  if (Array.isArray(resp?.messages) && resp.messages.length > 0) {
    resp.messages.forEach((m) => {
      appendMessage(ws, user.id, {
        task_id: task.id,
        sender_type: m.sender_type || "agent",
        sender_id: m.sender_id || "sns-workbench",
        sender_name: m.sender_name || "SNS Agent",
        sender_role: m.sender_role || "agent",
        recipient_id: m.recipient_id || null,
        recipient_name: m.recipient_name || "All Agents",
        message_type: m.message_type || "handoff",
        content: String(m.content || m.message || ""),
      });
    });
  } else {
    appendMessage(ws, user.id, {
      task_id: task.id,
      sender_type: "orchestrator",
      sender_id: "sns-workbench",
      sender_name: "SNS Workbench",
      sender_role: "orchestrator",
      message_type: "handoff",
      content: `${extracted.summary}${executionId ? ` [Execution ID: ${executionId}]` : ""}`,
    });
  }

  const prevResultIdx = ws.results.findIndex((r) => r.task_id === task.id);
  const nextVersion = prevResultIdx >= 0 ? (ws.results[prevResultIdx].version || 1) + 1 : 1;
  const resultObj = resp?.result && typeof resp.result === "object" ? resp.result : {};
  const finalDocument =
    resultObj.final_document ||
    resp?.final_document ||
    resp?.finalDocument ||
    extracted.summary;
  const summaryText =
    resultObj.summary ||
    (resp?.analysis && resp.analysis.summary) ||
    (extracted.isIncomplete
      ? "SNS Workbench returned a pending workflow step instead of final AI output. Ensure Switch → AI Agent → Code 3 → Respond to Webhook is wired and published with Update Live."
      : `SNS Workbench completed '${task.title}'${executionId ? ` (Execution ${executionId})` : ""}.`);
  const actionItems = Array.isArray(resultObj.action_items || resp?.action_items)
    ? (resultObj.action_items || resp.action_items).map(String)
    : extracted.findings;

  const resultDoc = {
    id: prevResultIdx >= 0 ? ws.results[prevResultIdx].id : newId(),
    task_id: task.id,
    user_id: user.id,
    summary: String(summaryText),
    final_document: typeof finalDocument === "string" ? finalDocument : JSON.stringify(finalDocument, null, 2),
    action_items: actionItems,
    contributing_agents: participants.map((a) => ({
      agent_id: a.id,
      name: a.name,
      role: a.role,
      avatar_color: a.avatar_color,
    })),
    execution_id: executionId,
    version: nextVersion,
    created_at: prevResultIdx >= 0 ? ws.results[prevResultIdx].created_at : nowIso(),
    updated_at: nowIso(),
  };

  if (prevResultIdx >= 0) ws.results[prevResultIdx] = resultDoc;
  else ws.results.push(resultDoc);

  const finalStatus = task.require_approval ? "awaiting_approval" : "completed";
  updateTask(ws, task.id, {
    status: finalStatus,
    progress_pct: 100,
    current_phase: task.require_approval
      ? "Awaiting human review & approval"
      : "Completed via SNS Workbench",
    execution_id: executionId,
  });

  saveUserWorkspace(user.id, ws);
  notifyWorkspace();
}

async function runViaPerAgentWebhooks(user, task, participants, humanInstructions, cfg) {
  let ws = loadUserWorkspace(user.id);
  const peerOutputs = [];
  const delegatedPairs = new Set();
  const total = participants.length;

  for (let i = 0; i < total; i += 1) {
    const agent = participants[i];
    const targetUrl = (agent.webhook_url || "").trim() || cfg.orchestratorWebhookUrl.trim();
    if (!targetUrl) {
      throw new Error(
        `Agent '${agent.name}' has no SNS Workbench Webhook URL and no global Orchestrator Webhook URL is set.`
      );
    }

    ws = loadUserWorkspace(user.id);
    const subtaskId = newId();
    const subtaskDoc = {
      id: subtaskId,
      task_id: task.id,
      user_id: user.id,
      title: `${agent.role.replace("_", " ")}: ${task.title}`,
      description: `Apply ${agent.specialty || agent.role} expertise to: ${task.objective}`,
      agent_id: agent.id,
      agent_name: agent.name,
      agent_role: agent.role,
      delegated_by_agent_id: null,
      delegated_by_name: null,
      depends_on: [],
      status: "in_progress",
      progress_pct: 40,
      output: "",
      key_findings: [],
      order: ws.subtasks.filter((s) => s.task_id === task.id).length + 1,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    ws.subtasks.push(subtaskDoc);
    updateAgentStatus(ws, agent.id, "working");
    updateTask(ws, task.id, {
      progress_pct: Math.min(85, 15 + Math.round((i / total) * 65)),
      current_phase: `Running ${agent.name} on SNS Workbench (${i + 1}/${total})`,
    });
    saveUserWorkspace(user.id, ws);
    notifyWorkspace();

    const resp = await postToSnsWebhook(
      targetUrl,
      {
        event: "agent_subtask",
        action: "run_agent_subtask",
        timestamp: nowIso(),
        source: "nexus-agents-frontend",
        task: { id: task.id, title: task.title, objective: task.objective, priority: task.priority },
        agent: {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          specialty: agent.specialty,
          instructions: agent.instructions,
          capabilities: agent.capabilities,
        },
        subtask: { id: subtaskId, title: subtaskDoc.title, description: subtaskDoc.description },
        peer_context: peerOutputs,
        human_instructions: humanInstructions,
      },
      cfg
    );

    const parsed = extractAgentTextAndFindings(resp, subtaskDoc.title);
    ws = loadUserWorkspace(user.id);
    const stIdx = ws.subtasks.findIndex((s) => s.id === subtaskId);
    if (stIdx >= 0) {
      ws.subtasks[stIdx] = {
        ...ws.subtasks[stIdx],
        status: "completed",
        progress_pct: 100,
        output: parsed.summary,
        key_findings: parsed.findings,
        updated_at: nowIso(),
      };
    }

    peerOutputs.push({
      agent_id: agent.id,
      agent_name: agent.name,
      agent_role: agent.role,
      summary: parsed.summary,
    });

    appendMessage(ws, user.id, {
      task_id: task.id,
      sender_type: "agent",
      sender_id: agent.id,
      sender_name: agent.name,
      sender_role: agent.role,
      message_type: "handoff",
      content: `${parsed.summary} — ${parsed.handoff}`,
      subtask_id: subtaskId,
    });
    updateAgentStatus(ws, agent.id, "idle", true);
    saveUserWorkspace(user.id, ws);
    notifyWorkspace();

    // Handle optional peer delegation requested by SNS Workbench response
    if (agent.can_delegate && parsed.delegateToRole) {
      const peer = participants.find((p) => p.role === parsed.delegateToRole && p.id !== agent.id);
      const pairKey = peer ? `${agent.id}->${peer.id}` : "";
      const peerUrl = peer ? (peer.webhook_url || "").trim() || cfg.orchestratorWebhookUrl.trim() : "";
      if (peer && peerUrl && !delegatedPairs.has(pairKey)) {
        delegatedPairs.add(pairKey);
        const delegId = newId();
        const delegTitle = parsed.delegatedTitle || `Follow-up requested by ${agent.name}`;
        ws = loadUserWorkspace(user.id);
        ws.subtasks.push({
          id: delegId,
          task_id: task.id,
          user_id: user.id,
          title: `Delegated: ${delegTitle}`,
          description: `Delegated by ${agent.name} to ${peer.name}`,
          agent_id: peer.id,
          agent_name: peer.name,
          agent_role: peer.role,
          delegated_by_agent_id: agent.id,
          delegated_by_name: agent.name,
          depends_on: [subtaskId],
          status: "in_progress",
          progress_pct: 50,
          output: "",
          key_findings: [],
          order: ws.subtasks.filter((s) => s.task_id === task.id).length + 1,
          created_at: nowIso(),
          updated_at: nowIso(),
        });
        appendMessage(ws, user.id, {
          task_id: task.id,
          sender_type: "agent",
          sender_id: agent.id,
          sender_name: agent.name,
          sender_role: agent.role,
          recipient_id: peer.id,
          recipient_name: peer.name,
          message_type: "delegation",
          content: `@${peer.name}, delegating subtask: ${delegTitle}`,
          subtask_id: delegId,
        });
        updateAgentStatus(ws, peer.id, "working");
        saveUserWorkspace(user.id, ws);
        notifyWorkspace();

        const delegResp = await postToSnsWebhook(
          peerUrl,
          {
            event: "delegated_subtask",
            action: "run_agent_subtask",
            timestamp: nowIso(),
            task: { id: task.id, title: task.title, objective: task.objective },
            agent: { id: peer.id, name: peer.name, role: peer.role, instructions: peer.instructions },
            delegated_by: { id: agent.id, name: agent.name, role: agent.role },
            subtask: { id: delegId, title: delegTitle },
            peer_context: peerOutputs,
            human_instructions: humanInstructions,
          },
          cfg
        );
        const delegParsed = extractAgentTextAndFindings(delegResp, delegTitle);
        ws = loadUserWorkspace(user.id);
        const dIdx = ws.subtasks.findIndex((s) => s.id === delegId);
        if (dIdx >= 0) {
          ws.subtasks[dIdx] = {
            ...ws.subtasks[dIdx],
            status: "completed",
            progress_pct: 100,
            output: delegParsed.summary,
            key_findings: delegParsed.findings,
            updated_at: nowIso(),
          };
        }
        peerOutputs.push({
          agent_id: peer.id,
          agent_name: peer.name,
          agent_role: peer.role,
          summary: delegParsed.summary,
        });
        appendMessage(ws, user.id, {
          task_id: task.id,
          sender_type: "agent",
          sender_id: peer.id,
          sender_name: peer.name,
          sender_role: peer.role,
          recipient_id: agent.id,
          recipient_name: agent.name,
          message_type: "insight",
          content: `Completed delegated work for ${agent.name}: ${delegParsed.summary}`,
          subtask_id: delegId,
        });
        updateAgentStatus(ws, peer.id, "idle", true);
        saveUserWorkspace(user.id, ws);
        notifyWorkspace();
      }
    }
  }

  // Consolidation
  ws = loadUserWorkspace(user.id);
  const completedSubtasks = ws.subtasks.filter((s) => s.task_id === task.id);
  const sections = [
    `# Executive Deliverable: ${task.title}`,
    `**Objective:** ${task.objective}`,
    ...completedSubtasks.map(
      (st) =>
        `## ${st.agent_name} (${st.agent_role.replace("_", " ")}) — ${st.title}\n${st.output}` +
        (st.key_findings.length ? `\n${st.key_findings.map((f) => `- ${f}`).join("\n")}` : "")
    ),
  ];

  const prevIdx = ws.results.findIndex((r) => r.task_id === task.id);
  const resultDoc = {
    id: prevIdx >= 0 ? ws.results[prevIdx].id : newId(),
    task_id: task.id,
    user_id: user.id,
    summary: `Collaboratively executed ${completedSubtasks.length} SNS Workbench agent workstreams for '${task.title}'.`,
    final_document: sections.join("\n\n"),
    action_items: completedSubtasks.flatMap((s) => s.key_findings).slice(0, 6),
    contributing_agents: participants.map((a) => ({
      agent_id: a.id,
      name: a.name,
      role: a.role,
      avatar_color: a.avatar_color,
    })),
    version: prevIdx >= 0 ? (ws.results[prevIdx].version || 1) + 1 : 1,
    created_at: prevIdx >= 0 ? ws.results[prevIdx].created_at : nowIso(),
    updated_at: nowIso(),
  };

  if (prevIdx >= 0) ws.results[prevIdx] = resultDoc;
  else ws.results.push(resultDoc);

  updateTask(ws, task.id, {
    status: task.require_approval ? "awaiting_approval" : "completed",
    progress_pct: 100,
    current_phase: task.require_approval
      ? "Awaiting human review & approval"
      : "Completed via SNS Workbench",
  });
  saveUserWorkspace(user.id, ws);
  notifyWorkspace();
}

export const api = {
  // Auth
  async register(payload) {
    const user = await registerUser(payload);
    return { access_token: "sns-session", user };
  },
  async login(payload) {
    const user = await loginUser(payload);
    return { access_token: "sns-session", user };
  },
  async me() {
    return requireUser();
  },

  // User Management
  async listUsers() {
    requireUser();
    return listAllUsers();
  },
  async createUser(payload) {
    requireUser();
    return createManagedUser(payload);
  },
  async updateUser(id, payload) {
    requireUser();
    return updateManagedUser(id, payload);
  },
  async deleteUser(id) {
    const current = requireUser();
    return deleteManagedUser(id, current.id);
  },

  // SNS Workbench Settings
  getEnvDefaults,
  getSnsConfig,
  saveSnsConfig,
  resetSnsConfigToEnv,
  listSnsProfiles,
  saveSnsProfile,
  deleteSnsProfile,
  testSnsConnection,

  // Supabase Settings & Sync
  getSupabaseConfig,
  saveSupabaseConfig,
  resetSupabaseConfigToEnv,
  isSupabaseConfigured,
  testSupabaseConnection,
  async syncNowToSupabase() {
    const user = requireUser();
    const users = JSON.parse(localStorage.getItem("nexus_users_v1") || "[]");
    const fullUser = users.find((u) => u.id === user.id) || {
      ...user,
      password_hash: "",
    };
    await upsertUserToSupabase(fullUser);
    const ws = loadUserWorkspace(user.id);
    await syncWorkspaceToSupabase(user.id, ws);
    return {
      agents: ws.agents.length,
      tasks: ws.tasks.length,
      messages: ws.messages.length,
    };
  },
  async hydrateFromSupabase() {
    const user = requireUser();
    return hydrateWorkspaceFromSupabase(user.id);
  },

  // Dashboard
  async dashboardSummary() {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    const cfg = getSnsConfig();
    const configured = hasAnySnsEndpoint(ws.agents);
    return {
      total_agents: ws.agents.length,
      active_agents: ws.agents.filter((a) => a.is_active).length,
      total_tasks: ws.tasks.length,
      running_tasks: ws.tasks.filter((t) => t.status === "running").length,
      pending_approval_tasks: ws.tasks.filter((t) => t.status === "awaiting_approval").length,
      completed_tasks: ws.tasks.filter((t) => t.status === "completed").length,
      failed_tasks: ws.tasks.filter((t) => t.status === "failed").length,
      total_messages: ws.messages.length,
      storage_mode: isSupabaseConfigured() ? "supabase + local-cache" : "browser-workspace",
      supabase_connected: isSupabaseConfigured(),
      ai_mode: configured ? `sns-workbench (${cfg.executionMode})` : "sns-workbench (not connected)",
      sns_connected: configured,
    };
  },

  // Agents
  async listAgentPresets() {
    return AGENT_PRESETS;
  },
  async listAgents() {
    const user = requireUser();
    return loadUserWorkspace(user.id).agents;
  },
  async createAgent(payload) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    const now = nowIso();
    const doc = {
      id: newId(),
      user_id: user.id,
      name: payload.name.trim(),
      role: payload.role.trim().toLowerCase().replace(/\s+/g, "_"),
      specialty: (payload.specialty || "").trim(),
      instructions: payload.instructions.trim(),
      capabilities: payload.capabilities || [],
      can_delegate: payload.can_delegate ?? true,
      is_active: payload.is_active ?? true,
      avatar_color: payload.avatar_color || "#6366f1",
      webhook_url: (payload.webhook_url || "").trim(),
      status: "idle",
      tasks_completed: 0,
      created_at: now,
      updated_at: now,
    };
    ws.agents.push(doc);
    saveUserWorkspace(user.id, ws);
    return doc;
  },
  async updateAgent(id, payload) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    const idx = ws.agents.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error("Agent not found.");
    ws.agents[idx] = { ...ws.agents[idx], ...payload, updated_at: nowIso() };
    saveUserWorkspace(user.id, ws);
    return ws.agents[idx];
  },
  async deleteAgent(id) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    ws.agents = ws.agents.filter((a) => a.id !== id);
    saveUserWorkspace(user.id, ws);
  },

  // Tasks & Collaboration
  async listTasks() {
    const user = requireUser();
    return [...loadUserWorkspace(user.id).tasks].sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  },
  async createTask(payload) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    const now = nowIso();
    const taskDoc = {
      id: newId(),
      user_id: user.id,
      title: payload.title.trim(),
      objective: payload.objective.trim(),
      agent_ids: payload.agent_ids || [],
      priority: payload.priority || "medium",
      require_approval: payload.require_approval ?? true,
      status: "created",
      progress_pct: 0,
      current_phase: "Ready to run on SNS Workbench",
      error_message: "",
      created_at: now,
      updated_at: now,
    };
    ws.tasks.push(taskDoc);
    saveUserWorkspace(user.id, ws);

    if (payload.auto_run) {
      executeWithSnsWorkbench(user, taskDoc.id);
    }
    return taskDoc;
  },
  async getTaskDetail(id) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    const task = ws.tasks.find((t) => t.id === id);
    if (!task) throw new Error("Task not found.");
    return {
      task,
      agents: ws.agents,
      subtasks: ws.subtasks
        .filter((s) => s.task_id === id)
        .sort((a, b) => (a.order || 0) - (b.order || 0)),
      messages: ws.messages
        .filter((m) => m.task_id === id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
      result: ws.results.find((r) => r.task_id === id) || null,
      approvals: ws.approvals
        .filter((ap) => ap.task_id === id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    };
  },
  async deleteTask(id) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    ws.tasks = ws.tasks.filter((t) => t.id !== id);
    ws.subtasks = ws.subtasks.filter((s) => s.task_id !== id);
    ws.messages = ws.messages.filter((m) => m.task_id !== id);
    ws.results = ws.results.filter((r) => r.task_id !== id);
    ws.approvals = ws.approvals.filter((a) => a.task_id !== id);
    saveUserWorkspace(user.id, ws);
  },
  async clearTaskMessages(id) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    ws.messages = ws.messages.filter((m) => m.task_id !== id);
    saveUserWorkspace(user.id, ws);
  },
  async runTask(id) {
    const user = requireUser();
    executeWithSnsWorkbench(user, id);
    const ws = loadUserWorkspace(user.id);
    return ws.tasks.find((t) => t.id === id);
  },
  async instructTask(id, payload) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    const task = ws.tasks.find((t) => t.id === id);
    if (!task) throw new Error("Task not found.");
    const targetAgent = payload.target_agent_id
      ? ws.agents.find((a) => a.id === payload.target_agent_id)
      : null;

    const msg = appendMessage(ws, user.id, {
      task_id: id,
      sender_type: "human",
      sender_id: user.id,
      sender_name: user.name,
      sender_role: "human_supervisor",
      recipient_id: targetAgent ? targetAgent.id : null,
      recipient_name: targetAgent ? targetAgent.name : "All Agents",
      message_type: "instruction",
      content: payload.instruction.trim(),
    });
    saveUserWorkspace(user.id, ws);

    const cfg = getSnsConfig();
    const instructionUrl = (cfg.instructionWebhookUrl || cfg.orchestratorWebhookUrl || "").trim();
    if (cfg.notifyOnInstruction && instructionUrl && !payload.trigger_revision) {
      postToSnsWebhook(
        instructionUrl,
        {
          event: "human_instruction",
          action: "human_instruction",
          timestamp: msg.created_at,
          task: { id: task.id, title: task.title },
          target_agent: targetAgent ? { id: targetAgent.id, name: targetAgent.name, role: targetAgent.role } : null,
          instruction: payload.instruction.trim(),
          sent_by: user.name,
        },
        cfg
      ).catch(() => {
        // Non-blocking notification to SNS Workbench
      });
    }

    if (payload.trigger_revision) {
      executeWithSnsWorkbench(user, id, payload.instruction.trim());
    }
    return msg;
  },
  async approveTask(id, payload) {
    const user = requireUser();
    const ws = loadUserWorkspace(user.id);
    const task = ws.tasks.find((t) => t.id === id);
    if (!task) throw new Error("Task not found.");

    const now = nowIso();
    ws.approvals.push({
      id: newId(),
      task_id: id,
      user_id: user.id,
      decision: payload.decision,
      notes: (payload.notes || "").trim(),
      reviewed_by: user.name,
      created_at: now,
    });

    appendMessage(ws, user.id, {
      task_id: id,
      sender_type: "human",
      sender_id: user.id,
      sender_name: user.name,
      sender_role: "human_supervisor",
      message_type: "instruction",
      content: `Human review decision: ${payload.decision.toUpperCase()}.${
        payload.notes?.trim() ? ` Notes: ${payload.notes.trim()}` : ""
      }`,
    });

    if (payload.decision === "approved") {
      updateTask(ws, id, { status: "completed", current_phase: "Approved & Completed" });
    } else if (payload.decision === "rejected") {
      updateTask(ws, id, { status: "rejected", current_phase: "Rejected by Human Reviewer" });
    } else {
      updateTask(ws, id, {
        status: "running",
        current_phase: "Revision requested — re-running on SNS Workbench",
      });
    }
    saveUserWorkspace(user.id, ws);

    // Notify SNS Workbench webhook of human decision if configured
    const cfg = getSnsConfig();
    const approvalUrl = (cfg.approvalWebhookUrl || cfg.orchestratorWebhookUrl || "").trim();
    if (cfg.notifyOnApproval && approvalUrl) {
      postToSnsWebhook(
        approvalUrl,
        {
          event: "human_approval",
          action: "approval_decision",
          timestamp: now,
          task: { id: task.id, title: task.title },
          decision: payload.decision,
          notes: (payload.notes || "").trim(),
          reviewed_by: user.name,
        },
        cfg
      ).catch(() => {
        // Non-blocking notification to SNS Workbench
      });
    }

    if (payload.decision === "revision_requested") {
      executeWithSnsWorkbench(user, id, (payload.notes || "").trim());
    }

    return loadUserWorkspace(user.id).tasks.find((t) => t.id === id);
  },
};
