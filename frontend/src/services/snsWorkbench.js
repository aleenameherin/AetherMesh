/**
 * Configurable SNS Agent Workbench (agents.snsihub.ai) Backend Client
 *
 * Supports build-time defaults (.env VITE_SNS_*) and runtime UI overrides,
 * named connection profiles, custom headers/auth, configurable timeouts,
 * and optional per-action or per-agent webhook overrides.
 */

const CONFIG_KEY = "nexus_sns_workbench_config_v2";
const PROFILES_KEY = "nexus_sns_workbench_profiles_v1";

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function getEnvDefaults() {
  const timeoutParsed = Number(import.meta.env.VITE_SNS_TIMEOUT_SECONDS);
  return {
    orchestratorWebhookUrl: import.meta.env.VITE_SNS_WEBHOOK_URL || "",
    instructionWebhookUrl: import.meta.env.VITE_SNS_INSTRUCTION_WEBHOOK_URL || "",
    approvalWebhookUrl: import.meta.env.VITE_SNS_APPROVAL_WEBHOOK_URL || "",
    healthWebhookUrl: import.meta.env.VITE_SNS_HEALTH_WEBHOOK_URL || "",
    authType: import.meta.env.VITE_SNS_AUTH_TYPE || "bearer", // none | bearer | header
    apiKey: import.meta.env.VITE_SNS_API_KEY || "",
    authHeader: import.meta.env.VITE_SNS_AUTH_HEADER || "Authorization",
    httpMethod: (import.meta.env.VITE_SNS_HTTP_METHOD || "POST").toUpperCase(),
    timeoutSeconds:
      Number.isFinite(timeoutParsed) && timeoutParsed >= 5 ? timeoutParsed : 90,
    executionMode: import.meta.env.VITE_SNS_EXECUTION_MODE || "auto", // auto | orchestrator | per_agent
    sourceId: import.meta.env.VITE_SNS_SOURCE_ID || "aethermesh-frontend",
    notifyOnInstruction: true,
    notifyOnApproval: true,
    customHeaders: parseJsonSafe(import.meta.env.VITE_SNS_CUSTOM_HEADERS, {}),
  };
}

export function getSnsConfig() {
  const envDefaults = getEnvDefaults();
  const saved = parseJsonSafe(localStorage.getItem(CONFIG_KEY), {});
  return {
    ...envDefaults,
    ...saved,
    customHeaders: {
      ...(envDefaults.customHeaders || {}),
      ...((saved && saved.customHeaders) || {}),
    },
  };
}

export function saveSnsConfig(next) {
  const current = getSnsConfig();
  const merged = {
    ...current,
    ...next,
    timeoutSeconds: Math.max(
      5,
      Math.min(300, Number(next.timeoutSeconds ?? current.timeoutSeconds) || 90)
    ),
    httpMethod: String(next.httpMethod ?? current.httpMethod ?? "POST").toUpperCase(),
    customHeaders:
      next.customHeaders !== undefined ? next.customHeaders : current.customHeaders || {},
  };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(merged));
  return merged;
}

export function resetSnsConfigToEnv() {
  localStorage.removeItem(CONFIG_KEY);
  return getSnsConfig();
}

export function listSnsProfiles() {
  return parseJsonSafe(localStorage.getItem(PROFILES_KEY), []);
}

export function saveSnsProfile(name, config) {
  const trimmed = (name || "").trim();
  if (!trimmed) throw new Error("Profile name is required.");
  const profiles = listSnsProfiles();
  const idx = profiles.findIndex((p) => p.name.toLowerCase() === trimmed.toLowerCase());
  const entry = {
    id: idx >= 0 ? profiles[idx].id : `${Date.now().toString(36)}`,
    name: trimmed,
    config: { ...config },
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) profiles[idx] = entry;
  else profiles.push(entry);
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  return profiles;
}

export function deleteSnsProfile(profileId) {
  const profiles = listSnsProfiles().filter((p) => p.id !== profileId);
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  return profiles;
}

export function hasAnySnsEndpoint(agents = []) {
  const cfg = getSnsConfig();
  if (cfg.orchestratorWebhookUrl?.trim()) return true;
  return agents.some((a) => a.is_active && a.webhook_url?.trim());
}

function buildHeaders(cfg) {
  const headers = {
    "Content-Type": "application/json",
  };

  if (cfg.customHeaders && typeof cfg.customHeaders === "object") {
    Object.entries(cfg.customHeaders).forEach(([k, v]) => {
      if (k && v !== undefined && v !== null && String(v).trim() !== "") {
        headers[String(k).trim()] = String(v);
      }
    });
  }

  const key = (cfg.apiKey || "").trim();
  const authType = (cfg.authType || "bearer").toLowerCase();
  const headerName = (cfg.authHeader || "Authorization").trim();

  if (key && authType !== "none" && headerName) {
    if (authType === "bearer") {
      headers[headerName] = key.toLowerCase().startsWith("bearer ") ? key : `Bearer ${key}`;
    } else {
      headers[headerName] = key;
    }
  }
  return headers;
}

