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

function cleanBaseUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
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
  return /gpt-4|gpt-5|o3|o4|claude-3|claude-sonnet-4|claude-opus-4|gemini|vision|vl|llava|gemma-3|gemma3|pixtral|minicpm|moondream/i.test(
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
  return {
    token: data.token,
    username: data.username || username,
    role: data.role || "user",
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

async function discoverModels(settings) {
  const groups = [];
  const status = {
    gizmo: { online: false, detail: "" },
    ollama: { online: false, detail: "" },
    llama: { online: false, detail: "" },
    lmstudio: { online: false, detail: "" },
    nvidia: { online: Boolean(settings.nvidiaApiKey), detail: settings.nvidiaApiKey ? "Free Tier Ready" : "No key" },
  };
  const customModels = settings.providerModels || {};

  // 1. Gizmo Server (Home GPU + Server Providers)
  const gizmoBase = cleanBaseUrl(settings.gizmoServerUrl);
  if (gizmoBase) {
    const [modelsRes, provRes] = await Promise.all([
      probeJson(`${gizmoBase}/api/models`, { headers: gizmoHeaders(settings) }, 3500),
      probeJson(`${gizmoBase}/api/cli/providers`, { headers: gizmoHeaders(settings) }, 3500),
    ]);
    if (modelsRes.ok && modelsRes.data) {
      status.gizmo = { online: true, detail: gizmoBase };
      const localList = Array.isArray(modelsRes.data.models)
        ? modelsRes.data.models
        : Array.isArray(modelsRes.data)
          ? modelsRes.data
          : [];
      const gizmoModels = [
        { id: "auto", label: "Gizmo Server Auto", provider: "gizmo", vision: true },
        ...localList.slice(0, 30).map((m) => {
          const id = typeof m === "string" ? m : m.id || m.name || String(m);
          return {
            id: `local:${id}`,
            label: `${typeof m === "string" ? m : m.label || m.name || id} (Home GPU)`,
            provider: "gizmo",
            vision: looksVisionCapable(id),
          };
        }),
      ];
      if (provRes.ok && Array.isArray(provRes.data?.providers)) {
        for (const p of provRes.data.providers) {
          for (const m of (p.models || []).slice(0, 20)) {
            const id = typeof m === "string" ? m : m.id;
            const label = typeof m === "string" ? m : m.label || m.id;
            if (!id) continue;
            gizmoModels.push({
              id: `${p.id}:${id}`,
              label: `${label} (${p.label || p.id})`,
              provider: "gizmo",
              vision: looksVisionCapable(id),
            });
          }
        }
      }
      groups.push({ id: "gizmo", label: "Gizmo Server", online: true, models: gizmoModels });
    } else {
      status.gizmo = {
        online: false,
        detail: modelsRes.status === 401 ? "Sign in required" : "Offline",
      };
    }
  }

  // 2. Local Ollama
  const ollamaBase = cleanBaseUrl(settings.ollamaUrl);
  if (ollamaBase) {
    const res = await probeJson(`${ollamaBase}/api/tags`, {}, 2000);
    if (res.ok && Array.isArray(res.data?.models)) {
      status.ollama = { online: true, detail: `${res.data.models.length} models` };
      groups.push({
        id: "ollama",
        label: "Ollama (Local)",
        online: true,
        models: res.data.models.map((m) => ({
          id: m.name,
          label: m.name,
          provider: "ollama",
          vision: looksVisionCapable(m.name),
        })),
      });
    }
  }

  // 3. Local llama-server (llama.cpp)
  const llamaBase = cleanBaseUrl(settings.llamaServerUrl);
  if (llamaBase) {
    const res = await probeJson(`${llamaBase}/v1/models`, {}, 2000);
    if (res.ok && Array.isArray(res.data?.data)) {
      status.llama = { online: true, detail: `${res.data.data.length} loaded` };
      groups.push({
        id: "llama",
        label: "llama.cpp Server (Local)",
        online: true,
        models: res.data.data.map((m) => ({
          id: m.id,
          label: m.id.split(/[\\/]/).pop(),
          provider: "llama",
          vision: looksVisionCapable(m.id),
        })),
      });
    }
  }

  // 4. LM Studio
  const lmsBase = cleanBaseUrl(settings.lmStudioUrl);
  if (lmsBase) {
    const res = await probeJson(`${lmsBase}/v1/models`, {}, 2000);
    if (res.ok && Array.isArray(res.data?.data)) {
      status.lmstudio = { online: true, detail: `${res.data.data.length} loaded` };
      groups.push({
        id: "lmstudio",
        label: "LM Studio (Local)",
        online: true,
        models: res.data.data.map((m) => ({
          id: m.id,
          label: m.id,
          provider: "lmstudio",
          vision: looksVisionCapable(m.id),
        })),
      });
    }
  }

  // 5. NVIDIA NIM Free Tier — ONLY API-key provider with curated pre-loaded models!
  if (settings.nvidiaApiKey) {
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
    groups.push({
      id: "nvidia",
      label: "NVIDIA NIM (Free Tier)",
      online: true,
      models: nimModels,
    });
  }

  // 6. All OTHER API-key providers — strictly use user-entered Model IDs ONLY!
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
    groups.push({
      id: ep.id,
      label: ep.label,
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

  return { groups, status };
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

async function streamOpenAICompat({ url, apiKey, model, messages, effort, onToken, signal }) {
  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;

  const body = {
    model,
    messages: formatOpenAIMessages(messages),
    max_tokens: profile.maxTokens,
    temperature: profile.temperature,
    stream: true,
  };

  const resp = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Model "${model}" failed (HTTP ${resp.status}): ${errText.slice(0, 260)}`);
  }

  const contentType = resp.headers.get("content-type") || "";
  if (!contentType.includes("text/event-stream")) {
    const data = await resp.json();
    const text =
      data?.choices?.[0]?.message?.content ||
      data?.message?.content ||
      data?.response ||
      "";
    if (text && onToken) onToken(text);
    return text;
  }

  let full = "";
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const json = JSON.parse(payload);
        const delta =
          json?.choices?.[0]?.delta?.content ??
          json?.choices?.[0]?.message?.content ??
          json?.delta ??
          json?.token ??
          "";
        if (delta) {
          full += delta;
          if (onToken) onToken(delta);
        }
      } catch {
        // Ignore partial chunk
      }
    }
  }
  return full;
}

async function streamAnthropic({ apiKey, model, messages, effort, onToken, signal }) {
  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;
  const sys = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const convo = messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (m.imageDataUrl) {
        const match = m.imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          return {
            role: m.role,
            content: [
              {
                type: "image",
                source: { type: "base64", media_type: match[1], data: match[2] },
              },
              { type: "text", text: String(m.content || "") },
            ],
          };
        }
      }
      return { role: m.role, content: String(m.content || "") };
    });

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      system: sys || undefined,
      messages: convo,
      max_tokens: profile.maxTokens,
      stream: true,
    }),
    signal,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Anthropic "${model}" HTTP ${resp.status}: ${errText.slice(0, 240)}`);
  }
  let full = "";
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      try {
        const json = JSON.parse(line.slice(5).trim());
        if (json.type === "content_block_delta" && json.delta?.text) {
          full += json.delta.text;
          if (onToken) onToken(json.delta.text);
        }
      } catch {
        // Ignore
      }
    }
  }
  return full;
}

async function streamGemini({ apiKey, model, messages, effort, onToken, signal }) {
  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;
  const sys = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      const parts = [{ text: String(m.content || "") }];
      if (m.imageDataUrl) {
        const match = m.imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
        }
      }
      return { role: m.role === "assistant" ? "model" : "user", parts };
    });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: sys ? { parts: [{ text: sys }] } : undefined,
      contents,
      generationConfig: {
        maxOutputTokens: profile.maxTokens,
        temperature: profile.temperature,
      },
    }),
    signal,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Gemini "${model}" HTTP ${resp.status}: ${errText.slice(0, 240)}`);
  }
  const data = await resp.json();
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || "")
    .join("");
  if (text && onToken) onToken(text);
  return text;
}

async function streamGizmoServer({ settings, model, messages, effort, onToken, signal }) {
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (!base) throw new Error("Gizmo server URL is not configured");
  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;

  let gizmoProvider = "local";
  let gizmoModel = "";
  if (model && model !== "auto" && model.includes(":")) {
    const idx = model.indexOf(":");
    gizmoProvider = model.slice(0, idx);
    gizmoModel = model.slice(idx + 1);
  } else if (model && model !== "auto") {
    gizmoModel = model;
  }

  const resp = await fetch(`${base}/api/raw/chat`, {
    method: "POST",
    headers: gizmoHeaders(settings, { "X-Gizmo-Client": "gizmo-desktop" }),
    body: JSON.stringify({
      provider: gizmoProvider,
      model: gizmoModel || undefined,
      routing: gizmoProvider !== "local" ? "selected-provider" : undefined,
      messages: formatOpenAIMessages(messages),
      max_tokens: profile.maxTokens,
      temperature: profile.temperature,
      effort,
      stream: true,
    }),
    signal,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(
      `Gizmo Server error (HTTP ${resp.status}): ${errText.slice(0, 260)}. Check sign-in or select another provider/local model.`,
    );
  }
  const ct = resp.headers.get("content-type") || "";
  if (!ct.includes("text/event-stream")) {
    const data = await resp.json();
    const text = data.reply || data.content || data?.choices?.[0]?.message?.content || "";
    if (text && onToken) onToken(text);
    return text;
  }
  let full = "";
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const json = JSON.parse(payload);
        const tok =
          json.token ??
          json.delta ??
          json?.choices?.[0]?.delta?.content ??
          json.content ??
          "";
        if (tok) {
          full += tok;
          if (onToken) onToken(tok);
        }
      } catch {
        // Ignore
      }
    }
  }
  return full;
}

async function chatCompletion({
  settings,
  provider,
  model,
  messages,
  effort = "medium",
  onToken,
  signal,
}) {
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
        effort,
        onToken,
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
        effort,
        onToken,
        signal,
      });
    }
    case "ollama":
      return streamOpenAICompat({
        url: `${cleanBaseUrl(settings.ollamaUrl)}/v1/chat/completions`,
        model: activeModel,
        messages,
        effort,
        onToken,
        signal,
      });
    case "llama":
      return streamOpenAICompat({
        url: `${cleanBaseUrl(settings.llamaServerUrl)}/v1/chat/completions`,
        model: activeModel,
        messages,
        effort,
        onToken,
        signal,
      });
    case "lmstudio":
      return streamOpenAICompat({
        url: `${cleanBaseUrl(settings.lmStudioUrl)}/v1/chat/completions`,
        model: activeModel,
        messages,
        effort,
        onToken,
        signal,
      });
    case "openai":
      if (!settings.openaiApiKey) throw new Error("OpenAI API key is not configured.");
      return streamOpenAICompat({
        url: "https://api.openai.com/v1/chat/completions",
        apiKey: settings.openaiApiKey,
        model: activeModel,
        messages,
        effort,
        onToken,
        signal,
      });
    case "openrouter":
      if (!settings.openrouterApiKey) throw new Error("OpenRouter API key is not configured.");
      return streamOpenAICompat({
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: settings.openrouterApiKey,
        model: activeModel,
        messages,
        effort,
        onToken,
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
        effort,
        onToken,
        signal,
      });
    case "anthropic":
      if (!settings.anthropicApiKey) throw new Error("Anthropic API key is not configured.");
      return streamAnthropic({
        apiKey: settings.anthropicApiKey,
        model: activeModel,
        messages,
        effort,
        onToken,
        signal,
      });
    case "gemini":
      if (!settings.geminiApiKey) throw new Error("Google Gemini API key is not configured.");
      return streamGemini({
        apiKey: settings.geminiApiKey,
        model: activeModel,
        messages,
        effort,
        onToken,
        signal,
      });
    default:
      throw new Error(`Unsupported provider: ${activeProvider}`);
  }
}

module.exports = {
  NVIDIA_FREE_TIER_MODELS,
  EFFORT_PROFILES,
  cleanBaseUrl,
  gizmoHeaders,
  loginGizmo,
  syncKeysToGizmoWeb,
  discoverModels,
  chatCompletion,
};
