const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { execFile, spawn } = require("node:child_process");
const { buildSimpleDiff } = require("./gizmo-tools");
const { inspectUnifiedPatch, applyUnifiedPatch } = require("./unified-patch");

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
  ".turbo",
  ".pytest_cache",
  ".mypy_cache",
  "coverage",
  "out",
]);

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".7z",
  ".rar",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".wasm",
  ".mp3",
  ".wav",
  ".ogg",
  ".mp4",
  ".webm",
  ".mov",
  ".avi",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".pyc",
  ".pyo",
  ".class",
  ".o",
  ".a",
  ".sqlite",
  ".db",
  ".gguf",
  ".glb",
  ".gltf",
]);

const MAX_READ_LINES = 800;
const MAX_READ_CHARS = 40000;
const MAX_SEARCH_FILE_BYTES = 1024 * 1024;
const MAX_DIFF_CHARS = 40000;
const MAX_LOG_ENTRIES = 50;

const _fileBackups = new Map();
const _sessionDiffs = new Map();
const _undoQueue = [];
const MAX_UNDO_BYTES = 64 * 1024 * 1024;
const MAX_UNDO_ENTRIES = 200;
let _undoBytes = 0;

function discardEditBackup(full, backup) {
  const history = _fileBackups.get(full);
  const index = history?.indexOf(backup) ?? -1;
  if (index >= 0) history.splice(index, 1);
  if (history && !history.length) {
    _fileBackups.delete(full);
    const diff = _sessionDiffs.get(full);
    if (diff) diff.canRevert = false;
  }
  const queued = _undoQueue.findIndex((entry) => entry.backup === backup);
  if (queued >= 0) _undoBytes -= _undoQueue.splice(queued, 1)[0].bytes;
}

function saveEditBackup(full, snapshot, updated) {
  const bytes = Buffer.byteLength(snapshot.content) + (updated === null ? 0 : Buffer.byteLength(updated));
  if (bytes > MAX_UNDO_BYTES) {
    for (const backup of [...(_fileBackups.get(full) || [])]) discardEditBackup(full, backup);
    return null;
  }
  const revision = randomUUID();
  const history = _fileBackups.get(full) || [];
  const backup = { ...snapshot, updated: updated === null ? null : Buffer.from(updated), revision };
  history.push(backup);
  _fileBackups.set(full, history);
  _undoQueue.push({ full, backup, bytes });
  _undoBytes += bytes;
  while (history.length > 20) discardEditBackup(full, history[0]);
  while (_undoBytes > MAX_UNDO_BYTES || _undoQueue.length > MAX_UNDO_ENTRIES) {
    const oldest = _undoQueue[0];
    discardEditBackup(oldest.full, oldest.backup);
  }
  return revision;
}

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

function toRelPosix(workspaceRoot, fullPath) {
  return path.relative(path.resolve(workspaceRoot), fullPath).replace(/\\/g, "/");
}

function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, 8192);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function hasBinaryExtension(filePath) {
  return BINARY_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function globToRegExp(glob) {
  const pattern = String(glob || "").trim().replace(/\\/g, "/");
  let re = "^";
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 3;
        } else {
          re += ".*";
          i += 2;
        }
      } else {
        re += "[^/]*";
        i += 1;
      }
    } else if (ch === "?") {
      re += "[^/]";
      i += 1;
    } else if (ch === "{") {
      const end = pattern.indexOf("}", i + 1);
      if (end > i) {
        const parts = pattern
          .slice(i + 1, end)
          .split(",")
          .map((p) => p.replace(/[.+^$|()[\]\\]/g, "\\$&"));
        re += `(?:${parts.join("|")})`;
        i = end + 1;
      } else {
        re += "\\{";
        i += 1;
      }
    } else if (ch === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end > i) {
        re += pattern.slice(i, end + 1);
        i = end + 1;
      } else {
        re += "\\[";
        i += 1;
      }
    } else {
      re += ch.replace(/[.+^$|()\\]/g, "\\$&");
      i += 1;
    }
  }
  re += "$";
  return new RegExp(re, "i");
}

function matchesGlob(relPath, fileName, glob) {
  if (!glob) return true;
  const g = String(glob).trim().replace(/\\/g, "/");
  if (!g) return true;
  const re = globToRegExp(g);
  if (g.includes("/")) return re.test(relPath);
  return re.test(fileName) || re.test(relPath);
}

function normalizeExtFilter(ext) {
  if (!ext) return null;
  const items = (Array.isArray(ext) ? ext : String(ext).split(","))
    .map((e) => String(e).trim().toLowerCase())
    .filter(Boolean)
    .map((e) => (e.startsWith(".") ? e : `.${e}`));
  return items.length ? new Set(items) : null;
}

function buildUnifiedDiff(before, after, filePath = "", contextLines = 2) {
  const prevText = String(before ?? "");
  const nextText = String(after ?? "");
  if (prevText === nextText) {
    return { diff: `--- a/${filePath}\n+++ b/${filePath}\n`, changes: 0 };
  }

  const a = prevText.split(/\r?\n/);
  const b = nextText.split(/\r?\n/);

  // Fallback to simple diff on very large files to keep memory bounded
  if (a.length * b.length > 400000 || a.length > 1500 || b.length > 1500) {
    return buildSimpleDiff(prevText, nextText, filePath);
  }

  // Trim common prefix and suffix for fast, compact diffs
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);
  const m = aMid.length;
  const n = bMid.length;

  // Compute LCS DP table on the differing middle slice
  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (aMid[i] === bMid[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
    }
  }

  const ops = [];
  for (let k = Math.max(0, prefix - contextLines); k < prefix; k++) {
    ops.push({ type: " ", line: a[k], aLine: k + 1, bLine: k + 1 });
  }

  let i = 0;
  let j = 0;
  let changes = 0;
  while (i < m && j < n) {
    if (aMid[i] === bMid[j]) {
      ops.push({ type: " ", line: aMid[i], aLine: prefix + i + 1, bLine: prefix + j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: "-", line: aMid[i], aLine: prefix + i + 1, bLine: prefix + j + 1 });
      i++;
      changes++;
    } else {
      ops.push({ type: "+", line: bMid[j], aLine: prefix + i + 1, bLine: prefix + j + 1 });
      j++;
      changes++;
    }
  }
  while (i < m) {
    ops.push({ type: "-", line: aMid[i], aLine: prefix + i + 1, bLine: prefix + j + 1 });
    i++;
    changes++;
  }
  while (j < n) {
    ops.push({ type: "+", line: bMid[j], aLine: prefix + i + 1, bLine: prefix + j + 1 });
    j++;
    changes++;
  }

  const suffixStartA = a.length - suffix;
  const suffixStartB = b.length - suffix;
  for (let k = 0; k < Math.min(suffix, contextLines); k++) {
    ops.push({
      type: " ",
      line: a[suffixStartA + k],
      aLine: suffixStartA + k + 1,
      bLine: suffixStartB + k + 1,
    });
  }

  // Group into hunks around changed lines
  const out = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const changeIndices = [];
  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx].type !== " ") changeIndices.push(idx);
  }

  let hStart = 0;
  while (hStart < changeIndices.length) {
    const first = Math.max(0, changeIndices[hStart] - contextLines);
    let hEnd = hStart;
    while (
      hEnd + 1 < changeIndices.length &&
      changeIndices[hEnd + 1] - changeIndices[hEnd] <= contextLines * 2 + 1
    ) {
      hEnd++;
    }
    const last = Math.min(ops.length - 1, changeIndices[hEnd] + contextLines);
    const hunkOps = ops.slice(first, last + 1);
    const aStart = hunkOps[0].aLine;
    const bStart = hunkOps[0].bLine;
    const aLen = hunkOps.filter((o) => o.type !== "+").length;
    const bLen = hunkOps.filter((o) => o.type !== "-").length;
    out.push(`@@ -${aStart},${aLen} +${bStart},${bLen} @@`);
    for (const op of hunkOps) {
      // Keep space after -/+ prefix for compatibility with existing diff consumers
      out.push(`${op.type} ${op.line}`);
      if (out.length > 220) {
        out.push("... (diff truncated)");
        return { diff: out.join("\n"), changes };
      }
    }
    hStart = hEnd + 1;
  }

  return { diff: out.join("\n"), changes };
}

