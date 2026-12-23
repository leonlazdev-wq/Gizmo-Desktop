/**
 * Unified, strict-routing provider & model client for Gizmo Desktop.
 *
 * Routing guarantees:
 * 1. Everything (Code Mode, Work Mode, Agent Mode, Skydive) routes strictly to
 *    the exact `activeProvider` + `activeModel` selected by the user.
 * 2. NVIDIA NIM Free Tier (`nvidia`) is the ONLY API-key provider with a
 *    built-in curated catalog ready to pick immediately.
 * 3. Every other API-key provider (`openai`, `anthropic`, `gemini`, `openrouter`,
 *    `custom`) requires the user to explicitly enter their own Model ID(s) once
 *    their encrypted API key is connected.
 * 4. Local runtimes (`ollama`, `llama`, `lmstudio`) and `gizmo` server models
 *    are discovered live from their running servers.
 */

const { declarations, nativeResponse, nativeReply, matchingPair } = require("./native-tools");

const NVIDIA_FREE_TIER_MODELS = [
  { id: "meta/llama-3.3-70b-instruct", label: "Llama 3.3 70B Instruct (NIM Free)", vision: false },
  { id: "nvidia/llama-3.1-nemotron-ultra-253b-v1", label: "Nemotron Ultra 253B (NIM Free)", vision: false },
  { id: "qwen/qwen2.5-coder-32b-instruct", label: "Qwen 2.5 Coder 32B (NIM Free)", vision: false },
  { id: "deepseek-ai/deepseek-r1", label: "DeepSeek R1 (NIM Free)", vision: false },
  { id: "meta/llama-3.2-90b-vision-instruct", label: "Llama 3.2 90B Vision (Skydive Ready)", vision: true },
  { id: "qwen/qwen2.5-vl-72b-instruct", label: "Qwen 2.5 VL 72B Vision (Skydive Ready)", vision: true },
  { id: "google/gemma-3-27b-it", label: "Gemma 3 27B Vision (NIM Free)", vision: true },
  { id: "mistralai/mistral-large-2-instruct", label: "Mistral Large 2 (NIM Free)", vision: false },
];

const EFFORT_PROFILES = {
  low: {
    label: "Low",
    reasoningEffort: "low",
    maxTokens: 2048,
    temperature: 0.4,
    guidance: "Be brief, direct, and fast. Minimize extra deliberation.",
  },
  medium: {
    label: "Medium",
    reasoningEffort: "medium",
    maxTokens: 4096,
    temperature: 0.5,
    guidance: "Balance thoroughness with speed. Verify key assumptions.",
  },
  high: {
    label: "High",
    reasoningEffort: "high",
    maxTokens: 8192,
    temperature: 0.4,
    guidance: "Think carefully step-by-step, check edge cases, and verify every detail.",
  },
  max: {
    label: "Max",
    reasoningEffort: "high",
    maxTokens: 16384,
    temperature: 0.3,
    guidance:
      "Use maximum analytical depth. Exhaustively check architecture, edge cases, tests, and subtle failure modes before concluding.",
  },
};

const ADMIN_ONLY_GIZMO_PROVIDERS = new Set(["local", "xkiro", "opencode", "zen", "opencode-zen"]);

// Discontinued upstream models that must always be stripped from discovery
// even if an un-restarted Gizmo Server or cached catalog still returns them.
const DISCONTINUED_MODEL_PATTERNS = [
  /muse[-_ ]?spark[-_ ]?1\.3[-_ ]?contributor[-_ ]?free/i,
  /^((opencode|zen|opencode-zen)[:/])?muse[-_ ]?spark[-_ ]?1\.3$/i,
  /muse\s+spark\s+1\.3\s+contributor\s+free/i,
  /muse\s+spark\s+1\.3\s*[—–-]\s*free\s*\((zen|opencode)\)/i,
  /muse\s+spark\s+1\.3\s*\((zen|opencode)\)/i,
];

function isDiscontinuedModel(id, label) {
  const idText = String(id || "").trim();
  const labelText = String(label || "").trim();
  return DISCONTINUED_MODEL_PATTERNS.some(
    (pattern) => pattern.test(idText) || pattern.test(labelText),
  );
}

function cleanBaseUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function normalizeGizmoRole(role) {
  const r = String(role || "").trim().toLowerCase();
  if (r === "admin") return "admin";
  if (r) return "user";
  return "";
}

function isMuseModel(id, label) {
  return /\bmuse\b|muse[-_ ]?spark/i.test(`${id || ""} ${label || ""}`);
}

function gizmoHeaders(settings, extra = {}) {
  const headers = {
    "Content-Type": "application/json",
    "X-Gizmo-Client": "gizmo-desktop",
    ...extra,
  };
  if (settings.gizmoToken) {
    headers["Authorization"] = `Bearer ${settings.gizmoToken}`;
    headers["X-Auth-Token"] = settings.gizmoToken;
  }
  return headers;
}

function looksVisionCapable(id) {
  return /gpt-4|gpt-5|o3|o4|claude-3|claude-sonnet-4|claude-opus-4|gemini|vision|vl|llava|gemma-3|gemma3|pixtral|minicpm|moondream|muse-spark/i.test(
    String(id || ""),
  );
}

async function loginGizmo(serverUrl, username, password) {
  const base = cleanBaseUrl(serverUrl);
  if (!base) throw new Error("Server URL is required");
  const resp = await fetch(`${base}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.token) {
    throw new Error(data.error || `Login failed (HTTP ${resp.status})`);
  }

  let resolvedUsername = data.username || username;
  let resolvedRole = normalizeGizmoRole(data.role);

  // Verify role via /api/me if /api/login did not include it
  if (!resolvedRole) {
    const me = await probeJson(
      `${base}/api/me`,
      { headers: gizmoHeaders({ gizmoToken: data.token }) },
      4000,
    );
    if (me.ok && me.data) {
      resolvedUsername = me.data.username || resolvedUsername;
      resolvedRole = normalizeGizmoRole(me.data.role);
    }
  }

  return {
    token: data.token,
    username: resolvedUsername,
    role: resolvedRole || "user",
  };
}

async function checkGizmoAuth(settings) {
  const base = cleanBaseUrl(settings?.gizmoServerUrl);
  if (!base) {
    return { authenticated: false, username: "", role: "", serverOnline: false };
  }

  const token = String(settings?.gizmoToken || "").trim();
  if (!token) {
    const probe = await probeJson(`${base}/api/me`, { headers: gizmoHeaders({}) }, 3000);
    return {
      authenticated: false,
      username: "",
      role: "",
      serverOnline: typeof probe.status === "number",
    };
  }

  const me = await probeJson(`${base}/api/me`, { headers: gizmoHeaders(settings) }, 3500);
  if (me.ok && me.data && (me.data.username || me.data.role)) {
    return {
      authenticated: true,
      username: me.data.username || settings.gizmoUsername || "",
      role: normalizeGizmoRole(me.data.role) || "user",
      serverOnline: true,
    };
  }
  if (me.status === 401 || me.status === 403) {
    return {
      authenticated: false,
      username: "",
      role: "",
      serverOnline: true,
      expired: true,
    };
  }
  return {
    authenticated: false,
    username: settings.gizmoUsername || "",
    role: normalizeGizmoRole(settings.gizmoRole),
    serverOnline: typeof me.status === "number",
  };
}

async function syncKeysToGizmoWeb(settings) {
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (!base || !settings.gizmoToken) {
    throw new Error("Sign in to your Gizmo Server first before syncing keys.");
  }
  const apiKeys = {};
  if (settings.nvidiaApiKey) apiKeys.nvidia = settings.nvidiaApiKey;
  if (settings.openaiApiKey) apiKeys.openai = settings.openaiApiKey;
  if (settings.anthropicApiKey) apiKeys.claude = settings.anthropicApiKey;
  if (settings.geminiApiKey) apiKeys.gemini = settings.geminiApiKey;
  if (settings.openrouterApiKey) apiKeys.openrouter = settings.openrouterApiKey;

  if (Object.keys(apiKeys).length > 0) {
    const resp = await fetch(`${base}/api/user/auth-settings`, {
      method: "POST",
      headers: gizmoHeaders(settings),
      body: JSON.stringify({ apiKeys }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Key sync failed (HTTP ${resp.status})`);
  }

  // Sync user-entered custom Model IDs too
  const pm = settings.providerModels || {};
  for (const [prov, ids] of Object.entries(pm)) {
    const webProv = prov === "anthropic" ? "claude" : prov;
    if (Array.isArray(ids) && ids.length) {
      await fetch(`${base}/api/providers/custom-models`, {
        method: "POST",
        headers: gizmoHeaders(settings),
        body: JSON.stringify({ provider: webProv, models: ids }),
        signal: AbortSignal.timeout(6000),
      }).catch(() => {});
    }
  }
  return { ok: true, syncedProviders: Object.keys(apiKeys) };
}