export async function postToSnsWebhook(url, payload, cfg = getSnsConfig()) {
  const target = (url || "").trim();
  if (!target) {
    throw new Error(
      "SNS Workbench Webhook URL is not configured. Open 'SNS Workbench' in the sidebar to set your backend connection."
    );
  }

  const timeoutMs = Math.max(5000, (Number(cfg.timeoutSeconds) || 90) * 1000);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(target, {
      method: cfg.httpMethod || "POST",
      headers: buildHeaders(cfg),
      body: JSON.stringify({
        source: cfg.sourceId || "aethermesh-frontend",
        ...payload,
      }),
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = { rawText };
      }
    }

    if (!response.ok) {
      const detail =
        (parsed && (parsed.error || parsed.detail || parsed.message)) ||
        rawText ||
        `HTTP ${response.status}`;
      throw new Error(`SNS Workbench error (${response.status}): ${detail}`);
    }

    return parsed ?? { status: "success" };
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(
        `SNS Workbench webhook request timed out after ${cfg.timeoutSeconds || 90} seconds.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function normalizeSnsResponse(resp) {
  if (!resp) return resp;
  if (Array.isArray(resp)) {
    const unwrapped = resp.map((item) => (item && typeof item === "object" && item.json ? item.json : item));
    if (unwrapped.length === 1) return unwrapped[0];
    return { items: unwrapped };
  }
  if (typeof resp === "object" && resp.json && typeof resp.json === "object" && !resp.subtasks && !resp.result) {
    return resp.json;
  }
  return resp;
}

export function isPendingWorkflowStep(resp) {
  return Boolean(
    resp &&
      typeof resp === "object" &&
      !Array.isArray(resp) &&
      resp.status === "pending" &&
      (resp.result === null || resp.result === undefined) &&
      !resp.output &&
      !resp.summary &&
      !resp.text &&
      !resp.response &&
      !resp.final_document &&
      !Array.isArray(resp.subtasks)
  );
}

export function extractAgentTextAndFindings(rawResp, fallbackTitle = "") {
  const resp = normalizeSnsResponse(rawResp);
  if (!resp) {
    return {
      summary: `Completed ${fallbackTitle}`,
      findings: [],
      handoff: "Shared update with peer agents.",
      delegateToRole: null,
      delegatedTitle: null,
      executionId: null,
      isIncomplete: false,
    };
  }

  if (typeof resp === "string") {
    return {
      summary: resp,
      findings: [],
      handoff: "Shared output with peer agents.",
      delegateToRole: null,
      delegatedTitle: null,
      executionId: null,
      isIncomplete: false,
    };
  }

  const executionId = resp.executionId || resp.execution_id || resp.run_id || null;
  const analysis = resp.analysis && typeof resp.analysis === "object" ? resp.analysis : null;
  const incomplete = isPendingWorkflowStep(resp);

  const summary =
    resp.summary ||
    (analysis && analysis.summary) ||
    resp.output ||
    resp.text ||
    resp.answer ||
    resp.result ||
    resp.response ||
    resp.message ||
    resp.rawText ||
    JSON.stringify(resp);

  const findings = Array.isArray(resp.findings || resp.key_findings || (analysis && analysis.findings))
    ? (resp.findings || resp.key_findings || analysis.findings).map(String)
    : [];

  return {
    summary: typeof summary === "string" ? summary : JSON.stringify(summary, null, 2),
    findings,
    handoff: resp.handoff || (incomplete ? "Pending workflow step returned by SNS Workbench." : "Shared completed output with collaborating agents."),
    delegateToRole: resp.delegate_to_role || resp.delegateToRole || null,
    delegatedTitle: resp.delegated_title || resp.delegatedTitle || null,
    executionId,
    isIncomplete: incomplete,
  };
}

export async function testSnsConnection(urlOverride, cfgOverride) {
  const cfg = cfgOverride || getSnsConfig();
  const target = (
    urlOverride ??
    cfg.healthWebhookUrl ??
    cfg.orchestratorWebhookUrl
  ).trim();
  const started = performance.now();
  const response = await postToSnsWebhook(
    target,
    {
      event: "ping",
      action: "health_check",
      timestamp: new Date().toISOString(),
      message: "Connection test from AI Multi-Agent Collaboration Platform.",
    },
    cfg
  );
  const latencyMs = Math.round(performance.now() - started);
  return {
    target,
    latencyMs,
    response,
  };
}