function recordSessionDiff(workspaceRoot, relPath, operation, diff, changes, canRevert = true) {
  const normalized = String(relPath || "").replace(/\\/g, "/");
  const entry = {
    path: normalized,
    workspaceRoot: path.resolve(workspaceRoot),
    operation,
    changes,
    diff,
    canRevert,
    updatedAt: new Date().toISOString(),
  };
  _sessionDiffs.set(path.join(entry.workspaceRoot, normalized), entry);
  return entry;
}

function getDiffs(workspaceRoot = "") {
  const list = Array.from(_sessionDiffs.values());
  if (!workspaceRoot) return list;
  const resolved = path.resolve(workspaceRoot);
  return list.filter((d) => d.workspaceRoot === resolved);
}

function clearDiffs(workspaceRoot = "") {
  if (!workspaceRoot) {
    _sessionDiffs.clear();
    return { cleared: true };
  }
  const resolved = path.resolve(workspaceRoot);
  for (const [key, entry] of _sessionDiffs.entries()) {
    if (entry.workspaceRoot === resolved) _sessionDiffs.delete(key);
  }
  return { cleared: true };
}

function formatLineNumbers(lines, startLine) {
  const lastLine = startLine + lines.length - 1;
  const width = Math.max(5, String(Math.max(1, lastLine)).length);
  return lines.map((line, idx) => `${String(startLine + idx).padStart(width, " ")} | ${line}`).join("\n");
}

function tokenizeForSimilarity(text) {
  const tokens = String(text || "")
    .toLowerCase()
    .match(/[a-z0-9_]+/g);
  return new Set(tokens || []);
}

function similarityScore(a, b) {
  const normA = String(a || "").replace(/\s+/g, " ").trim().toLowerCase();
  const normB = String(b || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normB.includes(normA) || normA.includes(normB)) {
    const shorter = Math.min(normA.length, normB.length);
    const longer = Math.max(normA.length, normB.length);
    return 0.65 + 0.3 * (shorter / longer);
  }
  const tokensA = tokenizeForSimilarity(normA);
  const tokensB = tokenizeForSimilarity(normB);
  let overlap = 0;
  if (tokensA.size > 0 && tokensB.size > 0) {
    for (const t of tokensA) {
      if (tokensB.has(t)) overlap++;
    }
    const dice = (2 * overlap) / (tokensA.size + tokensB.size);
    if (dice >= 0.25) return dice;
  }
  // Character bigram Dice coefficient as fallback for punctuation-heavy lines
  if (normA.length >= 2 && normB.length >= 2) {
    const bgA = new Set();
    for (let i = 0; i < normA.length - 1; i++) bgA.add(normA.slice(i, i + 2));
    let matches = 0;
    const totalB = normB.length - 1;
    for (let i = 0; i < totalB; i++) {
      if (bgA.has(normB.slice(i, i + 2))) matches++;
    }
    return (2 * matches) / (bgA.size + totalB);
  }
  return 0;
}