async function probeJson(url, options = {}, timeoutMs = 3000) {
  try {
    const resp = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return { ok: false, status: resp.status };
    const data = await resp.json().catch(() => null);
    return { ok: true, status: resp.status, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function extractCatalogModels(catalogData, providerId, providerMeta = null) {
  const raw = [];
  const section = catalogData && typeof catalogData === "object" ? catalogData[providerId] : null;
  if (section && Array.isArray(section.models)) {
    raw.push(...section.models);
  }
  const topCustom = catalogData?.custom_models?.[providerId];
  if (Array.isArray(topCustom)) {
    raw.push(...topCustom.map((id) => ({ id, label: id, custom: true })));
  }
  if (providerMeta && Array.isArray(providerMeta.custom_models)) {
    raw.push(...providerMeta.custom_models.map((id) => ({ id, label: id, custom: true })));
  }
  if (providerMeta && typeof providerMeta.custom_model === "string" && providerMeta.custom_model.trim()) {
    raw.push({ id: providerMeta.custom_model.trim(), label: providerMeta.custom_model.trim(), custom: true });
  }

  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const id = String(typeof item === "string" ? item : item?.id || item?.name || "").trim();
    if (!id || seen.has(id)) continue;
    const label = String(typeof item === "string" ? item : item?.label || item?.name || id).trim();
    if (isDiscontinuedModel(id, label)) continue;
    seen.add(id);
    const vision =
      typeof item === "object" && item !== null && typeof item.vision === "boolean"
        ? item.vision
        : looksVisionCapable(id);
    out.push({ id, label, vision });
  }
  return out;
}

async function probeLocalRuntimes(settings, status) {
  const localGroups = [];
  const ollamaBase = cleanBaseUrl(settings.ollamaUrl);
  const llamaBase = cleanBaseUrl(settings.llamaServerUrl);
  const lmsBase = cleanBaseUrl(settings.lmStudioUrl);

  const [ollamaRes, ollamaLoadedRes, llamaRes, lmsRes] = await Promise.all([
    ollamaBase ? probeJson(`${ollamaBase}/api/tags`, {}, 2000) : Promise.resolve(null),
    ollamaBase ? probeJson(`${ollamaBase}/api/ps`, {}, 2000) : Promise.resolve(null),
    llamaBase ? probeJson(`${llamaBase}/v1/models`, {}, 2000) : Promise.resolve(null),
    lmsBase ? probeJson(`${lmsBase}/v1/models`, {}, 2000) : Promise.resolve(null),
  ]);

  if (ollamaRes?.ok && Array.isArray(ollamaRes.data?.models)) {
    const loadedStatusKnown = ollamaLoadedRes?.ok && Array.isArray(ollamaLoadedRes.data?.models);
    const loadedNames = new Set(
      (loadedStatusKnown ? ollamaLoadedRes.data.models : [])
        .flatMap((model) => [model?.name, model?.model])
        .filter(Boolean)
        .map((name) => String(name).toLowerCase()),
    );
    const loadedCount = loadedStatusKnown ? ollamaLoadedRes.data.models.length : null;
    status.ollama = {
      online: true,
      detail: loadedStatusKnown
        ? `${ollamaRes.data.models.length} available · ${loadedCount} loaded`
        : `${ollamaRes.data.models.length} available · load state unknown`,
    };
    localGroups.push({
      id: "ollama",
      label: "Local PC · Ollama",
      category: "local",
      online: true,
      models: ollamaRes.data.models.map((m) => ({
        id: m.name,
        label: m.name,
        provider: "ollama",
        vision: looksVisionCapable(m.name),
        loaded: loadedStatusKnown ? loadedNames.has(String(m.name || m.model || "").toLowerCase()) : null,
        loadedKnown: loadedStatusKnown,
      })),
    });
  }

  if (llamaRes?.ok && Array.isArray(llamaRes.data?.data)) {
    status.llama = { online: true, detail: `${llamaRes.data.data.length} loaded` };
    localGroups.push({
      id: "llama",
      label: "Local PC · llama.cpp",
      category: "local",
      online: true,
      models: llamaRes.data.data.map((m) => ({
        id: m.id,
        label: m.id.split(/[\\/]/).pop(),
        provider: "llama",
        vision: looksVisionCapable(m.id),
      })),
    });
  }

  if (lmsRes?.ok && Array.isArray(lmsRes.data?.data)) {
    status.lmstudio = { online: true, detail: `${lmsRes.data.data.length} loaded` };
    localGroups.push({
      id: "lmstudio",
      label: "Local PC · LM Studio",
      category: "local",
      online: true,
      models: lmsRes.data.data.map((m) => ({
        id: m.id,
        label: m.id,
        provider: "lmstudio",
        vision: looksVisionCapable(m.id),
      })),
    });
  }

  return localGroups;
}

async function getLocalRuntimeStatus(settings = {}) {
  const provider = String(settings.activeProvider || "").toLowerCase();
  if (!["ollama", "llama", "lmstudio"].includes(provider)) return { local: false };
  const status = {
    ollama: { online: false, detail: "" },
    llama: { online: false, detail: "" },
    lmstudio: { online: false, detail: "" },
  };
  const groups = await probeLocalRuntimes(settings, status);
  const selectedModel = String(settings.activeModel || "").toLowerCase();
  const model = groups.flatMap((group) => group.models || [])
    .find((item) => item.provider === provider && String(item.id || "").toLowerCase() === selectedModel);
  let state = status[provider]?.online ? "Runtime online" : "Runtime offline";
  if (provider === "ollama") {
    if (!status.ollama.online) state = "Ollama offline";
    else if (model?.loaded === true) state = "Loaded in memory";
    else if (model?.loadedKnown) state = "Available · not loaded";
    else state = "Load state unknown";
  } else if (status[provider]?.online) {
    state = model ? "Loaded" : "Selected model not reported by runtime";
  }
  return {
    local: true,
    provider,
    model: settings.activeModel || "",
    online: Boolean(status[provider]?.online),
    loaded: provider === "ollama" ? model?.loaded ?? null : Boolean(model),
    state,
  };
}

function buildNvidiaGroup({ settings, customModels, serverNvidiaConfigured, serverNvidiaModels, status }) {
  if (settings.nvidiaApiKey) {
    status.nvidia = { online: true, detail: "Free Tier Ready" };
    const extraNim = (customModels.nvidia || []).map((id) => ({
      id,
      label: `${id} (Custom NIM)`,
      provider: "nvidia",
      vision: looksVisionCapable(id),
    }));
    const seen = new Set();
    const nimModels = [
      ...NVIDIA_FREE_TIER_MODELS.map((m) => ({ ...m, provider: "nvidia" })),
      ...extraNim,
    ].filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
    return {
      id: "nvidia",
      label: "NVIDIA NIM (Free Tier)",
      category: "nvidia",
      online: true,
      models: nimModels,
    };
  }

  if (serverNvidiaConfigured) {
    status.nvidia = { online: true, detail: "Free Tier Ready (Gizmo Server)" };
    const baseList =
      Array.isArray(serverNvidiaModels) && serverNvidiaModels.length > 0
        ? serverNvidiaModels.slice(0, 25)
        : NVIDIA_FREE_TIER_MODELS;
    const seen = new Set();
    const nimModels = baseList
      .filter((m) => !isDiscontinuedModel(m.id, m.label))
      .map((m) => ({
        id: `nvidia:${m.id}`,
        label: m.label || m.id,
        provider: "gizmo",
        gizmoProvider: "nvidia",
        rawModel: m.id,
        vision: typeof m.vision === "boolean" ? m.vision : looksVisionCapable(m.id),
      }))
      .filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
    return {
      id: "nvidia",
      label: "NVIDIA NIM (Free Tier)",
      category: "nvidia",
      online: true,
      models: nimModels,
    };
  }

  return null;
}

function buildDirectApiKeyGroups(settings, customModels) {
  const out = [];
  const explicitProviders = [
    { id: "openai", label: "OpenAI (Your Model IDs)", hasKey: Boolean(settings.openaiApiKey) },
    { id: "anthropic", label: "Anthropic Claude (Your Model IDs)", hasKey: Boolean(settings.anthropicApiKey) },
    { id: "gemini", label: "Google Gemini (Your Model IDs)", hasKey: Boolean(settings.geminiApiKey) },
    { id: "openrouter", label: "OpenRouter (Your Model IDs)", hasKey: Boolean(settings.openrouterApiKey) },
    {
      id: "custom",
      label: "Custom OpenAI Endpoint (Your Model IDs)",
      hasKey: Boolean(cleanBaseUrl(settings.customOpenAiUrl)),
    },
  ];

  for (const ep of explicitProviders) {
    if (!ep.hasKey) continue;
    const ids = Array.isArray(customModels[ep.id]) ? customModels[ep.id] : [];
    out.push({
      id: ep.id,
      label: ep.label,
      category: "direct",
      online: true,
      needsModelId: ids.length === 0,
      models: ids.map((id) => ({
        id,
        label: id,
        provider: ep.id,
        vision: looksVisionCapable(id),
      })),
    });
  }
  return out;
}

async function discoverModels(settings) {
  const customModels = settings.providerModels || {};
  const gizmoBase = cleanBaseUrl(settings.gizmoServerUrl);
  const hasToken = Boolean(String(settings.gizmoToken || "").trim());
  let resolvedUsername = String(settings.gizmoUsername || "").trim();
  let resolvedRole = normalizeGizmoRole(settings.gizmoRole);

  const status = {
    gizmo: { online: false, authenticated: false, role: "", username: "", detail: "" },
    ollama: { online: false, detail: "" },
    llama: { online: false, detail: "" },
    lmstudio: { online: false, detail: "" },
    nvidia: {
      online: Boolean(settings.nvidiaApiKey),
      detail: settings.nvidiaApiKey ? "Free Tier Ready" : "No key",
    },
  };

  // Always probe local PC runtimes directly on this machine
  const localGroupsPromise = probeLocalRuntimes(settings, status);

  // ── Case 1: NOT signed in to Gizmo ─────────────────────────────────────────
  if (!hasToken) {
    status.gizmo = {
      online: false,
      authenticated: false,
      role: "",
      username: "",
      detail: "Sign in required",
    };
    const localGroups = await localGroupsPromise;
    const nvidiaGroup = buildNvidiaGroup({
      settings,
      customModels,
      serverNvidiaConfigured: false,
      serverNvidiaModels: [],
      status,
    });
    const directGroups = buildDirectApiKeyGroups(settings, customModels);
    const groups = [...localGroups, ...(nvidiaGroup ? [nvidiaGroup] : []), ...directGroups];

    return {
      groups,
      status,
      authRequired: true,
      auth: {
        authenticated: false,
        username: "",
        role: "",
        isAdmin: false,
        serverOnline: false,
      },
    };
  }

  // If signed in with a token but role isn't cached yet, verify via /api/me (least-privilege default: "user")
  let serverOnline = false;
  let tokenRejected = false;
  if (!resolvedRole && gizmoBase) {
    const me = await probeJson(`${gizmoBase}/api/me`, { headers: gizmoHeaders(settings) }, 3000);
    if (me.ok && me.data) {
      serverOnline = true;
      resolvedUsername = me.data.username || resolvedUsername;
      resolvedRole = normalizeGizmoRole(me.data.role) || "user";
    } else if (me.status === 401 || me.status === 403) {
      serverOnline = true;
      tokenRejected = true;
    } else {
      if (typeof me.status === "number") serverOnline = true;
      resolvedRole = "user";
    }
  }

  if (tokenRejected) {
    status.gizmo = {
      online: true,
      authenticated: false,
      role: "",
      username: "",
      detail: "Session expired — sign in again",
    };
    const localGroups = await localGroupsPromise;
    const nvidiaGroup = buildNvidiaGroup({
      settings,
      customModels,
      serverNvidiaConfigured: false,
      serverNvidiaModels: [],
      status,
    });
    const directGroups = buildDirectApiKeyGroups(settings, customModels);
    return {
      groups: [...localGroups, ...(nvidiaGroup ? [nvidiaGroup] : []), ...directGroups],
      status,
      authRequired: true,
      auth: {
        authenticated: false,
        username: "",
        role: "",
        isAdmin: false,
        serverOnline: true,
      },
    };
  }

  const isAdmin = resolvedRole === "admin";
  let serverNvidiaConfigured = false;
  let serverNvidiaModels = [];
  let gizmoHomeGroup = null;
  let gizmoAccountGroup = null;
  let authRequired = false;
  let authenticated = true;

  if (gizmoBase) {
    if (isAdmin) {
      // ── Case 2: Signed in as ADMIN ─────────────────────────────────────────
      const [modelsRes, catalogRes, cliProvRes] = await Promise.all([
        probeJson(`${gizmoBase}/api/models`, { headers: gizmoHeaders(settings) }, 3500),
        probeJson(`${gizmoBase}/api/providers/catalog`, { headers: gizmoHeaders(settings) }, 3500),
        probeJson(`${gizmoBase}/api/cli/providers`, { headers: gizmoHeaders(settings) }, 3500),
      ]);

      const anyOk = Boolean(modelsRes.ok || catalogRes.ok || cliProvRes.ok);
      const anyStatus =
        typeof modelsRes.status === "number" ||
        typeof catalogRes.status === "number" ||
        typeof cliProvRes.status === "number";
      const allUnauthorized =
        !anyOk &&
        [modelsRes.status, catalogRes.status, cliProvRes.status]
          .filter((s) => typeof s === "number")
          .every((s) => s === 401 || s === 403);

      serverOnline = serverOnline || anyOk || anyStatus;

      if (allUnauthorized && anyStatus) {
        authRequired = true;
        authenticated = false;
        status.gizmo = {
          online: true,
          authenticated: false,
          role: "",
          username: "",
          detail: "Session expired — sign in again",
        };
      } else if (anyOk) {
        status.gizmo = {
          online: true,
          authenticated: true,
          role: "admin",
          username: resolvedUsername,
          detail: gizmoBase,
        };

        const homeModels = [];
        const homeSeen = new Set();
        const addHomeModel = (entry) => {
          if (!entry?.id || homeSeen.has(entry.id)) return;
          if (isDiscontinuedModel(entry.rawModel || entry.id, entry.label)) return;
          homeSeen.add(entry.id);
          homeModels.push(entry);
        };

        // 1a. All GGUF models from /api/models (e.g. Qwen models on Home PC GPU)
        if (modelsRes.ok && modelsRes.data) {
          const localList = Array.isArray(modelsRes.data.models)
            ? modelsRes.data.models
            : Array.isArray(modelsRes.data)
              ? modelsRes.data
              : [];
          for (const m of localList.slice(0, 40)) {
            const rawId = String(
              typeof m === "string" ? m : m.filename || m.id || m.name || "",
            ).trim();
            if (!rawId) continue;
            const rawLabel = String(
              typeof m === "string" ? m : m.label || m.name || m.filename || rawId,
            ).trim();
            const loaded = Boolean(typeof m === "object" && m?.loaded);
            const vision =
              typeof m === "object" && m !== null && typeof m.vision === "boolean"
                ? m.vision
                : looksVisionCapable(rawId);
            addHomeModel({
              id: `local:${rawId}`,
              label: `${rawLabel}${loaded ? " · Loaded" : ""} (Home PC)`,
              provider: "gizmo",
              gizmoProvider: "local",
              rawModel: rawId,
              vision,
              loaded,
              tag: "Home GPU",
            });
          }
        }

        // 1b. Muse models + Account Cloud Providers from /api/providers/catalog & /api/cli/providers
        const accountModels = [];
        const accountSeen = new Set();
        const addAccountModel = (entry) => {
          if (!entry?.id || homeSeen.has(entry.id) || accountSeen.has(entry.id)) return;
          if (isDiscontinuedModel(entry.rawModel || entry.id, entry.label)) return;
          accountSeen.add(entry.id);
          accountModels.push(entry);
        };

        const catalogData = catalogRes.ok && catalogRes.data ? catalogRes.data : null;
        const catalogProviders = Array.isArray(catalogData?.providers) ? catalogData.providers : [];

        // Extract Muse models from opencode & xkiro into Home PC Models (Admin · Qwen & Muse)
        const opencodeMeta = catalogProviders.find((p) => p.id === "opencode");
        const opencodeModels = extractCatalogModels(catalogData, "opencode", opencodeMeta);
        if (opencodeModels.length && (!opencodeMeta || opencodeMeta.configured || opencodeMeta.enabled !== false)) {
          for (const m of opencodeModels) {
            if (isMuseModel(m.id, m.label)) {
              addHomeModel({
                id: `opencode:${m.id}`,
                label: m.label,
                provider: "gizmo",
                gizmoProvider: "opencode",
                rawModel: m.id,
                vision: m.vision,
                tag: "Muse",
              });
            }
          }
        }

        const xkiroMeta = catalogProviders.find((p) => p.id === "xkiro");
        const xkiroCatalogModels = extractCatalogModels(catalogData, "xkiro", xkiroMeta);
        if (xkiroCatalogModels.length && (!xkiroMeta || xkiroMeta.configured || xkiroMeta.enabled)) {
          for (const m of xkiroCatalogModels) {
            if (isMuseModel(m.id, m.label)) {
              addHomeModel({
                id: `xkiro:${m.id}`,
                label: m.label,
                provider: "gizmo",
                gizmoProvider: "xkiro",
                rawModel: m.id,
                vision: m.vision,
                tag: "Muse",
              });
            }
          }
        }

        // Also check /api/cli/providers for Muse models (opencode/xkiro) before Account Cloud Providers
        const cliProviders =
          cliProvRes.ok && Array.isArray(cliProvRes.data?.providers) ? cliProvRes.data.providers : [];
        for (const p of cliProviders) {
          const pid = String(p?.id || "").trim().toLowerCase();
          if (pid === "opencode" || pid === "xkiro") {
            for (const m of (p.models || []).slice(0, 30)) {
              const mid = typeof m === "string" ? m : m?.id;
              const mlabel = typeof m === "string" ? m : m?.label || m?.id;
              if (!mid || !isMuseModel(mid, mlabel)) continue;
              addHomeModel({
                id: `${pid}:${mid}`,
                label: mlabel,
                provider: "gizmo",
                gizmoProvider: pid,
                rawModel: mid,
                vision: typeof m === "object" && typeof m.vision === "boolean" ? m.vision : looksVisionCapable(mid),
                tag: "Muse",
              });
            }
          }
        }

        // Account Cloud Providers & Server NVIDIA from /api/providers/catalog
        for (const p of catalogProviders) {
          const pid = String(p?.id || "").trim().toLowerCase();
          if (!pid || pid === "local") continue;
          const isConfigured = Boolean(p.configured);
          const isEnabled = Boolean(p.enabled);

          if (pid === "nvidia") {
            if (isConfigured || isEnabled) {
              serverNvidiaConfigured = true;
              serverNvidiaModels = extractCatalogModels(catalogData, "nvidia", p);
            }
            continue;
          }

          if (pid === "opencode") {
            if (isConfigured || isEnabled) {
              for (const m of opencodeModels.slice(0, 20)) {
                addAccountModel({
                  id: `opencode:${m.id}`,
                  label: `${m.label} (${p.name || "OpenCode Zen"})`,
                  provider: "gizmo",
                  gizmoProvider: "opencode",
                  rawModel: m.id,
                  vision: m.vision,
                });
              }
            }
            continue;
          }

          if (pid === "xkiro") {
            if (isConfigured || isEnabled) {
              for (const m of xkiroCatalogModels.slice(0, 25)) {
                addAccountModel({
                  id: `xkiro:${m.id}`,
                  label: `${m.label} (${p.name || "Admin Perfs"})`,
                  provider: "gizmo",
                  gizmoProvider: "xkiro",
                  rawModel: m.id,
                  vision: m.vision,
                });
              }
            }
            continue;
          }

          if (!isConfigured) continue;
          const provModels = extractCatalogModels(catalogData, pid, p);
          for (const m of provModels.slice(0, 25)) {
            addAccountModel({
              id: `${pid}:${m.id}`,
              label: `${m.label} (${p.name || pid})`,
              provider: "gizmo",
              gizmoProvider: pid,
              rawModel: m.id,
              vision: m.vision,
            });
          }
        }

        // Merge any remaining providers from /api/cli/providers (e.g. xkiro Admin Perfs, account providers)
        for (const p of cliProviders) {
          const pid = String(p?.id || "").trim().toLowerCase();
          if (!pid || pid === "local") continue;
          if (pid === "nvidia") {
            serverNvidiaConfigured = true;
            if (!serverNvidiaModels.length && Array.isArray(p.models)) {
              serverNvidiaModels = p.models
                .map((m) => ({
                  id: typeof m === "string" ? m : m?.id,
                  label: typeof m === "string" ? m : m?.label || m?.id,
                  vision: typeof m === "object" && typeof m.vision === "boolean" ? m.vision : looksVisionCapable(m?.id || m),
                }))
                .filter((m) => m.id);
            }
            continue;
          }
          for (const m of (p.models || []).slice(0, 25)) {
            const mid = typeof m === "string" ? m : m?.id;
            const mlabel = typeof m === "string" ? m : m?.label || m?.id;
            if (!mid) continue;
            addAccountModel({
              id: `${pid}:${mid}`,
              label: `${mlabel} (${p.label || p.name || pid})`,
              provider: "gizmo",
              gizmoProvider: pid,
              rawModel: mid,
              vision: typeof m === "object" && typeof m.vision === "boolean" ? m.vision : looksVisionCapable(mid),
            });
          }
        }

        // Include Gizmo Home Auto at the end of Home PC group when home/admin server is online
        if (homeModels.length > 0) {
          addHomeModel({
            id: "auto",
            label: "Gizmo Home Auto",
            provider: "gizmo",
            gizmoProvider: "local",
            rawModel: "",
            vision: true,
            tag: "Auto",
          });
          gizmoHomeGroup = {
            id: "gizmo-home",
            label: "Home PC Models (Admin · Qwen & Muse)",
            category: "admin",
            adminOnly: true,
            online: true,
            models: homeModels,
          };
        }

        if (accountModels.length > 0) {
          gizmoAccountGroup = {
            id: "gizmo-account",
            label: "Account Cloud Providers",
            category: "account",
            online: true,
            models: accountModels,
          };
        }
      } else {
        status.gizmo = {
          online: false,
          authenticated: true,
          role: "admin",
          username: resolvedUsername,
          detail: "Offline",
        };
      }
    } else {
      // ── Case 3: Signed in as NON-ADMIN user ────────────────────────────────
      // NEVER call /api/models or /api/cli/providers; strictly filter out Home GPU, xKiro, and Muse.
      const catalogRes = await probeJson(
        `${gizmoBase}/api/providers/catalog`,
        { headers: gizmoHeaders(settings) },
        3500,
      );
      serverOnline = serverOnline || catalogRes.ok || typeof catalogRes.status === "number";

      if (catalogRes.status === 401 || catalogRes.status === 403) {
        authRequired = true;
        authenticated = false;
        status.gizmo = {
          online: true,
          authenticated: false,
          role: "",
          username: "",
          detail: "Session expired — sign in again",
        };
      } else if (catalogRes.ok && catalogRes.data) {
        status.gizmo = {
          online: true,
          authenticated: true,
          role: "user",
          username: resolvedUsername,
          detail: gizmoBase,
        };

        const catalogData = catalogRes.data;
        const catalogProviders = Array.isArray(catalogData.providers) ? catalogData.providers : [];
        const accountModels = [];
        const accountSeen = new Set();

        for (const p of catalogProviders) {
          const pid = String(p?.id || "").trim().toLowerCase();
          if (!pid) continue;
          // Strictly exclude Home PC GPU, Admin Perfs (xkiro), and Admin Muse (opencode)
          if (ADMIN_ONLY_GIZMO_PROVIDERS.has(pid)) continue;
          if (String(p.scope || "").toLowerCase() === "admin") continue;

          if (pid === "nvidia") {
            if (p.configured || p.enabled) {
              serverNvidiaConfigured = true;
              serverNvidiaModels = extractCatalogModels(catalogData, "nvidia", p).filter(
                (m) => !isMuseModel(m.id, m.label),
              );
            }
            continue;
          }

          if (!p.configured) continue;
          const provModels = extractCatalogModels(catalogData, pid, p);
          for (const m of provModels.slice(0, 25)) {
            if (isMuseModel(m.id, m.label) || isDiscontinuedModel(m.id, m.label)) continue;
            const fullId = `${pid}:${m.id}`;
            if (accountSeen.has(fullId)) continue;
            accountSeen.add(fullId);
            accountModels.push({
              id: fullId,
              label: `${m.label} (${p.name || pid})`,
              provider: "gizmo",
              gizmoProvider: pid,
              rawModel: m.id,
              vision: m.vision,
            });
          }
        }

        if (accountModels.length > 0) {
          gizmoAccountGroup = {
            id: "gizmo-account",
            label: "Account Cloud Providers",
            category: "account",
            online: true,
            models: accountModels,
          };
        }
      } else {
        status.gizmo = {
          online: false,
          authenticated: true,
          role: "user",
          username: resolvedUsername,
          detail: "Offline",
        };
      }
    }
  }

  const localGroups = await localGroupsPromise;
  const nvidiaGroup = buildNvidiaGroup({
    settings,
    customModels,
    serverNvidiaConfigured: authenticated && serverNvidiaConfigured,
    serverNvidiaModels: authenticated ? serverNvidiaModels : [],
    status,
  });
  const directGroups = buildDirectApiKeyGroups(settings, customModels);

  // Order groups cleanly by role:
  // Admin: 1. Home PC (Qwen & Muse) -> 2. Local PC Runtimes -> 3. Account Cloud -> 4. NVIDIA NIM -> 5. Direct API Keys
  // User:  1. NVIDIA NIM (Free Tier) -> 2. Account Cloud -> 3. Direct API Keys -> 4. Local PC Runtimes
  const groups = isAdmin
    ? [
        ...(gizmoHomeGroup ? [gizmoHomeGroup] : []),
        ...localGroups,
        ...(gizmoAccountGroup ? [gizmoAccountGroup] : []),
        ...(nvidiaGroup ? [nvidiaGroup] : []),
        ...directGroups,
      ]
    : [
        ...(nvidiaGroup ? [nvidiaGroup] : []),
        ...(gizmoAccountGroup ? [gizmoAccountGroup] : []),
        ...directGroups,
        ...localGroups,
      ];

  const filteredGroups = groups
    .map((group) => ({
      ...group,
      models: Array.isArray(group.models)
        ? group.models.filter((m) => !isDiscontinuedModel(m.rawModel || m.id, m.label))
        : [],
    }))
    .filter((group) => group.models.length > 0 || group.needsModelId);

  return {
    groups: filteredGroups,
    status,
    authRequired,
    auth: {
      authenticated,
      username: authenticated ? resolvedUsername : "",
      role: authenticated ? resolvedRole || "user" : "",
      isAdmin: authenticated && isAdmin,
      serverOnline,
    },
  };
}

function formatOpenAIMessages(messages) {
  return messages.map((m) => {
    if (m.imageDataUrl) {
      return {
        role: m.role,
        content: [
          { type: "text", text: String(m.content || "") },
          { type: "image_url", image_url: { url: m.imageDataUrl } },
        ],
      };
    }
    return { role: m.role, content: String(m.content || "") };
  });
}

function formatNativeOpenAI(messages) {
  const formatted = [];
  for (let i = 0; i < messages.length; i++) {
    const pair = matchingPair(messages, i, "openai");
    if (!pair) {
      formatted.push(...formatOpenAIMessages([messages[i]]));
      continue;
    }
    formatted.push({ role: "assistant", ...pair.native.replay });
    for (const result of pair.results) {
      formatted.push({ role: "tool", tool_call_id: result.id, content: result.content });
    }
    i++;
  }
  return formatted;
}

function supportsTextFallback(message) {
  return /(?:tools?|function (?:calling|declarations?))[^\n]{0,100}(?:not supported|unsupported|not allowed|not available|does not support)/i.test(message) ||
    /(?:does not support|doesn't support|unsupported)[^\n]{0,100}(?:tools?|function calling)/i.test(message);
}

async function fetchWithToolFallback(url, options, fallbackOptions, onUnsupported) {
  const response = await fetch(url, options);
  if (!fallbackOptions || ![400, 422].includes(response.status)) return response;
  const message = await response.text();
  if (supportsTextFallback(message)) {
    onUnsupported?.();
    return fetch(url, fallbackOptions);
  }
  return new Response(message, { status: response.status, headers: response.headers });
}

async function* streamEvents(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      if (done && buffer) lines.push(buffer);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") { yield null; return; }
        let event;
        try { event = JSON.parse(data); } catch { throw new Error("The model returned an invalid stream event."); }
        if (event.error || event.type === "error") {
          throw new Error("Model stream error: " + (event.error?.message || event.error || event.message || "unknown error"));
        }
        yield event;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function formatSynthesizedToolCalls(toolCallList) {
  if (!Array.isArray(toolCallList) || !toolCallList.length) return "";
  const parts = [];
  for (const tc of toolCallList) {
    const fn = tc?.function || tc;
    const name = String(fn?.name || tc?.name || "").trim();
    if (!name) continue;
    let params = {};
    const rawArgs = fn?.arguments ?? tc?.arguments ?? tc?.params;
    if (typeof rawArgs === "string" && rawArgs.trim()) {
      try {
        const parsed = JSON.parse(rawArgs);
        if (parsed && typeof parsed === "object") params = parsed;
      } catch {
        params = { raw: rawArgs };
      }
    } else if (rawArgs && typeof rawArgs === "object") {
      params = rawArgs;
    }
    parts.push(`<tool_call>${JSON.stringify({ tool: name, params })}</tool_call>`);
  }
  return parts.join("\n");
}

async function streamOpenAICompat({
  url, apiKey, model, messages, effort, onToken, onThought, signal,
  toolSpecs, onNativeResponse, onNativeToolsUnsupported,
}) {
  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = "Bearer " + apiKey;
  const tools = declarations(toolSpecs);
  const base = { model, max_tokens: profile.maxTokens, temperature: profile.temperature, stream: true };
  const body = {
    ...base, messages: tools.length ? formatNativeOpenAI(messages) : formatOpenAIMessages(messages),
    ...(tools.length ? { tools: tools.map((tool) => ({
      type: "function", function: { name: tool.name, description: tool.description, parameters: tool.schema },
    })) } : {}),
  };
  const options = (data) => ({ method: "POST", headers, body: JSON.stringify(data), signal });
  const fallback = tools.length ? options({ ...base, messages: formatOpenAIMessages(messages) }) : null;
  const resp = await fetchWithToolFallback(url, options(body), fallback, onNativeToolsUnsupported);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error('Model "' + model + '" failed (HTTP ' + resp.status + '): ' + errText.slice(0, 260));
  }

  const finish = (message) => {
    const text = typeof message.content === "string" ? message.content : "";
    if (tools.length && message.tool_calls?.length) {
      const parsed = nativeResponse("openai", message);
      onNativeResponse?.(parsed);
      return nativeReply(parsed);
    }
    const calls = formatSynthesizedToolCalls(message.tool_calls);
    return [text, calls].filter(Boolean).join("\n");
  };
  if (!(resp.headers.get("content-type") || "").includes("text/event-stream")) {
    const data = await resp.json();
    const message = data?.choices?.[0]?.message || data?.message || { content: data?.response || "" };
    const thought = message.reasoning_content || message.reasoning;
    if (thought) onThought?.(String(thought));
    if (message.content) onToken?.(String(message.content));
    return finish(message);
  }

  let content = "";
  let reasoningContent = "";
  let complete = false;
  let finishReason = "";
  const pending = new Map();
  for await (const event of streamEvents(resp)) {
    if (event === null) { complete = true; break; }
    const choice = event.choices?.[0] || {};
    const delta = choice.delta || {};
    if (choice.finish_reason) { complete = true; finishReason = choice.finish_reason; }
    const thought = delta.reasoning_content ?? delta.reasoning ?? event.thought ?? "";
    if (typeof thought === "string" && thought) onThought?.(thought);
    if (typeof delta.reasoning_content === "string") reasoningContent += delta.reasoning_content;
    for (const part of delta.tool_calls || []) {
      const index = part.index ?? 0;
      const call = pending.get(index) || { id: "", type: "function", function: { name: "", arguments: "" } };
      if (part.id) call.id += part.id;
      if (part.function?.name) call.function.name += part.function.name;
      if (part.function?.arguments) call.function.arguments += part.function.arguments;
      pending.set(index, call);
    }
    const token = delta.content ?? choice.message?.content ?? event.delta ?? event.token ?? "";
    if (typeof token === "string" && token) { content += token; onToken?.(token); }
    if (choice.finish_reason) break;
  }
  if (pending.size && (!complete || finishReason === "length")) {
    throw new Error("The model stream ended before its tool call was complete. Please retry.");
  }
  if (!complete || finishReason === "length") {
    throw new Error("The model stream ended before completion. Try again or increase the output limit.");
  }
  const calls = [...pending.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => call);
  return finish({ content, tool_calls: calls, ...(reasoningContent ? { reasoning_content: reasoningContent } : {}) });
}

function formatAnthropic(messages, native = false) {
  const formatted = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (message.role === "system") continue;
    const pair = native && matchingPair(messages, i, "anthropic");
    if (pair) {
      formatted.push({ role: "assistant", content: pair.native.replay });
      formatted.push({ role: "user", content: pair.results.map((result) => ({
        type: "tool_result", tool_use_id: result.id, content: result.content,
        ...(result.isError ? { is_error: true } : {}),
      })) });
      i++;
      continue;
    }
    const image = message.imageDataUrl?.match(/^data:([^;]+);base64,(.+)$/);
    formatted.push({ role: message.role, content: image ? [
      { type: "image", source: { type: "base64", media_type: image[1], data: image[2] } },
      { type: "text", text: String(message.content || "") },
    ] : String(message.content || "") });
  }
  return formatted;
}

async function streamAnthropic({
  apiKey, model, messages, effort, onToken, onThought, signal,
  toolSpecs, onNativeResponse, onNativeToolsUnsupported,
}) {
  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const tools = declarations(toolSpecs);
  const base = { model, system: system || undefined, max_tokens: profile.maxTokens, stream: true };
  const headers = { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" };
  const options = (data) => ({ method: "POST", headers, body: JSON.stringify(data), signal });
  const body = {
    ...base, messages: formatAnthropic(messages, Boolean(tools.length)),
    ...(tools.length ? { tools: tools.map((tool) => ({
      name: tool.name, description: tool.description, input_schema: tool.schema,
    })) } : {}),
  };
  const fallback = tools.length ? options({ ...base, messages: formatAnthropic(messages) }) : null;
  const resp = await fetchWithToolFallback(
    "https://api.anthropic.com/v1/messages", options(body), fallback, onNativeToolsUnsupported,
  );
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error('Anthropic "' + model + '" HTTP ' + resp.status + ": " + errText.slice(0, 240));
  }
  const finish = (blocks) => {
    const parsed = nativeResponse("anthropic", blocks);
    if (parsed && tools.length) { onNativeResponse?.(parsed); return nativeReply(parsed); }
    if (parsed) throw new Error("The model returned an unexpected tool call.");
    return blocks.filter((block) => block.type === "text").map((block) => block.text || "").join("");
  };
  if (!(resp.headers.get("content-type") || "").includes("text/event-stream")) {
    const data = await resp.json();
    const blocks = Array.isArray(data.content) ? data.content : [];
    for (const block of blocks) {
      if (block.type === "text" && block.text) onToken?.(block.text);
      if (block.type === "thinking" && block.thinking) onThought?.(block.thinking);
    }
    return finish(blocks);
  }
  const blocks = new Map();
  const inputs = new Map();
  let complete = false;
  let stopReason = "";
  for await (const event of streamEvents(resp)) {
    if (event === null) { complete = true; break; }
    const index = event.index ?? 0;
    if (event.type === "content_block_start" && event.content_block) {
      const block = { ...event.content_block };
      blocks.set(index, block);
      if (block.type === "text" && block.text) onToken?.(block.text);
      if (block.type === "thinking" && block.thinking) onThought?.(block.thinking);
    }
    if (event.type === "content_block_delta") {
      const block = blocks.get(index);
      if (!block) throw new Error("Anthropic returned a delta without a content block.");
      const delta = event.delta || {};
      if (delta.type === "text_delta" || typeof delta.text === "string") {
        block.text = (block.text || "") + (delta.text || "");
        if (delta.text) onToken?.(delta.text);
      }
      if (delta.type === "input_json_delta") inputs.set(index, (inputs.get(index) || "") + (delta.partial_json || ""));
      if (delta.type === "thinking_delta") {
        block.thinking = (block.thinking || "") + (delta.thinking || "");
        if (delta.thinking) onThought?.(delta.thinking);
      }
      if (delta.type === "signature_delta") block.signature = (block.signature || "") + (delta.signature || "");
    }
    if (event.type === "message_delta" && event.delta?.stop_reason) stopReason = event.delta.stop_reason;
    if (event.type === "message_stop") { complete = true; break; }
  }
  const ordered = [...blocks.entries()].sort((a, b) => a[0] - b[0]);
  if (ordered.some(([, block]) => block.type === "tool_use") && (!complete || stopReason === "max_tokens")) {
    throw new Error("The model stream ended before its tool call was complete. Please retry.");
  }
  if (!complete || stopReason === "max_tokens") {
    throw new Error("The model stream ended before completion. Try again or increase the output limit.");
  }
  for (const [index, raw] of inputs) {
    try { blocks.get(index).input = JSON.parse(raw); }
    catch { throw new Error("Anthropic returned incomplete tool arguments."); }
  }
  return finish(ordered.map(([, block]) => block));
}

function formatGemini(messages, native = false) {
  const contents = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (message.role === "system") continue;
    const pair = native && matchingPair(messages, i, "gemini");
    if (pair) {
      contents.push({ role: "model", parts: pair.native.replay });
      contents.push({ role: "user", parts: pair.results.map((result) => ({
        functionResponse: { name: result.name, ...(result.providerId ? { id: result.providerId } : {}),
          response: result.isError ? { error: result.content } : { output: result.content } },
      })) });
      i++;
      continue;
    }
    const parts = [{ text: String(message.content || "") }];
    const image = message.imageDataUrl?.match(/^data:([^;]+);base64,(.+)$/);
    if (image) parts.push({ inlineData: { mimeType: image[1], data: image[2] } });
    contents.push({ role: message.role === "assistant" ? "model" : "user", parts });
  }
  return contents;
}

async function streamGemini({
  apiKey, model, messages, effort, onToken, onThought, signal,
  toolSpecs, onNativeResponse, onNativeToolsUnsupported,
}) {
  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const tools = declarations(toolSpecs);
  const base = {
    system_instruction: system ? { parts: [{ text: system }] } : undefined,
    generationConfig: { maxOutputTokens: profile.maxTokens, temperature: profile.temperature },
  };
  const body = {
    ...base, contents: formatGemini(messages, Boolean(tools.length)),
    ...(tools.length ? { tools: [{ functionDeclarations: tools.map((tool) => ({
      name: tool.name, description: tool.description, parametersJsonSchema: tool.schema,
    })) }] } : {}),
  };
  const options = (data) => ({
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal,
  });
  const fallback = tools.length ? options({ ...base, contents: formatGemini(messages) }) : null;
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) +
    ":generateContent?key=" + encodeURIComponent(apiKey);
  const resp = await fetchWithToolFallback(url, options(body), fallback, onNativeToolsUnsupported);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error('Gemini "' + model + '" HTTP ' + resp.status + ": " + errText.slice(0, 240));
  }
  const data = await resp.json();
  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  if (candidate?.finishReason === "MALFORMED_FUNCTION_CALL") throw new Error("Gemini returned an invalid tool call.");
  for (const part of parts) {
    if (part.text) (part.thought ? onThought : onToken)?.(part.text);
  }
  const parsed = nativeResponse("gemini", parts);
  if (parsed && tools.length) { onNativeResponse?.(parsed); return nativeReply(parsed); }
  if (parsed) throw new Error("The model returned an unexpected tool call.");
  return parts.filter((part) => !part.thought).map((part) => part.text || "").join("");
}

