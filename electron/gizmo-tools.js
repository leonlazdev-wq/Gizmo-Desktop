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

async function webSearch(query, count = 6) {
  const q = String(query || "").trim();
  if (!q) throw new Error("Search query is required");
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
    if (results.length >= Math.min(10, Number(count) || 6)) break;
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
  return { query: q, count: results.length, results };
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

const GIZMO_WEB_TOOL_DEFINITIONS = [
  { name: "web_search", description: "Search the live web and return titles, URLs, and snippets.", params: { query: "search query", count: "number?" } },
  { name: "fetch_url", description: "Fetch readable text from a public URL.", params: { url: "https://..." } },
  { name: "wikipedia", description: "Look up an encyclopedia summary on Wikipedia.", params: { query: "topic" } },
  { name: "weather", description: "Get current weather for a city or location.", params: { location: "city name" } },
  { name: "calculator", description: "Evaluate a math expression accurately.", params: { expression: "math formula" } },
  { name: "unit_convert", description: "Convert units (length, mass, temperature, speed, data).", params: { value: "number", from: "unit", to: "unit" } },
  { name: "current_datetime", description: "Get the current date and time.", params: { timezone: "optional IANA timezone" } },
  { name: "system_stats", description: "Inspect local CPU, RAM, OS, and uptime.", params: {} },
  { name: "memory_save", description: "Save an important user preference or fact to Gizmo Memory.", params: { fact: "string" } },
  { name: "memory_search", description: "Search saved Gizmo memories.", params: { query: "optional search text" } },
  { name: "create_artifact", description: "Create a rich document, report, diagram (mermaid), or code artifact in the Work Canvas.", params: { title: "string", kind: "markdown|code|mermaid|html", content: "string" } },
  { name: "set_goal_plan", description: "Update the live Antigravity/Codex goal & step checklist shown to the user.", params: { title: "goal title", steps: "array of {text, status: pending|in_progress|done}" } },
];

module.exports = {
  MEMORY_FILE,
  GIZMO_WEB_TOOL_DEFINITIONS,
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
};