function findClosestMatches(content, target, maxResults = 3) {
  const fileLines = String(content || "").split(/\r?\n/);
  const targetLines = String(target || "").split(/\r?\n/);
  const hints = [];

  // Check CRLF vs LF mismatch
  const lfFile = String(content || "").replace(/\r\n/g, "\n");
  const lfTarget = String(target || "").replace(/\r\n/g, "\n");
  if (lfFile !== content && lfFile.includes(lfTarget)) {
    hints.push("Hint: File uses CRLF (\\r\\n) line endings while target used LF (\\n).");
  }

  // Check trimmed/indentation-insensitive exact block match
  const trimmedTarget = targetLines.map((l) => l.trim());
  const nonEmptyTrimmed = trimmedTarget.filter(Boolean);
  if (nonEmptyTrimmed.length > 0 && targetLines.length <= fileLines.length) {
    const win = targetLines.length;
    for (let i = 0; i <= fileLines.length - win; i++) {
      let ok = true;
      for (let j = 0; j < win; j++) {
        if (fileLines[i + j].trim() !== trimmedTarget[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        hints.push(
          `Hint: Indentation/whitespace mismatch found at lines ${i + 1}-${i + win}. Copy exact leading spaces/tabs.`,
        );
        return {
          hints,
          candidates: [
            {
              startLine: i + 1,
              endLine: i + win,
              score: 0.99,
              snippet: formatLineNumbers(fileLines.slice(i, i + win), i + 1),
            },
          ],
        };
      }
    }
  }

  // Sliding window similarity search (best match for multiline or single-line targets)
  const win = Math.max(1, Math.min(targetLines.length, 30, fileLines.length));
  const targetText = targetLines.join("\n");
  const scored = [];
  for (let i = 0; i <= fileLines.length - win; i++) {
    const windowText = fileLines.slice(i, i + win).join("\n");
    const score = similarityScore(targetText, windowText);
    if (score >= 0.2) {
      scored.push({ startIdx: i, endIdx: i + win - 1, score });
    }
  }

  // If multiline window scored poorly, also score individual non-empty lines against first significant target line
  if (scored.length === 0 || (targetLines.length > 1 && scored[0]?.score < 0.35)) {
    const anchor = targetLines.find((l) => l.trim().length > 0) || targetLines[0] || "";
    if (anchor.trim()) {
      for (let i = 0; i < fileLines.length; i++) {
        const s = similarityScore(anchor, fileLines[i]);
        if (s >= 0.25) {
          scored.push({
            startIdx: Math.max(0, i - 1),
            endIdx: Math.min(fileLines.length - 1, i + Math.min(win, 3)),
            score: s,
          });
        }
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const cand of scored) {
    if (picked.length >= maxResults) break;
    const overlaps = picked.some(
      (p) => !(cand.endIdx < p.startIdx - 1 || cand.startIdx > p.endIdx + 1),
    );
    if (overlaps) continue;
    picked.push(cand);
  }

  const candidates = picked.map((p) => ({
    startLine: p.startIdx + 1,
    endLine: p.endIdx + 1,
    score: Number(p.score.toFixed(2)),
    snippet: formatLineNumbers(fileLines.slice(p.startIdx, p.endIdx + 1), p.startIdx + 1),
  }));

  return { hints, candidates };
}

function buildTargetNotFoundError(relPath, content, target, label = "Target snippet") {
  const { hints, candidates } = findClosestMatches(content, target, 3);
  const lines = [`${label} not found in ${relPath}.`];
  for (const h of hints) lines.push(h);
  if (candidates.length > 0) {
    lines.push("Closest matching lines (copy exact text including indentation):");
    for (const c of candidates) {
      lines.push(`--- lines ${c.startLine}-${c.endLine} (similarity ${Math.round(c.score * 100)}%) ---`);
      lines.push(c.snippet);
    }
  } else {
    lines.push("Use read_file or grep_search to inspect the current file contents before retrying.");
  }
  return new Error(lines.join("\n"));
}

function countOccurrences(haystack, needle) {
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

function listFiles(workspaceRoot, relDir = ".", maxEntries = 250) {
  const base = resolveWorkspacePath(workspaceRoot, relDir);
  const root = path.resolve(workspaceRoot);
  const limit = Math.min(500, Math.max(1, Number(maxEntries) || 250));
  const items = [];

  function walk(dir, depth) {
    if (items.length >= limit || depth > 5) return;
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
      if (items.length >= limit) break;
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
  return { root, entries: items, truncated: items.length >= limit };
}

function findFiles(workspaceRoot, pattern = "", options = {}) {
  const opts = typeof options === "number" ? { maxResults: options } : options || {};
  const base = resolveWorkspacePath(workspaceRoot, opts.dir || ".");
  const root = path.resolve(workspaceRoot);
  const maxResults = Math.min(500, Math.max(1, Number(opts.maxResults || opts.max_results) || 150));
  const q = String(pattern || "").trim().replace(/\\/g, "/");
  const isGlob = /[*?[{]/.test(q);
  const qLower = q.toLowerCase();
  const re = q && isGlob ? globToRegExp(q) : null;
  const files = [];
  let truncated = false;

  function walk(dir, depth) {
    if (depth > 10) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) walk(path.join(dir, entry.name), depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).replace(/\\/g, "/");
      let matched = true;
      if (q) {
        if (re) {
          matched = q.includes("/") ? re.test(rel) : re.test(entry.name) || re.test(rel);
        } else {
          matched = rel.toLowerCase().includes(qLower);
        }
      }
      if (!matched) continue;
      if (files.length >= maxResults) {
        truncated = true;
        return;
      }
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        size = 0;
      }
      files.push({ path: rel, name: entry.name, size });
    }
  }

  walk(base, 0);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { pattern: q, count: files.length, truncated, files };
}

function readFile(workspaceRoot, relPath, startLine = 1, endLine = null) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`File not found: ${relPath}`);
  }
  const st = fs.statSync(full);
  const buf = fs.readFileSync(full);
  if (isBinaryBuffer(buf)) {
    throw new Error(`Cannot read binary file as text: ${relPath} (${st.size} bytes)`);
  }
  const raw = buf.toString("utf8");
  const lines = raw.split(/\r?\n/);
  const totalLines = lines.length;
  const s = Math.max(1, Math.min(totalLines, Number(startLine) || 1));
  const requestedEnd =
    endLine !== null && endLine !== undefined && Number(endLine) > 0
      ? Number(endLine)
      : s + 399;
  const e = Math.min(totalLines, Math.max(s, requestedEnd), s + MAX_READ_LINES - 1);

  const sliceLines = lines.slice(s - 1, e);
  let slice = sliceLines.join("\n");
  let charTruncated = false;
  if (slice.length > MAX_READ_CHARS) {
    slice = slice.slice(0, MAX_READ_CHARS);
    charTruncated = true;
  }

  let numberedContent = formatLineNumbers(sliceLines, s);
  if (numberedContent.length > MAX_READ_CHARS) {
    numberedContent = numberedContent.slice(0, MAX_READ_CHARS);
    charTruncated = true;
  }

  const lineTruncated = e < totalLines || s > 1;
  const truncated = charTruncated || e < totalLines;
  let truncationNotice = "";
  if (charTruncated) {
    truncationNotice = `Output truncated at ${MAX_READ_CHARS} chars (total ${totalLines} lines). Read a smaller start_line/end_line range.`;
    numberedContent += `\n... [${truncationNotice}]`;
  } else if (e < totalLines) {
    truncationNotice = `Showing lines ${s}-${e} of ${totalLines}. Pass start_line=${e + 1} to read more.`;
    numberedContent += `\n... [${truncationNotice}]`;
  }

  return {
    path: String(relPath).replace(/\\/g, "/"),
    totalLines,
    startLine: s,
    endLine: e,
    bytes: st.size,
    truncated,
    lineTruncated,
    charTruncated,
    truncationNotice,
    content: slice,
    numberedContent,
  };
}

function writeFile(workspaceRoot, relPath, content) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  const existed = fs.existsSync(full);
  const previous = existed ? fs.readFileSync(full, "utf8") : "";
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const text = String(content ?? "");
  fs.writeFileSync(full, text, "utf8");
  const revision = saveEditBackup(full, { existed, content: previous }, text);
  const { diff, changes } = buildUnifiedDiff(previous, text, relPath);
  recordSessionDiff(workspaceRoot, relPath, existed ? "write" : "create", diff, changes, Boolean(revision));
  return {
    path: relPath,
    bytes: Buffer.byteLength(text, "utf8"),
    canRevert: Boolean(revision),
    revision,
    changes,
    diff,
  };
}

function replaceSnippet(existing, relPath, target, replacement, options = {}) {
  options = options || {};
  let needle = String(target ?? "");
  if (!needle) throw new Error("An edit requires a non-empty target string.");
  if (typeof replacement !== "string") throw new Error("An edit requires a replacement string. Use an empty string to delete.");

  const crlf = (existing.match(/\r\n/g) || []).length;
  const lf = (existing.match(/(?<!\r)\n/g) || []).length;
  const eol = crlf > lf ? "\r\n" : lf ? "\n" : "";
  const normalize = (text) => eol ? text.replace(/\r\n|\r|\n/g, eol) : text;
  if (!existing.includes(needle)) needle = normalize(needle);
  if (!existing.includes(needle)) throw buildTargetNotFoundError(relPath, existing, needle);

  const replaceAll = Boolean(options.replaceAll || options.replace_all);
  const occurrence = options.occurrence;
  if (occurrence !== undefined && (!Number.isInteger(occurrence) || occurrence < 1 || replaceAll)) {
    throw new Error("occurrence must be a positive integer and cannot be combined with replace_all.");
  }
  const total = countOccurrences(existing, needle);
  if (occurrence > total) throw new Error(`Requested occurrence ${occurrence}, but found ${total} matches in ${relPath}.`);
  if (total > 1 && !replaceAll && occurrence === undefined) {
    const lines = [];
    let offset = 0;
    for (let i = 0; i < Math.min(total, 5); i++) {
      offset = existing.indexOf(needle, offset);
      lines.push(existing.slice(0, offset).split("\n").length);
      offset += needle.length;
    }
    throw new Error(`Target matches ${total} times in ${relPath} (lines ${lines.join(", ")}). ` +
      "Include more context, specify occurrence, or set replace_all.");
  }

  const rep = normalize(replacement);
  if (replaceAll) return { updated: existing.split(needle).join(rep), total, replaced: total };
  let index = -needle.length;
  for (let i = 0; i < (occurrence || 1); i++) index = existing.indexOf(needle, index + needle.length);
  return { updated: existing.slice(0, index) + rep + existing.slice(index + needle.length), total, replaced: 1 };
}

function editFile(workspaceRoot, relPath, target, replacement, options = {}) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`File not found: ${relPath}`);
  }
  const existing = fs.readFileSync(full, "utf8");
  const { updated, total, replaced } = replaceSnippet(existing, relPath, target, replacement, options);
  fs.writeFileSync(full, updated, "utf8");
  const revision = saveEditBackup(full, { existed: true, content: existing }, updated);
  const { diff, changes } = buildUnifiedDiff(existing, updated, relPath);
  recordSessionDiff(workspaceRoot, relPath, "edit", diff, changes, Boolean(revision));
  const result = {
    path: relPath,
    replaced: true,
    occurrencesReplaced: replaced,
    totalMatches: total,
    canRevert: Boolean(revision),
    revision,
    changes,
    diff,
  };
  return result;
}

