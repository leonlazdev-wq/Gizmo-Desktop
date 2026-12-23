/**
 * Full Gizmo utility, research, memory, and artifact tools for Gizmo Desktop.
 * Works completely locally/offline where possible AND syncs with Gizmo Server
 * (/api/memory, /api/tools/catalog) when connected.
 */

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { DATA_DIR } = require("./settings-store");
const { cleanBaseUrl, gizmoHeaders } = require("./provider-client");

const MEMORY_FILE = path.join(DATA_DIR, "memory.json");

function loadLocalMemories(baseDir = DATA_DIR) {
  const file = path.join(baseDir, "memory.json");
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore
  }
  return [];
}

function saveLocalMemories(items, baseDir = DATA_DIR) {
  fs.mkdirSync(baseDir, { recursive: true });
  const file = path.join(baseDir, "memory.json");
  const trimmed = Array.isArray(items) ? items.slice(0, 200) : [];
  fs.writeFileSync(file, JSON.stringify(trimmed, null, 2), "utf8");
  return trimmed;
}

async function addMemory(fact, settings = {}, baseDir = DATA_DIR) {
  const text = String(fact || "").trim();
  if (!text) throw new Error("Memory fact cannot be empty");
  const items = loadLocalMemories(baseDir);
  const entry = {
    id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    createdAt: new Date().toISOString(),
  };
  const updated = saveLocalMemories([entry, ...items], baseDir);

  // Best-effort sync to Gizmo Server /api/memory
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (base && settings.gizmoToken) {
    try {
      await fetch(`${base}/api/memory`, {
        method: "POST",
        headers: gizmoHeaders(settings),
        body: JSON.stringify({ fact: text, text }),
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      // Offline-safe
    }
  }
  return { saved: entry, total: updated.length };
}

function deleteLocalMemory(id, baseDir = DATA_DIR) {
  const items = loadLocalMemories(baseDir).filter((m) => m.id !== id);
  return saveLocalMemories(items, baseDir);
}

async function searchMemory(query = "", settings = {}, baseDir = DATA_DIR) {
  const q = String(query || "").trim().toLowerCase();
  const local = loadLocalMemories(baseDir);
  let remote = [];
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (base && settings.gizmoToken) {
    try {
      const resp = await fetch(`${base}/api/memory`, {
        headers: gizmoHeaders(settings),
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        const data = await resp.json();
        const list = Array.isArray(data) ? data : data.memories || data.items || [];
        remote = list.map((item, idx) => ({
          id: `remote-${idx}`,
          text: typeof item === "string" ? item : item.text || item.fact || JSON.stringify(item),
          source: "gizmo-server",
        }));
      }
    } catch {
      // Offline-safe
    }
  }
  const combined = [
    ...local.map((m) => ({ ...m, source: "local" })),
    ...remote,
  ];
  const filtered = q
    ? combined.filter((m) => String(m.text || "").toLowerCase().includes(q))
    : combined;
  return { query, count: filtered.length, items: filtered.slice(0, 40) };
}

function safeCalculate(expression) {
  const expr = String(expression || "").trim();
  if (!expr) throw new Error("Expression is required");
  if (!/^[0-9+\-*/().,%\s^a-zA-Z_]+$/.test(expr)) {
    throw new Error("Unsupported characters in math expression");
  }
  const normalized = expr
    .replace(/\^/g, "**")
    .replace(/\b(sin|cos|tan|sqrt|abs|round|floor|ceil|log|min|max|pow)\b/g, "Math.$1")
    .replace(/\bpi\b/gi, "Math.PI")
    .replace(/\be\b/g, "Math.E");
  // Block any identifier other than Math.*
  const stripped = normalized.replace(/Math\.[a-zA-Z]+/g, "");
  if (/[a-zA-Z_]/.test(stripped)) {
    throw new Error("Only standard math operators and functions are allowed");
  }
  const value = Function(`"use strict"; return (${normalized});`)();
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("Expression did not evaluate to a finite number");
  }
  return { expression: expr, result: value };
}

const UNIT_FACTORS = {
  // Length (meters)
  m: ["length", 1], meter: ["length", 1], meters: ["length", 1],
  km: ["length", 1000], cm: ["length", 0.01], mm: ["length", 0.001],
  mi: ["length", 1609.344], mile: ["length", 1609.344], miles: ["length", 1609.344],
  ft: ["length", 0.3048], feet: ["length", 0.3048], in: ["length", 0.0254], inch: ["length", 0.0254],
  // Mass (grams)
  g: ["mass", 1], kg: ["mass", 1000], mg: ["mass", 0.001],
  lb: ["mass", 453.59237], lbs: ["mass", 453.59237], oz: ["mass", 28.349523125],
  // Data (bytes)
  b: ["data", 1], kb: ["data", 1024], mb: ["data", 1024 ** 2], gb: ["data", 1024 ** 3], tb: ["data", 1024 ** 4],
  // Speed (m/s)
  "m/s": ["speed", 1], "km/h": ["speed", 1 / 3.6], kph: ["speed", 1 / 3.6], mph: ["speed", 0.44704],
};

function convertUnits(value, from, to) {
  const num = Number(value);
  if (!Number.isFinite(num)) throw new Error("Invalid numeric value");
  const f = String(from || "").trim().toLowerCase();
  const t = String(to || "").trim().toLowerCase();
  if (["c", "celsius", "f", "fahrenheit", "k", "kelvin"].includes(f)) {
    let c = f.startsWith("f") ? ((num - 32) * 5) / 9 : f.startsWith("k") ? num - 273.15 : num;
    const out = t.startsWith("f") ? (c * 9) / 5 + 32 : t.startsWith("k") ? c + 273.15 : c;
    return { value: num, from: f, to: t, result: Number(out.toFixed(4)) };
  }
  const src = UNIT_FACTORS[f];
  const dst = UNIT_FACTORS[t];
  if (!src || !dst || src[0] !== dst[0]) {
    throw new Error(`Cannot convert ${from} to ${to}`);
  }
  const result = (num * src[1]) / dst[1];
  return { value: num, from: f, to: t, result: Number(result.toFixed(6)) };
}

function getDateTime(timezone = "") {
  const now = new Date();
  const tz = String(timezone || "").trim() || Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      dateStyle: "full",
      timeStyle: "long",
    }).format(now);
    return { iso: now.toISOString(), timezone: tz, formatted };
  } catch {
    return { iso: now.toISOString(), timezone: "UTC", formatted: now.toUTCString() };
  }
}

