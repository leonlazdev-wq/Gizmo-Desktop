const fs = require("node:fs");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".venv",
  "venv",
  "__pycache__",
  "dist",
  "build",
  ".next",
  "target",
  ".cache",
]);

function resolveWorkspacePath(workspaceRoot, targetPath = ".") {
  if (!workspaceRoot) {
    throw new Error("No workspace folder selected. Open a folder in Code Mode first.");
  }
  const root = path.resolve(workspaceRoot);
  const resolved = path.resolve(root, String(targetPath || "."));
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`Path escapes workspace root: ${targetPath}`);
  }
  return resolved;
}

function listFiles(workspaceRoot, relDir = ".", maxEntries = 250) {
  const base = resolveWorkspacePath(workspaceRoot, relDir);
  const root = path.resolve(workspaceRoot);
  const items = [];

  function walk(dir, depth) {
    if (items.length >= maxEntries || depth > 5) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      if (items.length >= maxEntries) break;
      if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        items.push({ path: rel, name: entry.name, type: "dir", depth });
        if (depth < 4) walk(full, depth + 1);
      } else {
        let size = 0;
        try {
          size = fs.statSync(full).size;
        } catch {
          size = 0;
        }
        items.push({ path: rel, name: entry.name, type: "file", size, depth });
      }
    }
  }

  walk(base, 0);
  return { root, entries: items, truncated: items.length >= maxEntries };
}

function readFile(workspaceRoot, relPath, startLine = 1, endLine = 400) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`File not found: ${relPath}`);
  }
  const raw = fs.readFileSync(full, "utf8");
  const lines = raw.split(/\r?\n/);
  const s = Math.max(1, Number(startLine) || 1);
  const e = Math.min(lines.length, Number(endLine) || s + 399);
  const slice = lines.slice(s - 1, e).join("\n");
  return {
    path: relPath,
    totalLines: lines.length,
    startLine: s,
    endLine: e,
    content: slice.slice(0, 40000),
  };
}

const { buildSimpleDiff } = require("./gizmo-tools");
const _fileBackups = new Map();

function writeFile(workspaceRoot, relPath, content) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  const existed = fs.existsSync(full);
  const previous = existed ? fs.readFileSync(full, "utf8") : "";
  _fileBackups.set(full, { existed, content: previous });
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const text = String(content ?? "");
  fs.writeFileSync(full, text, "utf8");
  const { diff, changes } = buildSimpleDiff(previous, text, relPath);
  return {
    path: relPath,
    bytes: Buffer.byteLength(text, "utf8"),
    canRevert: true,
    changes,
    diff,
  };
}

function editFile(workspaceRoot, relPath, target, replacement) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`File not found: ${relPath}`);
  }
  const existing = fs.readFileSync(full, "utf8");
  const needle = String(target ?? "");
  if (!needle) throw new Error("edit_file requires a non-empty target string");
  if (!existing.includes(needle)) {
    throw new Error(`Target snippet not found in ${relPath}`);
  }
  _fileBackups.set(full, { existed: true, content: existing });
  const updated = existing.replace(needle, String(replacement ?? ""));
  fs.writeFileSync(full, updated, "utf8");
  const { diff, changes } = buildSimpleDiff(existing, updated, relPath);
  return { path: relPath, replaced: true, canRevert: true, changes, diff };
}

function revertFile(workspaceRoot, relPath) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  const snap = _fileBackups.get(full);
  if (!snap) {
    throw new Error(`No recent edit backup found for ${relPath}`);
  }
  if (snap.existed) {
    fs.writeFileSync(full, snap.content, "utf8");
  } else if (fs.existsSync(full)) {
    fs.unlinkSync(full);
  }
  _fileBackups.delete(full);
  return { path: relPath, reverted: true };
}

function searchCode(workspaceRoot, query, maxMatches = 60) {
  const root = path.resolve(workspaceRoot);
  const q = String(query || "").trim();
  if (!q) throw new Error("search_code requires a query");
  const lower = q.toLowerCase();
  const matches = [];

  function walk(dir, depth) {
    if (matches.length >= maxMatches || depth > 6) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (matches.length >= maxMatches) break;
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) walk(path.join(dir, entry.name), depth + 1);
        continue;
      }
      const full = path.join(dir, entry.name);
      try {
        const st = fs.statSync(full);
        if (st.size > 512 * 1024) continue;
        const text = fs.readFileSync(full, "utf8");
        if (text.includes("\u0000")) continue;
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(lower)) {
            matches.push({
              path: path.relative(root, full).replace(/\\/g, "/"),
              line: i + 1,
              text: lines[i].trim().slice(0, 220),
            });
            if (matches.length >= maxMatches) break;
          }
        }
      } catch {
        // Skip unreadable/binary
      }
    }
  }

  walk(root, 0);
  return { query: q, matches };
}

function runCommand(workspaceRoot, command, timeoutMs = 30000) {
  const cwd = workspaceRoot ? path.resolve(workspaceRoot) : process.cwd();
  const isWin = process.platform === "win32";
  const shell = isWin ? process.env.COMSPEC || "cmd.exe" : "/bin/bash";
  const args = isWin ? ["/d", "/s", "/c", command] : ["-lc", command];

  return new Promise((resolve) => {
    const child = spawn(shell, args, { cwd, env: process.env });
    let stdout = "";
    let stderr = "";
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // Ignore
      }
    }, Math.min(120000, Math.max(1000, Number(timeoutMs) || 30000)));

    child.stdout.on("data", (d) => {
      if (stdout.length < 32000) stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d) => {
      if (stderr.length < 16000) stderr += d.toString("utf8");
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0 && !killed,
        exitCode: code,
        timedOut: killed,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
      });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({
        ok: false,
        exitCode: -1,
        stdout,
        stderr: err.message,
      });
    });
  });
}