function multiEdit(workspaceRoot, relPath, edits) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`File not found: ${relPath}`);
  }
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new Error("multi_edit requires a non-empty edits array of { target, replacement } objects");
  }
  const existing = fs.readFileSync(full, "utf8");
  let working = existing;

  // Validate and apply all edits in memory first so failures are atomic no-ops
  for (let i = 0; i < edits.length; i++) {
    const item = edits[i];
    if (!item || typeof item !== "object") {
      throw new Error(`multi_edit edit #${i + 1} must be an object with target and replacement`);
    }
    try {
      working = replaceSnippet(working, relPath, item.target, item.replacement, item).updated;
    } catch (error) {
      throw new Error(`multi_edit edit #${i + 1} failed (no changes written): ${error.message}`);
    }
  }

  fs.writeFileSync(full, working, "utf8");
  const revision = saveEditBackup(full, { existed: true, content: existing }, working);
  const { diff, changes } = buildUnifiedDiff(existing, working, relPath);
  recordSessionDiff(workspaceRoot, relPath, "multi_edit", diff, changes, Boolean(revision));
  return {
    path: relPath,
    replaced: true,
    editsApplied: edits.length,
    canRevert: Boolean(revision),
    revision,
    changes,
    diff,
  };
}

function applyPatch(workspaceRoot, value) {
  const { patch, files } = inspectUnifiedPatch(workspaceRoot, value);
  let snapshotBytes = 0;
  const snapshots = files.map((relPath) => {
    const full = resolveWorkspacePath(workspaceRoot, relPath);
    if (!fs.existsSync(full)) return { relPath, full, existed: false, content: Buffer.alloc(0) };
    const stat = fs.lstatSync(full);
    if (!stat.isFile()) throw new Error(`Patch target is not a regular file: ${relPath}`);
    snapshotBytes += stat.size;
    if (snapshotBytes > 16 * 1024 * 1024) throw new Error("Patch exceeds the 16 MB text snapshot limit.");
    const content = fs.readFileSync(full);
    if (isBinaryBuffer(content) || !Buffer.from(content.toString("utf8"), "utf8").equals(content)) {
      throw new Error(`Patch target is not a UTF-8 text file: ${relPath}`);
    }
    const text = content.toString("utf8");
    const crlf = /\r\n/.test(text);
    const lf = /(?<!\r)\n/.test(text);
    if (crlf && lf) throw new Error(`Patch target has mixed line endings: ${relPath}. Use edit_file for this file.`);
    return { relPath, full, existed: true, content, mode: stat.mode, eol: crlf ? "\r\n" : lf ? "\n" : null };
  });

  applyUnifiedPatch(workspaceRoot, patch);
  const results = [];
  const diffs = [];
  for (const snapshot of snapshots) {
    const { relPath, full, existed, content, mode } = snapshot;
    const existsNow = fs.existsSync(full);
    let updated = existsNow ? fs.readFileSync(full, "utf8") : "";
    if (existsNow) {
      const eol = snapshot.eol || (/(?<!\r)\n/.test(patch) ? "\n" : /\r\n/.test(patch) ? "\r\n" : "\n");
      const normalized = updated.replace(/\r\n|\n/g, eol);
      if (normalized !== updated) fs.writeFileSync(full, normalized, "utf8");
      updated = normalized;
    }
    const previous = content.toString("utf8");
    const { diff, changes } = buildUnifiedDiff(previous, updated, relPath);
    const revision = saveEditBackup(full, { existed, content, mode }, existsNow ? updated : null);
    recordSessionDiff(workspaceRoot, relPath, !existsNow ? "delete" : existed ? "edit" : "create",
      diff, changes, Boolean(revision));
    results.push({ path: relPath, changes, canRevert: Boolean(revision), revision });
    diffs.push(diff);
  }
  return {
    files: results,
    changes: results.reduce((sum, item) => sum + item.changes, 0),
    diff: diffs.join("\n").slice(0, MAX_DIFF_CHARS),
  };
}