function getSystemStats() {
  const totalMemGb = +(os.totalmem() / 1024 ** 3).toFixed(2);
  const freeMemGb = +(os.freemem() / 1024 ** 3).toFixed(2);
  return {
    platform: process.platform,
    release: os.release(),
    arch: os.arch(),
    cpus: os.cpus()?.length || 0,
    cpuModel: os.cpus()?.[0]?.model || "Unknown",
    memoryTotalGB: totalMemGb,
    memoryFreeGB: freeMemGb,
    memoryUsedGB: +(totalMemGb - freeMemGb).toFixed(2),
    uptimeHours: +(os.uptime() / 3600).toFixed(1),
    hostname: os.hostname(),
  };
}

async function webSearch(query, count = 6, settings = {}) {
  const q = String(query || "").trim();
  if (!q) throw new Error("Search query is required");
  const limit = Math.max(1, Math.min(10, Math.floor(Number(count) || 6)));
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (base && settings.gizmoToken) {
    let response;
    try {
      response = await fetch(`${base}/api/search/web`, {
        method: "POST",
        headers: gizmoHeaders(settings),
        body: JSON.stringify({ query: q }),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      // The public search fallback remains available when the server is offline.
    }
    if (response && response.status !== 404) {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || `Gizmo search returned HTTP ${response.status}.`);
      }
      if (!Array.isArray(data.results)) throw new Error("Gizmo returned an invalid search response.");
      const results = data.results.slice(0, limit);
      return { query: q, count: results.length, results, source: "gizmo-server" };
    }
  }
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
  const resp = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 GizmoDesktop/1.0" },
    signal: AbortSignal.timeout(10000),
  });
  const html = await resp.text();
  const results = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippets = [...html.matchAll(snippetRe)].map((m) =>
    m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
  );
  let idx = 0;
  for (const match of html.matchAll(re)) {
    if (results.length >= limit) break;
    let href = match[1].replace(/&amp;/g, "&");
    const uddg = href.match(/[?&]uddg=([^&]+)/);
    if (uddg) {
      try {
        href = decodeURIComponent(uddg[1]);
      } catch {
        // Keep raw
      }
    }
    const title = match[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (href.startsWith("http")) {
      results.push({ title, url: href, snippet: snippets[idx] || "" });
    }
    idx++;
  }
  return { query: q, count: results.length, results, source: "duckduckgo" };
}