function extractGizmoImages(messages) {
  const images = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    const url = String(m?.imageDataUrl || "").trim();
    if (!url.startsWith("data:image/")) continue;
    const match = url.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (!match) continue;
    images.push({
      mime: match[1].toLowerCase(),
      b64: match[2],
      filename: `skydive-${images.length + 1}.${match[1].includes("png") ? "png" : "jpg"}`,
    });
  }
  return images;
}

function formatRawChatMessages(messages) {
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    const role = m?.role === "system" || m?.role === "assistant" ? m.role : "user";
    let content = "";
    if (typeof m?.content === "string") {
      content = m.content;
    } else if (Array.isArray(m?.content)) {
      content = m.content
        .map((part) => (typeof part === "string" ? part : part?.text || ""))
        .filter(Boolean)
        .join("\n");
    } else if (m?.content != null) {
      content = String(m.content);
    }
    if (!content.trim() && role !== "system") continue;
    out.push({ role, content });
  }
  return out;
}

function buildGizmoChatStreamPrompt(messages) {
  const normalized = formatRawChatMessages(messages);
  if (!normalized.length) return "";
  if (normalized.length === 1 && normalized[0].role === "user") {
    return normalized[0].content;
  }
  const sysParts = normalized.filter((m) => m.role === "system").map((m) => m.content.trim()).filter(Boolean);
  const turns = normalized.filter((m) => m.role !== "system");
  const sections = [];
  if (sysParts.length) {
    sections.push(`[System instructions]\n${sysParts.join("\n\n")}`);
  }
  if (turns.length === 1 && turns[0].role === "user") {
    sections.push(turns[0].content);
  } else if (turns.length > 0) {
    const transcript = turns
      .map((t) => `${t.role === "assistant" ? "Assistant" : "User"}: ${t.content}`)
      .join("\n\n");
    sections.push(transcript);
  }
  return sections.join("\n\n").trim();
}