function revertFile(workspaceRoot, relPath, revision) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  const history = _fileBackups.get(full);
  const snap = history?.at(-1);
  if (!snap) {
    throw new Error(`No recent edit backup found for ${relPath}`);
  }
  if (revision !== undefined && revision !== snap.revision) {
    throw new Error(`A newer edit exists for ${relPath}. Revert the latest edit first.`);
  }
  const exists = fs.existsSync(full);
  if ((snap.updated === null && exists) ||
      (snap.updated !== null && (!exists || !fs.readFileSync(full).equals(snap.updated)))) {
    throw new Error(`File changed since the last edit: ${relPath}. Review the current file before reverting.`);
  }
  if (snap.existed) {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, snap.content, "utf8");
    if (snap.mode !== undefined) fs.chmodSync(full, snap.mode);
  } else if (fs.existsSync(full)) {
    fs.unlinkSync(full);
  }
  discardEditBackup(full, snap);
  const previous = _fileBackups.get(full)?.at(-1);
  const key = path.join(path.resolve(workspaceRoot), String(relPath || "").replace(/\\/g, "/"));
  if (previous) {
    const { diff, changes } = buildUnifiedDiff(previous.content.toString(), previous.updated?.toString() || "", relPath);
    recordSessionDiff(workspaceRoot, relPath, previous.updated === null ? "delete" : previous.existed ? "edit" : "create",
      diff, changes);
  } else {
    _sessionDiffs.delete(key);
  }
  return { path: relPath, reverted: true };
}

function grepSearch(workspaceRoot, query, options = {}) {
  const opts = typeof options === "number" ? { maxMatches: options } : options || {};
  const q = String(query ?? "");
  if (!q) throw new Error("grep_search requires a non-empty query");

  const useRegex = Boolean(opts.regex);
  const caseSensitive = Boolean(opts.caseSensitive || opts.case_sensitive);
  const maxMatches = Math.min(200, Math.max(1, Number(opts.maxMatches || opts.max_matches) || 60));
  const contextLines = Math.min(5, Math.max(0, Number(opts.contextLines || opts.context_lines) || 0));
  const glob = opts.glob ? String(opts.glob).trim() : "";
  const extSet = normalizeExtFilter(opts.ext || opts.extension);
  const basePath = resolveWorkspacePath(workspaceRoot, opts.path || opts.dir || ".");
  const root = path.resolve(workspaceRoot);

  let matcher;
  if (useRegex) {
    try {
      matcher = new RegExp(q, caseSensitive ? "" : "i");
    } catch (err) {
      throw new Error(`Invalid regex in grep_search: ${err.message}`);
    }
  } else {
    const needle = caseSensitive ? q : q.toLowerCase();
    matcher = {
      exec(line) {
        const hay = caseSensitive ? line : line.toLowerCase();
        const idx = hay.indexOf(needle);
        if (idx === -1) return null;
        return { index: idx };
      },
    };
  }

  const matches = [];
  let totalMatched = 0;
  let filesScanned = 0;
  let truncated = false;

  function scanFile(full) {
    const rel = toRelPosix(root, full);
    const name = path.basename(full);
    if (extSet && !extSet.has(path.extname(name).toLowerCase())) return;
    if (glob && !matchesGlob(rel, name, glob)) return;
    if (hasBinaryExtension(name)) return;

    let st;
    try {
      st = fs.statSync(full);
    } catch {
      return;
    }
    if (!st.isFile() || st.size > MAX_SEARCH_FILE_BYTES) return;

    let buf;
    try {
      buf = fs.readFileSync(full);
    } catch {
      return;
    }
    if (isBinaryBuffer(buf)) return;

    filesScanned++;
    const lines = buf.toString("utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = matcher.exec(lines[i]);
      if (!m) continue;
      totalMatched++;
      if (matches.length >= maxMatches) {
        truncated = true;
        return;
      }
      const item = {
        path: rel,
        line: i + 1,
        column: m.index + 1,
        text: lines[i].slice(0, 240),
      };
      if (contextLines > 0) {
        const cStart = Math.max(0, i - contextLines);
        const cEnd = Math.min(lines.length - 1, i + contextLines);
        item.context = [];
        for (let k = cStart; k <= cEnd; k++) {
          item.context.push({
            line: k + 1,
            text: lines[k].slice(0, 240),
            isMatch: k === i,
          });
        }
      }
      matches.push(item);
    }
  }

  function walk(dir, depth) {
    if (truncated || depth > 10) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (truncated) return;
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) walk(path.join(dir, entry.name), depth + 1);
        continue;
      }
      if (entry.isFile()) {
        scanFile(path.join(dir, entry.name));
      }
    }
  }

  if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) {
    scanFile(basePath);
  } else {
    walk(basePath, 0);
  }

  return {
    query: q,
    regex: useRegex,
    caseSensitive,
    glob: glob || undefined,
    filesScanned,
    totalMatched,
    truncated,
    matches,
  };
}

function searchCode(workspaceRoot, query, maxMatches = 60) {
  const res = grepSearch(workspaceRoot, query, { maxMatches, regex: false, caseSensitive: false });
  return {
    query: res.query,
    matches: res.matches.map((m) => ({
      path: m.path,
      line: m.line,
      text: m.text.trim().slice(0, 220),
    })),
    truncated: res.truncated,
  };
}

const CONTROL_KEYWORDS = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "return",
  "else",
  "try",
  "do",
  "new",
  "throw",
  "await",
  "yield",
  "super",
  "typeof",
  "delete",
  "function",
]);

function detectLanguage(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  if ([".js", ".mjs", ".cjs"].includes(ext)) return "javascript";
  if ([".jsx"].includes(ext)) return "jsx";
  if ([".ts"].includes(ext)) return "typescript";
  if ([".tsx"].includes(ext)) return "tsx";
  if (ext === ".py") return "python";
  if (ext === ".go") return "go";
  if (ext === ".rs") return "rust";
  if ([".css", ".scss", ".less"].includes(ext)) return "css";
  return "text";
}