async function wikipediaLookup(query) {
  const q = String(query || "").trim();
  if (!q) throw new Error("Wikipedia query is required");
  const resp = await fetch(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/\s+/g, "_"))}`,
    { headers: { "User-Agent": "GizmoDesktop/1.0" }, signal: AbortSignal.timeout(8000) },
  );
  if (!resp.ok) throw new Error(`Wikipedia returned HTTP ${resp.status}`);
  const data = await resp.json();
  return {
    title: data.title,
    description: data.description || "",
    extract: String(data.extract || "").slice(0, 3000),
    url: data.content_urls?.desktop?.page || "",
  };
}

async function weatherLookup(location) {
  const loc = String(location || "").trim();
  if (!loc) throw new Error("Location is required");
  const resp = await fetch(`https://wttr.in/${encodeURIComponent(loc)}?format=j1`, {
    headers: { "User-Agent": "GizmoDesktop/1.0" },
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) throw new Error(`Weather API returned HTTP ${resp.status}`);
  const data = await resp.json();
  const cur = data?.current_condition?.[0] || {};
  return {
    location: loc,
    tempC: cur.temp_C,
    feelsLikeC: cur.FeelsLikeC,
    condition: cur.weatherDesc?.[0]?.value || "",
    humidity: cur.humidity,
    windKmph: cur.windspeedKmph,
  };
}

function buildSimpleDiff(before, after, filePath = "") {
  const a = String(before || "").split(/\r?\n/);
  const b = String(after || "").split(/\r?\n/);
  const lines = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const max = Math.max(a.length, b.length);
  let changes = 0;
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) continue;
    if (a[i] !== undefined) {
      lines.push(`- ${a[i]}`);
      changes++;
    }
    if (b[i] !== undefined) {
      lines.push(`+ ${b[i]}`);
      changes++;
    }
    if (lines.length > 140) {
      lines.push("... (diff truncated)");
      break;
    }
  }
  return { diff: lines.join("\n"), changes };
}

function isLocalhostUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    const host = parsed.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local")
    );
  } catch {
    return false;
  }
}