function gitInfo(workspaceRoot) {
  if (!workspaceRoot) return Promise.resolve({ isRepo: false });
  const cwd = path.resolve(workspaceRoot);
  return new Promise((resolve) => {
    execFile(
      "git",
      ["rev-parse", "--abbrev-ref", "HEAD"],
      { cwd, timeout: 4000 },
      (err, branchOut) => {
        if (err) return resolve({ isRepo: false });
        execFile(
          "git",
          ["status", "--porcelain"],
          { cwd, timeout: 5000, maxBuffer: 2 * 1024 * 1024 },
          (err2, statusOut) => {
            const files = err2
              ? []
              : String(statusOut || "")
                  .split(/\r?\n/)
                  .filter(Boolean)
                  .slice(0, 120)
                  .map((line) => ({
                    status: line.slice(0, 2).trim(),
                    path: line.slice(3).trim(),
                  }));
            resolve({
              isRepo: true,
              branch: String(branchOut || "").trim(),
              changedCount: files.length,
              files,
            });
          },
        );
      },
    );
  });
}

function gitDiff(workspaceRoot, relPath = "") {
  if (!workspaceRoot) return Promise.resolve({ ok: false, diff: "" });
  const cwd = path.resolve(workspaceRoot);
  const args = ["diff", "--no-color"];
  if (relPath) args.push("--", relPath);
  return new Promise((resolve) => {
    execFile("git", args, { cwd, timeout: 6000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve({ ok: false, diff: err.message });
      resolve({ ok: true, diff: String(out || "").slice(0, 40000) });
    });
  });
}

async function fetchUrlText(url, maxChars = 12000) {
  const parsed = new URL(String(url || ""));
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only http/https URLs are supported");
  }
  const resp = await fetch(parsed.href, {
    headers: { "User-Agent": "GizmoDesktop/1.0" },
    signal: AbortSignal.timeout(12000),
  });
  const html = await resp.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    url: resp.url || parsed.href,
    status: resp.status,
    title: titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : parsed.hostname,
    text: text.slice(0, Math.min(20000, Number(maxChars) || 12000)),
  };
}

const CODE_TOOL_DEFINITIONS = [
  {
    name: "list_files",
    description: "List files and directories in the open workspace.",
    params: { dir: "relative folder path (default '.')" },
  },
  {
    name: "read_file",
    description: "Read lines from a file in the workspace.",
    params: { path: "relative file path", start_line: "number?", end_line: "number?" },
  },
  {
    name: "write_file",
    description: "Create or overwrite a file in the workspace.",
    params: { path: "relative file path", content: "full file content" },
  },
  {
    name: "edit_file",
    description: "Replace an exact target snippet inside an existing workspace file.",
    params: { path: "relative file path", target: "exact text to replace", replacement: "new text" },
  },
  {
    name: "search_code",
    description: "Search for a text pattern across workspace files.",
    params: { query: "search string" },
  },
  {
    name: "run_command",
    description: "Run a shell command inside the workspace directory.",
    params: { command: "shell command", timeout_ms: "number?" },
  },
  {
    name: "git_status",
    description: "Check git branch and modified files in the workspace.",
    params: {},
  },
  {
    name: "git_diff",
    description: "Read git diff for the workspace or a single file.",
    params: { path: "optional relative file path" },
  },
  {
    name: "fetch_url",
    description: "Fetch readable text from a public web page.",
    params: { url: "https://..." },
  },
];

async function executeWorkspaceTool(name, params, workspaceRoot) {
  const args = params && typeof params === "object" ? params : {};
  switch (name) {
    case "list_files":
      return { ok: true, result: listFiles(workspaceRoot, args.dir || ".") };
    case "read_file":
      return {
        ok: true,
        result: readFile(workspaceRoot, args.path, args.start_line, args.end_line),
      };
    case "write_file":
      return { ok: true, result: writeFile(workspaceRoot, args.path, args.content) };
    case "edit_file":
      return {
        ok: true,
        result: editFile(workspaceRoot, args.path, args.target, args.replacement),
      };
    case "revert_file":
      return { ok: true, result: revertFile(workspaceRoot, args.path) };
    case "search_code":
      return { ok: true, result: searchCode(workspaceRoot, args.query) };
    case "run_command": {
      const res = await runCommand(workspaceRoot, args.command, args.timeout_ms);
      return { ok: res.ok, result: res };
    }
    case "git_status":
      return { ok: true, result: await gitInfo(workspaceRoot) };
    case "git_diff":
      return { ok: true, result: await gitDiff(workspaceRoot, args.path || "") };
    case "fetch_url":
      return { ok: true, result: await fetchUrlText(args.url, args.max_chars) };
    default:
      return { ok: false, error: `Unknown workspace tool: ${name}` };
  }
}

module.exports = {
  CODE_TOOL_DEFINITIONS,
  resolveWorkspacePath,
  listFiles,
  readFile,
  writeFile,
  editFile,
  revertFile,
  searchCode,
  runCommand,
  gitInfo,
  gitDiff,
  fetchUrlText,
  executeWorkspaceTool,
};