function fileOutline(workspaceRoot, relPath, maxSymbols = 250) {
  const full = resolveWorkspacePath(workspaceRoot, relPath);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`File not found: ${relPath}`);
  }
  const buf = fs.readFileSync(full);
  if (isBinaryBuffer(buf)) {
    throw new Error(`Cannot outline binary file: ${relPath}`);
  }
  const language = detectLanguage(relPath);
  const lines = buf.toString("utf8").split(/\r?\n/);
  const symbols = [];
  const limit = Math.min(500, Math.max(10, Number(maxSymbols) || 250));
  let truncated = false;

  const push = (name, kind, line, detail = "") => {
    if (symbols.length >= limit) {
      truncated = true;
      return;
    }
    symbols.push({ name, kind, line, detail: detail.trim().slice(0, 140) });
  };

  for (let i = 0; i < lines.length; i++) {
    if (truncated) break;
    const rawLine = lines[i];
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || line.startsWith("#") || line.startsWith("/*") || line.startsWith("*")) {
      continue;
    }
    const indent = rawLine.length - rawLine.trimStart().length;
    const lineNo = i + 1;

    if (["javascript", "jsx", "typescript", "tsx"].includes(language)) {
      let m;
      if ((m = rawLine.match(/^\s*(export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*(<[^>]*>)?\s*\(/))) {
        const exported = Boolean(m[1]);
        const name = m[2];
        const kind = /^[A-Z]/.test(name) && ["jsx", "tsx"].includes(language) ? "component" : "function";
        push(name, exported ? `export ${kind}` : kind, lineNo, line);
      } else if ((m = rawLine.match(/^\s*(export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/))) {
        push(m[2], m[1] ? "export class" : "class", lineNo, line);
      } else if ((m = rawLine.match(/^\s*(export\s+)?(interface|type|enum)\s+([A-Za-z_$][\w$]*)/))) {
        push(m[3], m[1] ? `export ${m[2]}` : m[2], lineNo, line);
      } else if (
        (m = rawLine.match(
          /^\s*(export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
        ))
      ) {
        const name = m[2];
        const kind = /^[A-Z]/.test(name) && ["jsx", "tsx"].includes(language) ? "component" : "function";
        push(name, m[1] ? `export ${kind}` : kind, lineNo, line);
      } else if (
        (m = rawLine.match(
          /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(.+)/,
        ))
      ) {
        const name = m[1];
        const rhs = m[2];
        const kind = /^(?:React\.)?(?:memo|forwardRef|lazy|createContext)\b/.test(rhs)
          ? "component"
          : "const";
        push(name, `export ${kind}`, lineNo, line);
      } else if (
        indent >= 2 &&
        indent <= 8 &&
        (m = rawLine.match(/^\s+(?:public\s+|private\s+|protected\s+|static\s+|async\s+|get\s+|set\s+)*([A-Za-z_$][\w$]*)\s*\([^;]*\)\s*(?::\s*[^\{]+)?\{\s*$/))
      ) {
        if (!CONTROL_KEYWORDS.has(m[1])) {
          push(m[1], "method", lineNo, line);
        }
      }
    } else if (language === "python") {
      let m;
      if ((m = rawLine.match(/^(\s*)class\s+([A-Za-z_]\w*)\s*(?:\([^)]*\))?:/))) {
        push(m[2], "class", lineNo, line);
      } else if ((m = rawLine.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/))) {
        const kind = m[1].length > 0 ? "method" : "function";
        push(m[2], kind, lineNo, line);
      }
    } else if (language === "go") {
      let m;
      if ((m = rawLine.match(/^func\s+(\([^)]+\)\s*)?([A-Za-z_]\w*)\s*\(/))) {
        push(m[2], m[1] ? "method" : "function", lineNo, line);
      } else if ((m = rawLine.match(/^type\s+([A-Za-z_]\w*)\s+(struct|interface)\b/))) {
        push(m[1], m[2], lineNo, line);
      }
    } else if (language === "rust") {
      let m;
      if ((m = rawLine.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)/))) {
        push(m[1], indent > 0 ? "method" : "function", lineNo, line);
      } else if ((m = rawLine.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait)\s+([A-Za-z_]\w*)/))) {
        push(m[2], m[1], lineNo, line);
      } else if ((m = rawLine.match(/^\s*impl(?:<[^>]*>)?\s+([^{]+?)\s*\{/))) {
        push(m[1].trim(), "impl", lineNo, line);
      }
    } else if (language === "css") {
      let m;
      if ((m = rawLine.match(/^(@(?:media|keyframes|layer|supports|font-face)[^{]*)\{/))) {
        push(m[1].trim(), "rule", lineNo, line);
      } else if (
        indent === 0 &&
        line.endsWith("{") &&
        !line.startsWith("@") &&
        line.length > 1
      ) {
        const sel = line.slice(0, -1).trim();
        if (sel) push(sel.slice(0, 80), "selector", lineNo, line);
      }
    }
  }

  return {
    path: String(relPath).replace(/\\/g, "/"),
    language,
    totalLines: lines.length,
    symbolCount: symbols.length,
    truncated,
    symbols,
  };
}

function runCommand(workspaceRoot, command, timeoutMs = 30000) {
  const cwd = workspaceRoot ? path.resolve(workspaceRoot) : process.cwd();
  const isWin = process.platform === "win32";
  const shell = isWin ? process.env.COMSPEC || "cmd.exe" : "/bin/bash";
  const args = isWin ? ["/d", "/s", "/c", command] : ["-lc", command];

  return new Promise((resolve) => {
    const child = spawn(shell, args, {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "" },
    });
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

function runGit(cwd, args, timeout = 5000, maxBuffer = 2 * 1024 * 1024) {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      {
        cwd,
        timeout,
        maxBuffer,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_ASKPASS: "",
          GCM_INTERACTIVE: "never",
        },
      },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
          error: err ? err.message : "",
        });
      },
    );
  });
}

async function gitInfo(workspaceRoot) {
  if (!workspaceRoot) return { isRepo: false };
  const cwd = path.resolve(workspaceRoot);
  if (!fs.existsSync(cwd)) return { isRepo: false };

  const branchRes = await runGit(cwd, ["rev-parse", "--abbrev-ref", "HEAD"], 4000);
  if (!branchRes.ok) return { isRepo: false };

  const statusRes = await runGit(cwd, ["status", "--porcelain"], 5000, 2 * 1024 * 1024);
  const rawLines = statusRes.ok
    ? statusRes.stdout.split(/\r?\n/).filter(Boolean)
    : [];

  let stagedCount = 0;
  let unstagedCount = 0;
  let untrackedCount = 0;
  const files = rawLines.slice(0, 120).map((line) => {
    const xy = line.slice(0, 2);
    if (xy === "??") untrackedCount++;
    else {
      if (xy[0] && xy[0] !== " ") stagedCount++;
      if (xy[1] && xy[1] !== " ") unstagedCount++;
    }
    return {
      status: xy.trim(),
      path: line.slice(3).trim(),
    };
  });

  return {
    isRepo: true,
    branch: branchRes.stdout.trim(),
    changedCount: rawLines.length,
    stagedCount,
    unstagedCount,
    untrackedCount,
    truncated: rawLines.length > 120,
    files,
  };
}

async function gitDiff(workspaceRoot, relPath = "", options = {}) {
  if (!workspaceRoot) return { ok: false, diff: "" };
  const cwd = path.resolve(workspaceRoot);
  const staged = Boolean(options?.staged);
  const args = ["diff", "--no-color"];
  if (staged) args.push("--cached");
  let normalizedPath = "";
  if (relPath) {
    // Validate against workspace root to block traversal and option injection
    const full = resolveWorkspacePath(cwd, relPath);
    normalizedPath = toRelPosix(cwd, full);
    args.push("--", normalizedPath);
  }
  const res = await runGit(cwd, args, 6000, 4 * 1024 * 1024);
  if (!res.ok) return { ok: false, staged, path: normalizedPath, diff: res.stderr || res.error };
  const truncated = res.stdout.length > MAX_DIFF_CHARS;
  return {
    ok: true,
    staged,
    path: normalizedPath,
    truncated,
    diff: truncated
      ? `${res.stdout.slice(0, MAX_DIFF_CHARS)}\n... [diff truncated at ${MAX_DIFF_CHARS} chars]`
      : res.stdout,
  };
}