function normalizeHttpUrl(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (/^https?:\/\//i.test(text)) return text;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(text)) return `https://${text}`;
  return "";
}

function stripHtmlToText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchPageSummary(url, maxChars = 10000) {
  const target = normalizeHttpUrl(url);
  if (!target) throw new Error(`Invalid URL: ${url}`);
  const resp = await fetch(target, {
    headers: { "User-Agent": "Mozilla/5.0 GizmoDesktop/1.0" },
    redirect: "follow",
    signal: AbortSignal.timeout(12000),
  });
  const html = await resp.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripHtmlToText(titleMatch[1]).slice(0, 200) : "";
  const text = stripHtmlToText(html).slice(0, maxChars);
  return {
    url: resp.url || target,
    status: resp.status,
    ok: resp.ok,
    title,
    text,
    truncated: text.length >= maxChars,
  };
}

function getElectronBrowserWindow() {
  try {
    const electron = require("electron");
    if (electron && typeof electron.BrowserWindow === "function") {
      return electron.BrowserWindow;
    }
  } catch {
    // Plain Node.js runtime (e.g. unit tests)
  }
  return null;
}

async function runOffscreenBrowserInspect({
  url,
  instructions = "",
  checkConsole = true,
  timeoutMs = 15000,
  BrowserWindowCtor = null,
}) {
  const BW = BrowserWindowCtor || getElectronBrowserWindow();
  if (!BW) return null;

  const target = normalizeHttpUrl(url);
  if (!target) throw new Error(`Invalid URL for browser test: ${url}`);

  let win = null;
  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];

  try {
    win = new BW({
      show: false,
      width: 1280,
      height: 820,
      backgroundColor: "#ffffff",
      webPreferences: {
        offscreen: true,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });

    if (checkConsole) {
      win.webContents.on("console-message", (_evt, level, message, line, sourceId) => {
        const msg = String(message || "").slice(0, 400);
        const loc = sourceId ? `${path.basename(String(sourceId))}:${line || 0}` : "";
        if (level >= 3) {
          consoleErrors.push(loc ? `[${loc}] ${msg}` : msg);
        } else if (level === 2 && consoleWarnings.length < 15) {
          consoleWarnings.push(loc ? `[${loc}] ${msg}` : msg);
        }
      });
      win.webContents.on("render-process-gone", (_evt, details) => {
        pageErrors.push(`Renderer gone: ${details?.reason || "unknown"}`);
      });
      win.webContents.on("did-fail-load", (_evt, errorCode, errorDescription, validatedURL, isMainFrame) => {
        if (isMainFrame) {
          pageErrors.push(`Load failed (${errorCode}): ${errorDescription} at ${validatedURL}`);
        }
      });
    }

    let loadTimer;
    try {
      await Promise.race([
        win.loadURL(target),
        new Promise((_, reject) => {
          loadTimer = setTimeout(() => reject(new Error(`Timed out loading ${target} after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(loadTimer);
    }

    // Let hydration / async renders settle briefly
    await new Promise((r) => setTimeout(r, 600));

    let domInfo = {};
    try {
      domInfo = await win.webContents.executeJavaScript(`
        (() => {
          const text = (document.body?.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 8000);
          const links = Array.from(document.querySelectorAll("a[href]")).slice(0, 20).map(a => ({
            text: (a.innerText || "").trim().slice(0, 80),
            href: a.href,
          }));
          const buttons = Array.from(document.querySelectorAll("button, [role='button']")).slice(0, 20).map(b =>
            (b.innerText || b.getAttribute("aria-label") || "").trim().slice(0, 60)
          ).filter(Boolean);
          const inputs = Array.from(document.querySelectorAll("input, textarea, select")).slice(0, 15).map(el => ({
            tag: el.tagName.toLowerCase(),
            type: el.getAttribute("type") || "",
            name: el.getAttribute("name") || el.getAttribute("placeholder") || el.getAttribute("aria-label") || "",
          }));
          const headings = Array.from(document.querySelectorAll("h1, h2, h3")).slice(0, 12).map(h =>
            (h.innerText || "").trim().slice(0, 120)
          ).filter(Boolean);
          return {
            title: document.title || "",
            finalUrl: location.href,
            text,
            headings,
            links,
            buttons,
            inputs,
          };
        })()
      `);
    } catch (err) {
      pageErrors.push(`DOM inspection failed: ${err.message}`);
    }

    let screenshot = null;
    try {
      const img = await win.webContents.capturePage();
      if (img && !img.isEmpty()) {
        screenshot = img.resize({ width: 1024 }).toDataURL();
      }
    } catch {
      // Headless environments without compositor may fail capturePage
    }

    return {
      engine: "electron-offscreen",
      url: domInfo.finalUrl || target,
      title: domInfo.title || win.getTitle?.() || "",
      instructions: String(instructions || ""),
      visibleText: domInfo.text || "",
      headings: domInfo.headings || [],
      buttons: domInfo.buttons || [],
      inputs: domInfo.inputs || [],
      links: domInfo.links || [],
      consoleErrors: [...pageErrors, ...consoleErrors].slice(0, 30),
      consoleWarnings: consoleWarnings.slice(0, 15),
      screenshot,
    };
  } finally {
    if (win && !win.isDestroyed()) {
      try {
        win.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

async function tryGizmoServerBrowserTask({ task, url = "", speed = "fast", settings = {} }) {
  const base = cleanBaseUrl(settings.gizmoServerUrl);
  if (!base || !settings.gizmoToken) return null;
  try {
    const speedPrefix =
      speed === "human"
        ? "Type slowly like a human with natural pauses. "
        : "Go as fast as you can with no pauses. ";
    const fullTask = `${speedPrefix}${url ? `Open ${url}. ` : ""}${String(task || "")}`.trim();

    // Ensure browser session is started if needed (best effort)
    try {
      const statusResp = await fetch(`${base}/api/agentic/v3/status`, {
        headers: gizmoHeaders(settings),
        signal: AbortSignal.timeout(4000),
      });
      if (statusResp.ok) {
        const st = await statusResp.json().catch(() => ({}));
        if (!st.running && !st.active) {
          await fetch(`${base}/api/agentic/v3/start`, {
            method: "POST",
            headers: gizmoHeaders(settings),
            body: JSON.stringify({ url: url || undefined }),
            signal: AbortSignal.timeout(8000),
          });
        }
      }
    } catch {
      // Proceed to task call
    }

    const resp = await fetch(`${base}/api/agentic/v3/task`, {
      method: "POST",
      headers: gizmoHeaders(settings),
      body: JSON.stringify({ task: fullTask }),
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => ({}));
    return {
      engine: "gizmo-server-agentic-v3",
      ok: true,
      url: data.url || url || "",
      summary: data.summary || data.message || data.status || "Browser agent task submitted to Gizmo Server.",
      screenshot: data.screenshot || data.frame || null,
      consoleErrors: Array.isArray(data.consoleErrors) ? data.consoleErrors : [],
      raw: data,
    };
  } catch {
    return null;
  }
}

async function browserTestFeature(params = {}, { settings = {}, onEvent, BrowserWindowCtor } = {}) {
  const rawUrl = String(params.url || "").trim();
  const targetUrl = normalizeHttpUrl(rawUrl) || rawUrl;
  const instructions = String(params.instructions || "").trim();
  const checkConsole = params.check_console !== false;
  const taskLabel = instructions || `Test feature at ${targetUrl}`;

  onEvent?.({
    type: "browser_activated",
    tool: "browser_test_feature",
    url: targetUrl,
    task: taskLabel,
    status: "running",
  });

  if (!targetUrl) {
    const error = "browser_test_feature requires a valid url (e.g. http://localhost:3000 or https://example.com)";
    onEvent?.({
      type: "browser_update",
      tool: "browser_test_feature",
      status: "error",
      url: "",
      summary: error,
      consoleErrors: [error],
    });
    throw new Error(error);
  }

  try {
    const preferLocal = isLocalhostUrl(targetUrl);
    if (!preferLocal) {
      const serverRes = await tryGizmoServerBrowserTask({
        task: `Test this page and report console errors or broken UI. ${instructions}`.trim(),
        url: targetUrl,
        speed: "fast",
        settings,
      });
      if (serverRes) {
        onEvent?.({
          type: "browser_update",
          tool: "browser_test_feature",
          status: "done",
          url: serverRes.url || targetUrl,
          screenshot: serverRes.screenshot || null,
          summary: serverRes.summary,
          consoleErrors: serverRes.consoleErrors,
        });
        return serverRes;
      }
    }

    const offscreen = await runOffscreenBrowserInspect({
      url: targetUrl,
      instructions,
      checkConsole,
      BrowserWindowCtor,
    });
    if (offscreen) {
      const summary = offscreen.consoleErrors.length
        ? `Loaded "${offscreen.title || targetUrl}" with ${offscreen.consoleErrors.length} console/load error(s).`
        : `Loaded "${offscreen.title || targetUrl}" cleanly (0 console errors).`;
      onEvent?.({
        type: "browser_update",
        tool: "browser_test_feature",
        status: "done",
        url: offscreen.url,
        title: offscreen.title,
        screenshot: offscreen.screenshot,
        summary,
        consoleErrors: offscreen.consoleErrors,
      });
      return {
        engine: offscreen.engine,
        url: offscreen.url,
        title: offscreen.title,
        summary,
        instructions: offscreen.instructions,
        headings: offscreen.headings,
        buttons: offscreen.buttons,
        inputs: offscreen.inputs,
        links: offscreen.links.slice(0, 12),
        visibleText: offscreen.visibleText.slice(0, 5000),
        consoleErrors: offscreen.consoleErrors,
        consoleWarnings: offscreen.consoleWarnings,
        hasScreenshot: Boolean(offscreen.screenshot),
      };
    }

    // Pure HTTP fallback (e.g. non-Electron runtime / unit tests)
    const page = await fetchPageSummary(targetUrl, 8000);
    const summary = `HTTP ${page.status} for "${page.title || targetUrl}" (offscreen Chromium unavailable in this runtime; used HTTP inspection).`;
    onEvent?.({
      type: "browser_update",
      tool: "browser_test_feature",
      status: page.ok ? "done" : "error",
      url: page.url,
      title: page.title,
      screenshot: null,
      summary,
      consoleErrors: page.ok ? [] : [`HTTP ${page.status}`],
    });
    return {
      engine: "http-fallback",
      url: page.url,
      status: page.status,
      ok: page.ok,
      title: page.title,
      summary,
      visibleText: page.text,
      consoleErrors: page.ok ? [] : [`HTTP ${page.status}`],
      hasScreenshot: false,
    };
  } catch (err) {
    onEvent?.({
      type: "browser_update",
      tool: "browser_test_feature",
      status: "error",
      url: targetUrl,
      screenshot: null,
      summary: err.message,
      consoleErrors: [err.message],
    });
    throw err;
  }
}

async function browserResearch(params = {}, { settings = {}, onEvent, BrowserWindowCtor } = {}) {
  const input = String(params.query_or_url || params.url || params.query || "").trim();
  const goal = String(params.goal || "").trim();
  const maybeUrl = normalizeHttpUrl(input);

  onEvent?.({
    type: "browser_activated",
    tool: "browser_research",
    url: maybeUrl || "",
    task: goal || `Research: ${input}`,
    status: "running",
  });

  if (!input) {
    const error = "browser_research requires query_or_url";
    onEvent?.({
      type: "browser_update",
      tool: "browser_research",
      status: "error",
      url: "",
      summary: error,
      consoleErrors: [error],
    });
    throw new Error(error);
  }

  try {
    if (maybeUrl) {
      const offscreen = !isLocalhostUrl(maybeUrl)
        ? null
        : await runOffscreenBrowserInspect({
            url: maybeUrl,
            instructions: goal,
            checkConsole: false,
            BrowserWindowCtor,
          });
      if (offscreen) {
        const summary = `Inspected "${offscreen.title || maybeUrl}" for research.`;
        onEvent?.({
          type: "browser_update",
          tool: "browser_research",
          status: "done",
          url: offscreen.url,
          title: offscreen.title,
          screenshot: offscreen.screenshot,
          summary,
          consoleErrors: offscreen.consoleErrors,
        });
        return {
          mode: "url",
          engine: offscreen.engine,
          url: offscreen.url,
          title: offscreen.title,
          goal,
          headings: offscreen.headings,
          extract: offscreen.visibleText.slice(0, 8000),
          links: offscreen.links.slice(0, 12),
        };
      }

      const page = await fetchPageSummary(maybeUrl, 10000);
      const summary = `Fetched "${page.title || page.url}" (HTTP ${page.status}).`;
      onEvent?.({
        type: "browser_update",
        tool: "browser_research",
        status: page.ok ? "done" : "error",
        url: page.url,
        title: page.title,
        screenshot: null,
        summary,
        consoleErrors: page.ok ? [] : [`HTTP ${page.status}`],
      });
      return {
        mode: "url",
        engine: "http-text",
        url: page.url,
        status: page.status,
        title: page.title,
        goal,
        extract: page.text,
      };
    }

    // Search query -> webSearch + fetch top 2 pages cleanly
    const searchRes = await webSearch(input, 6, settings);
    const sources = [];
    for (const item of (searchRes.results || []).slice(0, 2)) {
      try {
        const page = await fetchPageSummary(item.url, 3500);
        sources.push({
          title: item.title || page.title,
          url: page.url || item.url,
          snippet: item.snippet,
          extract: page.text,
        });
      } catch {
        sources.push({
          title: item.title,
          url: item.url,
          snippet: item.snippet,
          extract: "",
        });
      }
    }

    const summary = `Found ${searchRes.count} web result(s) for "${input}" and extracted ${sources.length} source page(s).`;
    onEvent?.({
      type: "browser_update",
      tool: "browser_research",
      status: "done",
      url: sources[0]?.url || "",
      screenshot: null,
      summary,
      consoleErrors: [],
    });
    return {
      mode: "search",
      engine: "web-search+http",
      query: input,
      goal,
      count: searchRes.count,
      results: searchRes.results,
      extractedSources: sources,
    };
  } catch (err) {
    onEvent?.({
      type: "browser_update",
      tool: "browser_research",
      status: "error",
      url: maybeUrl || "",
      screenshot: null,
      summary: err.message,
      consoleErrors: [err.message],
    });
    throw err;
  }
}

async function agentBrowserRun(params = {}, { settings = {}, onEvent, BrowserWindowCtor } = {}) {
  const task = String(params.task || "").trim();
  const rawUrl = String(params.url || "").trim();
  const targetUrl = normalizeHttpUrl(rawUrl) || rawUrl;
  const speed = params.speed === "human" ? "human" : "fast";

  onEvent?.({
    type: "browser_activated",
    tool: "agent_browser_run",
    url: targetUrl,
    task: task || `Run browser task on ${targetUrl}`,
    status: "running",
  });

  if (!task) {
    const error = "agent_browser_run requires a task description";
    onEvent?.({
      type: "browser_update",
      tool: "agent_browser_run",
      status: "error",
      url: targetUrl,
      summary: error,
      consoleErrors: [error],
    });
    throw new Error(error);
  }

  try {
    const preferLocal = targetUrl && isLocalhostUrl(targetUrl);
    if (!preferLocal) {
      const serverRes = await tryGizmoServerBrowserTask({ task, url: targetUrl, speed, settings });
      if (serverRes) {
        onEvent?.({
          type: "browser_update",
          tool: "agent_browser_run",
          status: "done",
          url: serverRes.url || targetUrl,
          screenshot: serverRes.screenshot || null,
          summary: serverRes.summary,
          consoleErrors: serverRes.consoleErrors,
        });
        return serverRes;
      }
    }

    if (targetUrl) {
      const offscreen = await runOffscreenBrowserInspect({
        url: targetUrl,
        instructions: task,
        checkConsole: true,
        BrowserWindowCtor,
      });
      if (offscreen) {
        const summary = `Browser server offline/local target: captured "${offscreen.title || targetUrl}" (${offscreen.consoleErrors.length} error(s)).`;
        onEvent?.({
          type: "browser_update",
          tool: "agent_browser_run",
          status: "done",
          url: offscreen.url,
          title: offscreen.title,
          screenshot: offscreen.screenshot,
          summary,
          consoleErrors: offscreen.consoleErrors,
        });
        return {
          engine: offscreen.engine,
          note: "Gizmo remote browser agent was unavailable or URL is local; performed offscreen browser capture.",
          url: offscreen.url,
          title: offscreen.title,
          summary,
          headings: offscreen.headings,
          buttons: offscreen.buttons,
          inputs: offscreen.inputs,
          links: offscreen.links.slice(0, 12),
          visibleText: offscreen.visibleText.slice(0, 5000),
          consoleErrors: offscreen.consoleErrors,
          hasScreenshot: Boolean(offscreen.screenshot),
        };
      }
      const page = await fetchPageSummary(targetUrl, 8000);
      const summary = `Remote browser agent unavailable; fetched "${page.title || page.url}" (HTTP ${page.status}).`;
      onEvent?.({
        type: "browser_update",
        tool: "agent_browser_run",
        status: page.ok ? "done" : "error",
        url: page.url,
        title: page.title,
        screenshot: null,
        summary,
        consoleErrors: page.ok ? [] : [`HTTP ${page.status}`],
      });
      return {
        engine: "http-fallback",
        url: page.url,
        status: page.status,
        title: page.title,
        summary,
        visibleText: page.text,
      };
    }

    // No URL and no remote server -> fall back to web search research
    const research = await webSearch(task, 6, settings);
    const summary = `Remote browser agent unavailable; ran live web search (${research.count} results).`;
    onEvent?.({
      type: "browser_update",
      tool: "agent_browser_run",
      status: "done",
      url: research.results?.[0]?.url || "",
      screenshot: null,
      summary,
      consoleErrors: [],
    });
    return {
      engine: "web-search-fallback",
      summary,
      ...research,
    };
  } catch (err) {
    onEvent?.({
      type: "browser_update",
      tool: "agent_browser_run",
      status: "error",
      url: targetUrl,
      screenshot: null,
      summary: err.message,
      consoleErrors: [err.message],
    });
    throw err;
  }
}

const BROWSER_TOOL_DEFINITIONS = [
  {
    name: "browser_test_feature",
    category: "browser",
    mutates: false,
    description:
      "Open a live web app or localhost:PORT URL in a real browser to verify UI features, capture visible DOM/text, console errors, and a screenshot. Automatically activates Agent Mode.",
    whenToUse: "Use after building/updating web UI or when asked to test a live feature or localhost app.",
    params: {
      url: "http://localhost:PORT or https://... URL",
      instructions: "optional feature checks to focus on",
      check_console: "boolean? (default true)",
    },
  },
  {
    name: "browser_research",
    category: "browser",
    mutates: false,
    description:
      "Run live web research for a query or read a URL and extract structured findings. Automatically activates Agent Mode.",
    whenToUse: "Use for deeper research tasks, reading docs, or comparing live web sources.",
    params: {
      query_or_url: "search query or http(s) URL",
      goal: "optional research objective",
    },
  },
  {
    name: "agent_browser_run",
    category: "browser",
    mutates: true,
    description:
      "Run an autonomous browser agent task (navigate, inspect, interact). Automatically activates Agent Mode in the live Browser inspector.",
    whenToUse: "Use for multi-step web workflows, form flows, or live browser verification.",
    params: {
      task: "clear browser task description",
      url: "optional starting URL",
      speed: "fast|human? (default fast)",
    },
  },
];

const SKYDIVE_TOOL_DEFINITIONS = [
  {
    name: "skydive_run",
    category: "skydive",
    mutates: true,
    description:
      "Start a real-time visual desktop control run ('Hey Gizmo' Skydive) that can inspect the screen, click/type/draw, open websites in browser tabs, search the web, and navigate browser pages.",
    whenToUse: "Use ONLY when Skydive is enabled or the user asks you to control their desktop screen directly.",
    params: {
      goal: "clear desktop goal",
      execution_mode: "act? (Skydive uses one unified action-and-drawing mode)",
      typing_speed: "fast|human? (default fast)",
    },
  },
  {
    name: "skydive_screenshot",
    category: "skydive",
    mutates: false,
    description: "Capture a live screenshot of the user's desktop screen for visual inspection.",
    whenToUse: "Use when Skydive is enabled and you need to look at the current desktop screen.",
    params: {},
  },
];

const GIZMO_WEB_TOOL_DEFINITIONS = [
  { name: "web_search", category: "web", description: "Search the live web and return titles, URLs, and snippets.", params: { query: "search query", count: "number?" } },
  { name: "fetch_url", category: "web", description: "Fetch readable text from a public URL.", params: { url: "https://..." } },
  { name: "wikipedia", category: "web", description: "Look up an encyclopedia summary on Wikipedia.", params: { query: "topic" } },
  { name: "weather", category: "utility", description: "Get current weather for a city or location.", params: { location: "city name" } },
  { name: "calculator", category: "utility", description: "Evaluate a math expression accurately.", params: { expression: "math formula" } },
  { name: "unit_convert", category: "utility", description: "Convert units (length, mass, temperature, speed, data).", params: { value: "number", from: "unit", to: "unit" } },
  { name: "current_datetime", category: "utility", description: "Get the current date and time.", params: { timezone: "optional IANA timezone" } },
  { name: "system_stats", category: "utility", description: "Inspect local CPU, RAM, OS, and uptime.", params: {} },
  { name: "memory_save", category: "memory", description: "Save an important user preference or fact to Gizmo Memory.", params: { fact: "string" } },
  { name: "memory_search", category: "memory", description: "Search saved Gizmo memories.", params: { query: "optional search text" } },
  { name: "create_artifact", category: "artifact", description: "Create a rich document, report, diagram (mermaid), or code artifact in the Work Canvas.", params: { title: "string", kind: "markdown|code|mermaid|html", content: "string" } },
  { name: "set_goal_plan", category: "planning", description: "Update the live Antigravity/Codex goal & step checklist shown to the user.", params: { title: "goal title", steps: "array of {text, status: pending|in_progress|done}" } },
];

module.exports = {
  MEMORY_FILE,
  GIZMO_WEB_TOOL_DEFINITIONS,
  BROWSER_TOOL_DEFINITIONS,
  SKYDIVE_TOOL_DEFINITIONS,
  loadLocalMemories,
  saveLocalMemories,
  addMemory,
  deleteLocalMemory,
  searchMemory,
  safeCalculate,
  convertUnits,
  getDateTime,
  getSystemStats,
  webSearch,
  wikipediaLookup,
  weatherLookup,
  buildSimpleDiff,
  isLocalhostUrl,
  fetchPageSummary,
  browserTestFeature,
  browserResearch,
  agentBrowserRun,
};