class GizmoStreamConnectionError extends Error {
  constructor(message, retryable, options) {
    super(message, options);
    this.retryable = retryable;
  }
}

async function readGizmoResponse(resp, onToken, onThought) {
  const ct = resp.headers.get("content-type") || "";
  if (!ct.includes("text/event-stream")) {
    const data = await resp.json().catch(() => {
      throw new Error("Gizmo Server returned an invalid response.");
    });
    if (data?.error) throw new Error(String(data.error));
    if (data?.thought && onThought) onThought(String(data.thought));
    const text = data.reply || data.content || data?.choices?.[0]?.message?.content || "";
    if (!text) throw new Error("Gizmo Server returned no answer. Try another model or increase the output limit.");
    if (text && onToken) onToken(text);
    return text;
  }
  let full = "";
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;
  let observedOutput = false;
  try {
    while (!completed) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (error?.name === "AbortError") throw error;
        throw new GizmoStreamConnectionError(
          "Gizmo Server stream was interrupted. Please retry.", !observedOutput, { cause: error },
        );
      }
      const { done, value } = chunk;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      if (done && buffer) lines.push(buffer);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        if (payload === "[DONE]") {
          completed = true;
          break;
        }
        let json;
        try {
          json = JSON.parse(payload);
        } catch {
          throw new Error("Gizmo Server returned an invalid stream event. Please retry.");
        }
        if (!json || typeof json !== "object") {
          throw new Error("Gizmo Server returned an invalid stream event. Please retry.");
        }
        if (json?.error) {
          const message = typeof json.error === "string" ? json.error : json.error.message || "The stream failed.";
          throw new Error(`Gizmo Server stream error: ${message}`);
        }
        const thought =
          json.thought ??
          json.reasoning ??
          json?.choices?.[0]?.delta?.reasoning_content ??
          "";
        if (typeof thought === "string" && thought) {
          observedOutput = true;
          if (onThought) onThought(thought);
        }
        const tok =
          json.token ??
          json.delta ??
          json?.choices?.[0]?.delta?.content ??
          json.content ??
          "";
        if (typeof tok === "string" && tok) {
          observedOutput = true;
          full += tok;
          if (onToken) onToken(tok);
        }
      }
      if (done) break;
    }
    if (!completed) {
      throw new GizmoStreamConnectionError(
        "Gizmo Server stream ended before completion. Please retry.", !observedOutput,
      );
    }
    if (!full.trim()) {
      throw new Error("Gizmo Server returned no answer. Try another model or increase the output limit.");
    }
    return full;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function streamGizmoChatStream({ base, settings, gizmoProvider, gizmoModel, messages, effort, profile, onToken, onThought, signal }) {
  const prompt = buildGizmoChatStreamPrompt(messages);
  if (!prompt) throw new Error("Cannot send an empty prompt to Gizmo Server.");

  const resp = await fetch(`${base}/api/chat/stream`, {
    method: "POST",
    headers: gizmoHeaders(settings, { "X-Gizmo-Client": "gizmo-desktop" }),
    body: JSON.stringify({
      prompt,
      provider: gizmoProvider,
      model: gizmoModel || "",
      private: true,
      max_tokens: profile.maxTokens,
      thinking: effort === "high" || effort === "max",
    }),
    signal,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(
      `Gizmo Server error (HTTP ${resp.status}): ${errText.slice(0, 260)}. Check sign-in or select another provider/local model.`,
    );
  }
  return readGizmoResponse(resp, onToken, onThought);
}

function gizmoModelIdentity(value) {
  return String(value || "").trim().replace(/^[\"']|[\"']$/g, "").replace(/\\/g, "/")
    .replace(/\/+$/, "").split("/").pop().toLowerCase();
}

async function loadGizmoLocalModel(settings, model, { pollIntervalMs = 2000, timeoutMs = 900000 } = {}) {
  const base = cleanBaseUrl(settings?.gizmoServerUrl);
  const filename = String(model || "").trim();
  if (!base || !settings?.gizmoToken || !filename) throw new Error("Select a Gizmo local model first.");
  const deadline = Date.now() + timeoutMs;
  const response = await fetch(`${base}/api/models/load`, {
    method: "POST",
    headers: gizmoHeaders(settings),
    body: JSON.stringify({ filename }),
    signal: AbortSignal.timeout(Math.max(1, Math.min(15000, timeoutMs))),
  });
  const start = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(start.error || `Model load failed (HTTP ${response.status}).`);

  while (Date.now() < deadline) {
    const statusResponse = await fetch(`${base}/api/models/load-status`, {
      headers: gizmoHeaders(settings),
      signal: AbortSignal.timeout(Math.max(1, Math.min(15000, deadline - Date.now()))),
    });
    const status = await statusResponse.json().catch(() => ({}));
    if (!statusResponse.ok) throw new Error(status.error || `Model status failed (HTTP ${statusResponse.status}).`);
    if (!status.loading) {
      if (status.error) throw new Error(status.error);
      if (status.healthy && gizmoModelIdentity(status.loaded_model) === gizmoModelIdentity(filename)) {
        return { loadedModel: status.loaded_model };
      }
      throw new Error("The selected model did not become ready. Refresh models and try again.");
    }
    if (status.model && gizmoModelIdentity(status.model) !== gizmoModelIdentity(filename)) {
      throw new Error("A different model is loading on the server. Try again when it finishes.");
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollIntervalMs, Math.max(0, deadline - Date.now()))));
  }
  throw new Error("Model loading is still in progress. Check the Gizmo server and try again later.");
}

async function streamGizmoServer({ settings, model, messages, effort, onToken, onThought, signal }) {
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (!base) throw new Error("Gizmo server URL is not configured");
  if (!String(settings.gizmoToken || "").trim()) {
    throw new Error("Sign in to your Gizmo account first, or choose a local/API-key model.");
  }

  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;
  const isAdmin = normalizeGizmoRole(settings.gizmoRole) === "admin";
  const rawModel = String(model || "auto").trim();

  let gizmoProvider = isAdmin ? "local" : "nvidia";
  let gizmoModel = "";
  if (rawModel && rawModel !== "auto" && rawModel.includes(":")) {
    const idx = rawModel.indexOf(":");
    gizmoProvider = rawModel.slice(0, idx).trim().toLowerCase();
    gizmoModel = rawModel.slice(idx + 1).trim();
  } else if (rawModel && rawModel !== "auto") {
    gizmoModel = rawModel;
  }

  // Non-admin accounts NEVER hit admin-only /api/raw/chat or Home PC / xKiro / Muse routes.
  if (!isAdmin) {
    if (ADMIN_ONLY_GIZMO_PROVIDERS.has(gizmoProvider)) {
      throw new Error(
        `Model "${rawModel}" requires an Admin Gizmo account. Select NVIDIA NIM (Free Tier), your connected account provider, or a local PC model.`,
      );
    }
    return streamGizmoChatStream({
      base,
      settings,
      gizmoProvider,
      gizmoModel,
      messages,
      effort,
      profile,
      onToken,
      onThought,
      signal,
    });
  }

  // Admin accounts route strictly through /api/raw/chat (supports local:<gguf>, opencode:<muse>, xkiro:<id>, nvidia:<id>, etc.)
  const images = extractGizmoImages(messages);
  const options = {
    method: "POST",
    headers: gizmoHeaders(settings, { "X-Gizmo-Client": "gizmo-desktop" }),
    body: JSON.stringify({
      provider: gizmoProvider,
      model: gizmoModel || undefined,
      routing: gizmoProvider !== "local" ? "selected-provider" : undefined,
      messages: formatRawChatMessages(messages),
      images: images.length ? images : undefined,
      max_tokens: profile.maxTokens,
      temperature: profile.temperature,
      effort,
      stream: true,
    }),
    signal,
  };
  // The raw endpoint does not execute tools. Retry a lost connection once
  // before any output is observed, using the same model and request.
  for (let attempt = 0; attempt < 2; attempt++) {
    let resp;
    try {
      resp = await fetch(`${base}/api/raw/chat`, options);
    } catch (error) {
      if (attempt === 0 && !signal?.aborted && error instanceof TypeError) continue;
      throw error;
    }

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      // The account may have changed roles since the desktop last signed in.
      if (resp.status === 403 && !ADMIN_ONLY_GIZMO_PROVIDERS.has(gizmoProvider)) {
        return streamGizmoChatStream({
          base, settings, gizmoProvider, gizmoModel, messages, effort, profile, onToken, onThought, signal,
        });
      }
      if (resp.status === 409 && gizmoProvider === "local" && gizmoModel) {
        let detail;
        try { detail = JSON.parse(errText); } catch { /* The response may be plain text. */ }
        if (detail?.code === "cli_model_changed") {
          const error = new Error(
            "The selected local model is no longer loaded on the Gizmo server. " +
            "Your sign-in is still valid. Load the selected model or choose another model.",
          );
          error.modelRecovery = { model: gizmoModel, loadedModel: String(detail.loaded_model || "") };
          throw error;
        }
      }
      throw new Error(`Gizmo Server error (HTTP ${resp.status}): ${errText.slice(0, 260)}`);
    }

    try {
      return await readGizmoResponse(resp, onToken, onThought);
    } catch (error) {
      if (attempt === 0 && !signal?.aborted && error instanceof GizmoStreamConnectionError && error.retryable) continue;
      throw error;
    }
  }
}