async function gitLog(workspaceRoot, count = 15) {
  if (!workspaceRoot) return { ok: false, commits: [], log: "" };
  const cwd = path.resolve(workspaceRoot);
  const n = Math.min(MAX_LOG_ENTRIES, Math.max(1, Math.floor(Number(count) || 15)));
  const res = await runGit(
    cwd,
    ["log", `-n`, String(n), "--oneline", "--no-color"],
    5000,
    512 * 1024,
  );
  if (!res.ok) return { ok: false, count: 0, commits: [], log: res.stderr || res.error };
  const lines = res.stdout.split(/\r?\n/).filter(Boolean);
  const commits = lines.map((line) => {
    const sp = line.indexOf(" ");
    if (sp === -1) return { hash: line, message: "" };
    return { hash: line.slice(0, sp), message: line.slice(sp + 1).trim() };
  });
  return { ok: true, count: commits.length, commits, log: lines.join("\n") };
}

async function getWorkspaceSnapshot(repoPath) {
  if (!repoPath) {
    return {
      root: "",
      isGitRepo: false,
      branch: "",
      dirtyCount: 0,
      topLevel: [],
      summary: "No workspace folder open.",
    };
  }
  const root = path.resolve(repoPath);
  const git = await gitInfo(root);
  let topLevel = [];
  try {
    const entries = fs.readdirSync(root, { withFileTypes: true });
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      if (topLevel.length >= 40) break;
      if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
      topLevel.push(entry.isDirectory() ? `${entry.name}/` : entry.name);
    }
  } catch {
    topLevel = [];
  }

  const lines = [`Workspace: ${root}`];
  if (git.isRepo) {
    const dirtyLabel = git.changedCount > 0 ? `${git.changedCount} dirty` : "clean";
    lines.push(`Git: branch ${git.branch} (${dirtyLabel})`);
  } else {
    lines.push("Git: not a repository");
  }
  if (topLevel.length > 0) {
    lines.push(`Top-level entries (${topLevel.length}): ${topLevel.join(", ")}`);
  }

  return {
    root,
    isGitRepo: Boolean(git.isRepo),
    branch: git.branch || "",
    dirtyCount: git.changedCount || 0,
    topLevel,
    summary: lines.join("\n"),
  };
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

const WORKSPACE_TOOL_SPECS = [
  {
    name: "list_files",
    category: "inspect",
    mutates: false,
    summary: "List files and directories inside the workspace tree.",
    whenToUse: "Use to orient yourself in a folder or inspect directory layout.",
    parameters: {
      dir: { type: "string", required: false, description: "Relative folder path (default '.')." },
      max_entries: { type: "number", required: false, description: "Max entries to return (default 250)." },
    },
  },
  {
    name: "find_files",
    category: "search",
    mutates: false,
    summary: "Recursively find files by glob pattern or path substring.",
    whenToUse: "Use when you know part of a filename or extension (e.g. '*.test.mjs', 'components/*.jsx').",
    parameters: {
      pattern: { type: "string", required: false, description: "Glob or substring match against file path/name." },
      dir: { type: "string", required: false, description: "Optional starting subdirectory (default '.')." },
      max_results: { type: "number", required: false, description: "Max files to return (default 150)." },
    },
  },
  {
    name: "read_file",
    category: "inspect",
    mutates: false,
    summary: "Read a file with 1-based line numbers and optional line range.",
    whenToUse: "Always read the relevant section of a file before calling edit_file or multi_edit.",
    parameters: {
      path: { type: "string", required: true, description: "Relative file path." },
      start_line: { type: "number", required: false, description: "1-based start line (default 1)." },
      end_line: { type: "number", required: false, description: "1-based inclusive end line (default start_line + 399)." },
    },
  },
  {
    name: "file_outline",
    category: "inspect",
    mutates: false,
    summary: "Extract structural symbols (functions, classes, methods, exports, selectors) with line numbers.",
    whenToUse: "Use on large JS/TS/JSX/TSX/Python/Go/Rust/CSS files before reading specific line ranges.",
    parameters: {
      path: { type: "string", required: true, description: "Relative file path." },
    },
  },
  {
    name: "grep_search",
    category: "search",
    mutates: false,
    summary: "Fast recursive text or regex search across repository files with optional glob/extension filter and context lines.",
    whenToUse: "Use to locate symbols, definitions, imports, or error messages across the repo.",
    parameters: {
      query: { type: "string", required: true, description: "Literal string or regex pattern." },
      regex: { type: "boolean", required: false, description: "Treat query as a regular expression (default false)." },
      case_sensitive: { type: "boolean", required: false, description: "Case-sensitive search (default false)." },
      glob: { type: "string", required: false, description: "Optional file glob filter (e.g. 'src/**/*.js')." },
      ext: { type: "string", required: false, description: "Optional extension filter (e.g. 'js,ts' or '.py')." },
      path: { type: "string", required: false, description: "Optional relative file or directory scope." },
      context_lines: { type: "number", required: false, description: "Context lines before/after each match (0-5)." },
      max_matches: { type: "number", required: false, description: "Max matches to return (default 60, max 200)." },
    },
  },
  {
    name: "search_code",
    category: "search",
    mutates: false,
    summary: "Simple case-insensitive text search across workspace files.",
    whenToUse: "Legacy alias for grep_search; prefer grep_search for filters and context lines.",
    parameters: {
      query: { type: "string", required: true, description: "Search string." },
      max_matches: { type: "number", required: false, description: "Max matches to return (default 60)." },
    },
  },
  {
    name: "write_file",
    category: "edit",
    mutates: true,
    summary: "Create a new file or completely overwrite an existing file (saves revert snapshot and diff).",
    whenToUse: "Use for creating new files or intentional full rewrites; prefer edit_file/multi_edit for surgical changes.",
    parameters: {
      path: { type: "string", required: true, description: "Relative file path." },
      content: { type: "string", required: true, description: "Full file content." },
    },
  },
  {
    name: "edit_file",
    category: "edit",
    mutates: true,
    summary: "Replace an exact target snippet in an existing file with diff + revert snapshot and closest-match hints on failure.",
    whenToUse: "Use for single surgical edits to an existing file after reading exact lines.",
    parameters: {
      path: { type: "string", required: true, description: "Relative file path." },
      target: { type: "string", required: true, description: "Exact existing text to replace (including indentation)." },
      replacement: { type: "string", required: true, description: "Replacement text." },
      replace_all: { type: "boolean", required: false, description: "Replace every occurrence when true." },
      occurrence: { type: "number", required: false, description: "1-based occurrence to replace when the target repeats." },
    },
  },
  {
    name: "multi_edit",
    category: "edit",
    mutates: true,
    summary: "Atomically apply multiple { target, replacement } edits to one file (all-or-nothing with diff + revert snapshot).",
    whenToUse: "Use when making 2+ distinct edits in the same file so changes apply cleanly in a single step.",
    parameters: {
      path: { type: "string", required: true, description: "Relative file path." },
      edits: { type: "array", required: true, description: "Array of { target, replacement, replace_all?, occurrence? } objects." },
    },
  },
  {
    name: "apply_patch",
    category: "edit",
    mutates: true,
    summary: "Apply a standard unified diff to one or more text files with per-file diffs and undo.",
    whenToUse: "Use for related edits across files, or when you already have a unified diff. Git must be installed.",
    parameters: {
      patch: { type: "string", required: true, description: "Unified diff using a/ and b/ paths, with @@ hunk headers." },
    },
  },
  {
    name: "revert_file",
    category: "edit",
    mutates: true,
    summary: "Restore a file to its snapshot prior to the most recent write/edit/multi_edit.",
    whenToUse: "Use to undo a mistaken edit or restore a newly created file.",
    parameters: {
      path: { type: "string", required: true, description: "Relative file path." },
    },
  },
  {
    name: "run_command",
    category: "exec",
    mutates: true,
    summary: "Run a shell command inside the workspace directory.",
    whenToUse: "Use for builds, tests, lint checks, syntax checks, or inspecting runtime output.",
    parameters: {
      command: { type: "string", required: true, description: "Shell command to run." },
      timeout_ms: { type: "number", required: false, description: "Timeout in milliseconds (1000-120000, default 30000)." },
    },
  },
  {
    name: "git_status",
    category: "git",
    mutates: false,
    summary: "Inspect current git branch, staged/unstaged/untracked counts, and changed files.",
    whenToUse: "Use before editing or summarizing changes to verify repository state.",
    parameters: {},
  },
  {
    name: "git_diff",
    category: "git",
    mutates: false,
    summary: "Read bounded git diff for the workspace or a specific file (working tree or staged).",
    whenToUse: "Use to review uncommitted or staged changes before committing or finishing.",
    parameters: {
      path: { type: "string", required: false, description: "Optional relative file path." },
      staged: { type: "boolean", required: false, description: "Show staged (--cached) diff (default false)." },
    },
  },
  {
    name: "git_log",
    category: "git",
    mutates: false,
    summary: "Show recent commits in compact oneline format.",
    whenToUse: "Use to understand recent repo history and commit style.",
    parameters: {
      count: { type: "number", required: false, description: "Number of recent commits (1-50, default 15)." },
    },
  },
  {
    name: "fetch_url",
    category: "web",
    mutates: false,
    summary: "Fetch readable text from a public http/https URL.",
    whenToUse: "Use to inspect documentation pages or web references.",
    parameters: {
      url: { type: "string", required: true, description: "Public http/https URL." },
      max_chars: { type: "number", required: false, description: "Max characters to return (default 12000)." },
    },
  },
];

