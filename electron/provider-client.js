/**
 * Unified provider & model client for Gizmo Desktop.
 * Supports: Gizmo Server (with full local GPU & cloud routing), Ollama,
 * llama.cpp / llama-server, LM Studio, OpenAI, OpenRouter, Anthropic, Gemini,
 * and any custom OpenAI-compatible endpoint.
 */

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

async function probeJson(url, options = {}, timeoutMs = 3500) {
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
  };

  // 1. Gizmo Server
  const gizmoBase = cleanBaseUrl(settings.gizmoServerUrl);
  if (gizmoBase) {
    const [modelsRes, provRes] = await Promise.all([
      probeJson(`${gizmoBase}/api/models`, { headers: gizmoHeaders(settings) }, 4000),
      probeJson(`${gizmoBase}/api/cli/providers`, { headers: gizmoHeaders(settings) }, 4000),
    ]);
    if (modelsRes.ok && modelsRes.data) {
      status.gizmo = { online: true, detail: gizmoBase };
      const localList = Array.isArray(modelsRes.data.models)
        ? modelsRes.data.models
        : Array.isArray(modelsRes.data)
          ? modelsRes.data
          : [];
      const gizmoModels = [
        { id: "auto", label: "Gizmo Auto (Best Available)", provider: "gizmo", vision: true },
        ...localList.slice(0, 30).map((m) => {
          const id = typeof m === "string" ? m : m.id || m.name || String(m);
          return {
            id: `local:${id}`,
            label: `${typeof m === "string" ? m : m.label || m.name || id} (Home GPU)`,
            provider: "gizmo",
            vision: /vl|vision|llava|qwen2\.5-vl|gemma-3|pixtral|minicpm/i.test(id),
          };
        }),
      ];
      if (provRes.ok && Array.isArray(provRes.data?.providers)) {
        for (const p of provRes.data.providers) {
          for (const m of (p.models || []).slice(0, 15)) {
            const id = typeof m === "string" ? m : m.id;
            const label = typeof m === "string" ? m : m.label || m.id;
            if (!id) continue;
            gizmoModels.push({
              id: `${p.id}:${id}`,
              label: `${label} (${p.label || p.id})`,
              provider: "gizmo",
              vision: /gpt-4|gpt-5|claude|gemini|vision|vl|sonnet|opus|pro|flash/i.test(id),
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
      groups.push({
        id: "gizmo",
        label: "Gizmo Server",
        online: false,
        models: [{ id: "auto", label: "Gizmo Auto (Sign in / Start server)", provider: "gizmo", vision: true }],
      });
    }
  }

  // 2. Local Ollama
  const ollamaBase = cleanBaseUrl(settings.ollamaUrl);
  if (ollamaBase) {
    const res = await probeJson(`${ollamaBase}/api/tags`, {}, 2200);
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
          vision: /llava|vision|vl|gemma3|qwen2\.5vl|minicpm|moondream|llama3\.2-vision/i.test(m.name),
        })),
      });
    }
  }

  // 3. Local llama-server (llama.cpp)
  const llamaBase = cleanBaseUrl(settings.llamaServerUrl);
  if (llamaBase) {
    const res = await probeJson(`${llamaBase}/v1/models`, {}, 2200);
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
          vision: /vl|vision|llava|gemma-3|minicpm/i.test(m.id),
        })),
      });
    }
  }

  // 4. LM Studio
  const lmsBase = cleanBaseUrl(settings.lmStudioUrl);
  if (lmsBase) {
    const res = await probeJson(`${lmsBase}/v1/models`, {}, 2200);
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
          vision: /vl|vision|llava|gemma/i.test(m.id),
        })),
      });
    }
  }

  // 5. Direct Cloud API Keys (when configured)
  if (settings.openaiApiKey) {
    groups.push({
      id: "openai",
      label: "OpenAI (Direct Key)",
      online: true,
      models: [
        { id: "gpt-4.1", label: "GPT-4.1", provider: "openai", vision: true },
        { id: "gpt-4.1-mini", label: "GPT-4.1 Mini", provider: "openai", vision: true },
        { id: "o4-mini", label: "o4-mini", provider: "openai", vision: true },
      ],
    });
  }
  if (settings.anthropicApiKey) {
    groups.push({
      id: "anthropic",
      label: "Anthropic (Direct Key)",
      online: true,
      models: [
        { id: "claude-sonnet-4-20250514", label: "Claude Sonnet 4", provider: "anthropic", vision: true },
        { id: "claude-opus-4-20250514", label: "Claude Opus 4", provider: "anthropic", vision: true },
      ],
    });
  }
  if (settings.geminiApiKey) {
    groups.push({
      id: "gemini",
      label: "Google Gemini (Direct Key)",
      online: true,
      models: [
        { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", provider: "gemini", vision: true },
        { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", provider: "gemini", vision: true },
      ],
    });
  }
  if (settings.openrouterApiKey) {
    groups.push({
      id: "openrouter",
      label: "OpenRouter (Direct Key)",
      online: true,
      models: [
        { id: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4 (OR)", provider: "openrouter", vision: true },
        { id: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro (OR)", provider: "openrouter", vision: true },
        { id: "openai/gpt-4.1", label: "GPT-4.1 (OR)", provider: "openrouter", vision: true },
      ],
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
    throw new Error(`Model request failed (HTTP ${resp.status}): ${errText.slice(0, 260)}`);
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
    throw new Error(`Anthropic HTTP ${resp.status}: ${errText.slice(0, 240)}`);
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
    throw new Error(`Gemini HTTP ${resp.status}: ${errText.slice(0, 240)}`);
  }
  const data = await resp.json();
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || "")
    .join("");
  if (text && onToken) onToken(text);
  return text;
}

async function streamGizmoServer({ settings, model, messages, effort, onToken, signal, useWebChat = false }) {
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (!base) throw new Error("Gizmo server URL is not configured");
  const profile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;

  // Determine provider & model for Gizmo's /api/raw/chat
  let gizmoProvider = "local";
  let gizmoModel = "";
  if (model && model !== "auto" && model.includes(":")) {
    const idx = model.indexOf(":");
    gizmoProvider = model.slice(0, idx);
    gizmoModel = model.slice(idx + 1);
  } else if (model && model !== "auto") {
    gizmoModel = model;
  }

  // In Work Mode with web chat enabled, we can stream directly through Gizmo's
  // full /api/chat/stream (giving access to all Gizmo web tools), falling back
  // to /api/raw/chat for structured Code/Skydive loops.
  if (useWebChat && !messages.some((m) => m.imageDataUrl)) {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    const resp = await fetch(`${base}/api/chat/stream`, {
      method: "POST",
      headers: gizmoHeaders(settings),
      body: JSON.stringify({
        message: lastUser?.content || "",
        provider: gizmoProvider === "local" ? undefined : gizmoProvider,
        model: gizmoModel || undefined,
        effort,
        max_tokens: profile.maxTokens,
      }),
      signal,
    });
    if (resp.ok) {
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
            const tok = json.token ?? json.delta ?? json.content ?? "";
            if (tok) {
              full += tok;
              if (onToken) onToken(tok);
            }
          } catch {
            // Ignore
          }
        }
      }
      if (full) return full;
    }
  }

  // Raw chat endpoint (ideal for Code Mode & Skydive agent loops)
  const resp = await fetch(`${base}/api/raw/chat`, {
    method: "POST",
    headers: gizmoHeaders(settings, { "X-Gizmo-Client": "gizmo-cli" }),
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
      `Gizmo Server error (HTTP ${resp.status}): ${errText.slice(0, 260)}. Check server connection or switch to a local model in Settings.`,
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
  useWebChat = false,
}) {
  const activeProvider = provider || settings.activeProvider || "gizmo";
  const activeModel = model || settings.activeModel || "auto";

  switch (activeProvider) {
    case "gizmo":
      return streamGizmoServer({
        settings,
        model: activeModel,
        messages,
        effort,
        onToken,
        signal,
        useWebChat,
      });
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
      return streamAnthropic({
        apiKey: settings.anthropicApiKey,
        model: activeModel,
        messages,
        effort,
        onToken,
        signal,
      });
    case "gemini":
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
  EFFORT_PROFILES,
  cleanBaseUrl,
  gizmoHeaders,
  loginGizmo,
  discoverModels,
  chatCompletion,
};