async function chatCompletion({
  settings,
  provider,
  model,
  messages,
  effort = "medium",
  onToken,
  onThought,
  signal,
  toolSpecs,
  onNativeResponse,
  onNativeToolsUnsupported,
}) {
  const toolOptions = { toolSpecs, onNativeResponse, onNativeToolsUnsupported };
  const activeProvider = String(provider || settings.activeProvider || "gizmo").trim().toLowerCase();
  const activeModel = String(model || settings.activeModel || "").trim();

  // Strict Model ID validation for every API-key provider except NVIDIA NIM Free Tier
  if (
    ["openai", "anthropic", "gemini", "openrouter", "custom"].includes(activeProvider) &&
    (!activeModel || activeModel === "auto")
  ) {
    throw new Error(
      `No Model ID selected for "${activeProvider}". Open Settings → API Keys & Models and enter the exact Model ID you want to use.`,
    );
  }

  switch (activeProvider) {
    case "gizmo":
      return streamGizmoServer({
        settings,
        model: activeModel || "auto",
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    case "nvidia": {
      if (!settings.nvidiaApiKey) {
        throw new Error("NVIDIA NIM API key is not configured. Add it in Settings → API Keys & Models.");
      }
      const nimModel =
        activeModel && activeModel !== "auto" ? activeModel : NVIDIA_FREE_TIER_MODELS[0].id;
      return streamOpenAICompat({
        url: "https://integrate.api.nvidia.com/v1/chat/completions",
        apiKey: settings.nvidiaApiKey,
        model: nimModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    }
    case "ollama":
      return streamOpenAICompat({
        url: `${cleanBaseUrl(settings.ollamaUrl)}/v1/chat/completions`,
        model: activeModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    case "llama":
      return streamOpenAICompat({
        url: `${cleanBaseUrl(settings.llamaServerUrl)}/v1/chat/completions`,
        model: activeModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    case "lmstudio":
      return streamOpenAICompat({
        url: `${cleanBaseUrl(settings.lmStudioUrl)}/v1/chat/completions`,
        model: activeModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    case "openai":
      if (!settings.openaiApiKey) throw new Error("OpenAI API key is not configured.");
      return streamOpenAICompat({
        url: "https://api.openai.com/v1/chat/completions",
        apiKey: settings.openaiApiKey,
        model: activeModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    case "openrouter":
      if (!settings.openrouterApiKey) throw new Error("OpenRouter API key is not configured.");
      return streamOpenAICompat({
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: settings.openrouterApiKey,
        model: activeModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    case "custom":
      if (!cleanBaseUrl(settings.customOpenAiUrl)) {
        throw new Error("Custom OpenAI-compatible base URL is not configured.");
      }
      return streamOpenAICompat({
        url: `${cleanBaseUrl(settings.customOpenAiUrl)}/v1/chat/completions`,
        apiKey: settings.customOpenAiKey,
        model: activeModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    case "anthropic":
      if (!settings.anthropicApiKey) throw new Error("Anthropic API key is not configured.");
      return streamAnthropic({
        apiKey: settings.anthropicApiKey,
        model: activeModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    case "gemini":
      if (!settings.geminiApiKey) throw new Error("Google Gemini API key is not configured.");
      return streamGemini({
        apiKey: settings.geminiApiKey,
        model: activeModel,
        messages,
        ...toolOptions,
        effort,
        onToken,
        onThought,
        signal,
      });
    default:
      throw new Error(`Unsupported provider: ${activeProvider}`);
  }
}

module.exports = {
  NVIDIA_FREE_TIER_MODELS,
  DISCONTINUED_MODEL_PATTERNS,
  EFFORT_PROFILES,
  cleanBaseUrl,
  normalizeGizmoRole,
  isDiscontinuedModel,
  gizmoHeaders,
  loginGizmo,
  checkGizmoAuth,
  syncKeysToGizmoWeb,
  discoverModels,
  getLocalRuntimeStatus,
  loadGizmoLocalModel,
  chatCompletion,
};