// Derive legacy CODE_TOOL_DEFINITIONS from WORKSPACE_TOOL_SPECS so both stay 100% in sync
const CODE_TOOL_DEFINITIONS = WORKSPACE_TOOL_SPECS.map((spec) => {
  const params = {};
  for (const [k, meta] of Object.entries(spec.parameters || {})) {
    params[k] = `${meta.type}${meta.required ? "" : "?"} — ${meta.description}`;
  }
  return {
    name: spec.name,
    description: spec.summary,
    params,
  };
});

async function executeWorkspaceTool(name, params, workspaceRoot) {
  const args = params && typeof params === "object" ? params : {};
  switch (name) {
    case "list_files":
      return { ok: true, result: listFiles(workspaceRoot, args.dir || ".", args.max_entries) };
    case "find_files":
      return {
        ok: true,
        result: findFiles(workspaceRoot, args.pattern || "", {
          dir: args.dir,
          maxResults: args.max_results,
        }),
      };
    case "read_file": {
      const res = readFile(workspaceRoot, args.path, args.start_line, args.end_line);
      return {
        ok: true,
        result: {
          path: res.path,
          totalLines: res.totalLines,
          startLine: res.startLine,
          endLine: res.endLine,
          bytes: res.bytes,
          truncated: res.truncated,
          truncationNotice: res.truncationNotice || undefined,
          content: res.numberedContent,
        },
      };
    }
    case "file_outline":
      return { ok: true, result: fileOutline(workspaceRoot, args.path) };
    case "grep_search":
      return {
        ok: true,
        result: grepSearch(workspaceRoot, args.query, {
          regex: args.regex,
          caseSensitive: args.case_sensitive,
          glob: args.glob,
          ext: args.ext,
          path: args.path,
          contextLines: args.context_lines,
          maxMatches: args.max_matches,
        }),
      };
    case "search_code":
      return { ok: true, result: searchCode(workspaceRoot, args.query, args.max_matches) };
    case "write_file":
      return { ok: true, result: writeFile(workspaceRoot, args.path, args.content) };
    case "edit_file":
      return {
        ok: true,
        result: editFile(workspaceRoot, args.path, args.target, args.replacement, {
          replaceAll: args.replace_all,
          occurrence: args.occurrence,
        }),
      };
    case "multi_edit":
      return { ok: true, result: multiEdit(workspaceRoot, args.path, args.edits) };
    case "apply_patch":
      return { ok: true, result: applyPatch(workspaceRoot, args.patch) };
    case "revert_file":
      return { ok: true, result: revertFile(workspaceRoot, args.path) };
    case "run_command": {
      const res = await runCommand(workspaceRoot, args.command, args.timeout_ms);
      return { ok: res.ok, result: res };
    }
    case "git_status":
      return { ok: true, result: await gitInfo(workspaceRoot) };
    case "git_diff":
      return {
        ok: true,
        result: await gitDiff(workspaceRoot, args.path || "", { staged: args.staged }),
      };
    case "git_log":
      return { ok: true, result: await gitLog(workspaceRoot, args.count) };
    case "fetch_url":
      return { ok: true, result: await fetchUrlText(args.url, args.max_chars) };
    default:
      return { ok: false, error: `Unknown workspace tool: ${name}` };
  }
}

module.exports = {
  WORKSPACE_TOOL_SPECS,
  CODE_TOOL_DEFINITIONS,
  resolveWorkspacePath,
  listFiles,
  findFiles,
  readFile,
  fileOutline,
  writeFile,
  editFile,
  multiEdit,
  applyPatch,
  revertFile,
  getDiffs,
  clearDiffs,
  grepSearch,
  searchCode,
  runCommand,
  gitInfo,
  gitDiff,
  gitLog,
  getWorkspaceSnapshot,
  fetchUrlText,
  executeWorkspaceTool,
};
