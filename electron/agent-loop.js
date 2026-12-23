/**
 * Local multi-step agent loop for Code Mode and Work Mode.
 * Wires all upgraded Antigravity/Codex-grade workspace tools, Gizmo web/utility
 * tools, auto-activating Agent Browser tools, optional Skydive desktop tools,
 * active skills, repo snapshots, bulletproof multi-format tool-call parsing,
 * multi-tool batching, live stream sanitization, and the elite system prompt.
 */

const { chatCompletion } = require("./provider-client");
const {
  WORKSPACE_TOOL_SPECS,
  getWorkspaceSnapshot,
  executeWorkspaceTool,
} = require("./workspace-tools");
const {
  GIZMO_WEB_TOOL_DEFINITIONS,
  BROWSER_TOOL_DEFINITIONS,
  SKYDIVE_TOOL_DEFINITIONS,
  addMemory,
  searchMemory,
  safeCalculate,
  convertUnits,
  getDateTime,
  getSystemStats,
  webSearch,
  wikipediaLookup,
  weatherLookup,
  browserTestFeature,
  browserResearch,
  agentBrowserRun,
} = require("./gizmo-tools");
const { buildActiveSkillsPrompt } = require("./skills-store");
const { createMediaClient, MEDIA_TOOL_DEFINITIONS } = require("./gizmo-media");
const {
  SKILL_TOOL_SPECS, getSkillCatalog, readSkill, selectSkills, listSkillsForQuery, skillQueryForTurn,
} = require("./skill-catalog");
const { readProjectInstructions } = require("./project-context");
const { inspectUnifiedPatch } = require("./unified-patch");
const { compactAgentMessages, summarizeToolRound } = require("./context-budget");
const { buildSystemPrompt: buildEliteSystemPrompt } = require("./system-prompt");

const TOOL_ALIASES = {
  list_dir: "list_files",
  listdir: "list_files",
  ls: "list_files",
  read: "read_file",
  cat: "read_file",
  view_file: "read_file",
  write: "write_file",
  create_file: "write_file",
  edit: "edit_file",
  replace_in_file: "edit_file",
  patch_file: "edit_file",
  search: "grep_search",
  grep: "grep_search",
  ripgrep: "grep_search",
  find: "find_files",
  glob: "find_files",
  glob_files: "find_files",
  outline: "file_outline",
  symbols: "file_outline",
  bash: "run_command",
  shell: "run_command",
  exec: "run_command",
  terminal: "run_command",
  execute_command: "run_command",
  set_goal: "goal_plan",
  update_goal: "goal_plan",
  set_goal_plan: "goal_plan",
  artifact: "create_artifact",
  browser_test: "browser_test_feature",
  browser_open_and_test: "browser_test_feature",
  open_browser: "browser_test_feature",
};

const WORKSPACE_TOOL_NAMES = new Set([
  "list_files",
  "find_files",
  "read_file",
  "file_outline",
  "grep_search",
  "search_code",
  "write_file",
  "edit_file",
  "multi_edit",
  "apply_patch",
  "revert_file",
  "run_command",
  "git_status",
  "git_diff",
  "git_log",
  "fetch_url",
]);

const MUTATING_TOOLS = new Set([
  "write_file",
  "edit_file",
  "multi_edit",
  "apply_patch",
  "revert_file",
  "run_command",
  "skydive_run",
  ...MEDIA_TOOL_DEFINITIONS.map((tool) => tool.name),
]);
const MEDIA_TOOL_NAMES = new Set(MEDIA_TOOL_DEFINITIONS.map((tool) => tool.name));

const ALL_KNOWN_TOOLS = new Set([
  ...WORKSPACE_TOOL_NAMES,
  ...GIZMO_WEB_TOOL_DEFINITIONS.map((d) => d.name),
  ...MEDIA_TOOL_NAMES,
  ...BROWSER_TOOL_DEFINITIONS.map((d) => d.name),
  ...SKYDIVE_TOOL_DEFINITIONS.map((d) => d.name),
  ...SKILL_TOOL_SPECS.map((d) => d.name),
  "goal_plan",
  "set_goal_plan",
  "create_artifact",
  ...Object.keys(TOOL_ALIASES),
]);

function getToolSpecsForMode(mode = "code", { skydiveEnabled = false, workspaceAvailable = false } = {}) {
  const seen = new Set();
  const merged = [];
  const push = (spec) => {
    if (!spec || !spec.name || seen.has(spec.name)) return;
    seen.add(spec.name);
    merged.push(spec);
  };

  if (mode === "code") {
    for (const s of WORKSPACE_TOOL_SPECS) push(s);
  } else if (workspaceAvailable) {
    const terminalTool = WORKSPACE_TOOL_SPECS.find((spec) => spec.name === "run_command");
    if (terminalTool) push(terminalTool);
  }
  for (const s of GIZMO_WEB_TOOL_DEFINITIONS) push(s);
  for (const s of MEDIA_TOOL_DEFINITIONS) push(s);
  for (const s of BROWSER_TOOL_DEFINITIONS) push(s);
  for (const s of SKILL_TOOL_SPECS) push(s);
  if (skydiveEnabled) {
    for (const s of SKYDIVE_TOOL_DEFINITIONS) push(s);
  }
  return merged;
}

function buildSystemPrompt({
  mode = "code",
  effort = "medium",
  workspacePath = "",
  repoPath = "",
  repoSnapshot = null,
  projectInstructions = [],
  activeSkills = null,
  skillsPrompt = "",
  toolSpecs = null,
  skydiveEnabled = false,
  browserAgentEnabled = false,
  goalModeEnabled = false,
  approvalMode = "auto_edit",
  osPlatform = process.platform,
  username = "",
  role = "",
} = {}) {
  const normalizedMode = mode === "work" ? "work" : "code";
  const resolvedSpecs = Array.isArray(toolSpecs) && toolSpecs.length
    ? toolSpecs
    : getToolSpecsForMode(normalizedMode, { skydiveEnabled });
  const resolvedSkills =
    activeSkills !== null && activeSkills !== undefined
      ? activeSkills
      : skillsPrompt || buildActiveSkillsPrompt(undefined, [], { mode: normalizedMode });

  return buildEliteSystemPrompt({
    mode: normalizedMode,
    repoPath: repoPath || workspacePath || "",
    repoSnapshot,
    projectInstructions,
    activeSkills: resolvedSkills,
    toolSpecs: resolvedSpecs,
    skydiveEnabled: Boolean(skydiveEnabled),
    browserAgentEnabled: Boolean(browserAgentEnabled),
    goalModeEnabled: Boolean(goalModeEnabled),
    approvalMode,
    effort,
    osPlatform,
    username,
    role,
  });
}

function canonicalToolName(rawName) {
  const key = String(rawName || "").trim();
  if (!key) return "";
  const lower = key.toLowerCase();
  return TOOL_ALIASES[lower] || key;
}

function normalizeToolParams(toolName, rawParams) {
  let params = {};
  if (typeof rawParams === "string" && rawParams.trim()) {
    const parsed = tryParseLenientJson(rawParams);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      params = { ...parsed };
    }
  } else if (rawParams && typeof rawParams === "object" && !Array.isArray(rawParams)) {
    params = { ...rawParams };
  }

  // Common path aliases
  if (params.path === undefined) {
    const altPath = params.file_path ?? params.filepath ?? params.filename ?? params.file;
    if (altPath !== undefined) params.path = altPath;
  }
  // Directory aliases for list_files / find_files
  if ((toolName === "list_files" || toolName === "find_files") && params.dir === undefined) {
    const altDir = params.directory ?? params.folder ?? params.cwd ?? params.path;
    if (altDir !== undefined) params.dir = altDir;
  }
  // Shell command aliases
  if (toolName === "run_command" && params.command === undefined) {
    const altCmd = params.cmd ?? params.script ?? params.shell;
    if (altCmd !== undefined) params.command = altCmd;
  }
  // Edit aliases
  if (toolName === "edit_file") {
    if (params.target === undefined) {
      const altTarget = params.old_str ?? params.old_text ?? params.old ?? params.find ?? params.search;
      if (altTarget !== undefined) params.target = altTarget;
    }
    if (params.replacement === undefined) {
      const altRep = params.new_str ?? params.new_text ?? params.new ?? params.replace;
      if (altRep !== undefined) params.replacement = altRep;
    }
  }
  // Search aliases
  if ((toolName === "grep_search" || toolName === "search_code") && params.query === undefined) {
    const altQ = params.pattern ?? params.search_term ?? params.text ?? params.regex_pattern;
    if (altQ !== undefined) params.query = altQ;
  }
  return params;
}

function tryParseLenientJson(rawStr) {
  const s = String(rawStr || "").trim();
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    // Strip markdown code fence if wrapped inside XML
    const unfenced = s
      .replace(/^```(?:json|tool_call|tool)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    if (unfenced !== s) {
      try {
        return JSON.parse(unfenced);
      } catch {
        // continue
      }
    }
    // Strip trailing commas before } or ] and escape bare newlines inside strings
    let repaired = unfenced.replace(/,\s*([}\]])/g, "$1");
    let out = "";
    let inString = false;
    let escaped = false;
    for (let i = 0; i < repaired.length; i++) {
      const ch = repaired[i];
      if (inString) {
        if (escaped) {
          out += ch;
          escaped = false;
        } else if (ch === "\\") {
          out += ch;
          escaped = true;
        } else if (ch === '"') {
          out += ch;
          inString = false;
        } else if (ch === "\n") {
          out += "\\n";
        } else if (ch === "\r") {
          out += "\\r";
        } else if (ch === "\t") {
          out += "\\t";
        } else {
          out += ch;
        }
      } else {
        if (ch === '"') inString = true;
        out += ch;
      }
    }
    try {
      return JSON.parse(out);
    } catch {
      return null;
    }
  }
}

function coerceParsedToToolCalls(parsed, allowedSet, { requireKnown = false } = {}) {
  if (!parsed) return [];
  if (Array.isArray(parsed)) {
    const list = [];
    for (const item of parsed) {
      list.push(...coerceParsedToToolCalls(item, allowedSet, { requireKnown }));
    }
    return list;
  }
  if (typeof parsed !== "object") return [];

  // OpenAI-style wrapper: { tool_calls: [...] }
  if (Array.isArray(parsed.tool_calls)) {
    return coerceParsedToToolCalls(parsed.tool_calls, allowedSet, { requireKnown });
  }

  let rawTool = "";
  let rawParams = null;

  if (typeof parsed.tool === "string") {
    rawTool = parsed.tool;
    rawParams = parsed.params ?? parsed.arguments ?? parsed.args ?? parsed.input ?? {};
  } else if (typeof parsed.name === "string" && (parsed.params !== undefined || parsed.arguments !== undefined || parsed.args !== undefined || parsed.input !== undefined)) {
    rawTool = parsed.name;
    rawParams = parsed.params ?? parsed.arguments ?? parsed.args ?? parsed.input ?? {};
  } else if (parsed.function && typeof parsed.function === "object" && typeof parsed.function.name === "string") {
    rawTool = parsed.function.name;
    rawParams = parsed.function.arguments ?? parsed.function.params ?? parsed.function.args ?? {};
  } else if (typeof parsed.action === "string" && parsed.action_input !== undefined) {
    rawTool = parsed.action;
    rawParams = parsed.action_input;
  } else if (typeof parsed.tool_name === "string") {
    rawTool = parsed.tool_name;
    rawParams = parsed.params ?? parsed.arguments ?? parsed.args ?? parsed.parameters ?? {};
  }

  if (!rawTool) return [];
  const canonical = canonicalToolName(rawTool);
  if (requireKnown && allowedSet && !allowedSet.has(canonical) && !allowedSet.has(rawTool)) {
    return [];
  }

  // If the model placed extra keys flat at the top level alongside "tool" without nesting in "params"
  const metaKeys = new Set(["tool", "tool_name", "name", "params", "arguments", "args", "input", "parameters", "function", "action", "action_input", "type", "id"]);
  const normalizedParams = normalizeToolParams(canonical, rawParams);
  if (Object.keys(normalizedParams).length === 0) {
    const flatExtras = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!metaKeys.has(k)) flatExtras[k] = v;
    }
    if (Object.keys(flatExtras).length > 0) {
      return [{ tool: canonical, params: normalizeToolParams(canonical, flatExtras) }];
    }
  }
  return [{ tool: canonical, params: normalizedParams }];
}

function scanBalancedJsonSpans(text) {
  const spans = [];
  const s = String(text || "");
  let i = 0;
  while (i < s.length) {
    const open = s[i];
    if (open !== "{" && open !== "[") {
      i++;
      continue;
    }
    const close = open === "{" ? "}" : "]";
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let j = i; j < s.length; j++) {
      const ch = s[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
      } else {
        if (ch === '"') inString = true;
        else if (ch === open) depth++;
        else if (ch === close) {
          depth--;
          if (depth === 0) {
            end = j + 1;
            break;
          }
        }
      }
    }
    if (end > i) {
      spans.push({ start: i, end, raw: s.slice(i, end) });
      i = end;
    } else {
      i++;
    }
  }
  return spans;
}

function overlaps(start, end, ranges) {
  for (const r of ranges) {
    if (start < r.end && end > r.start) return true;
  }
  return false;
}

function stripSpans(text, ranges) {
  if (!ranges.length) return String(text || "").trim();
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  let out = "";
  let cursor = 0;
  for (const r of sorted) {
    if (r.start > cursor) out += text.slice(cursor, r.start);
    cursor = Math.max(cursor, r.end);
  }
  if (cursor < text.length) out += text.slice(cursor);
  return out
    .replace(/<\/?(?:tool_call|function_call|tool_use|invoke)>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extracts ALL tool calls from a model reply across every common format:
 * - XML tags: <tool_call>, <function_call>, <tool_use>, <invoke>, <|tool_call|>, [TOOL_CALL]
 * - Unclosed trailing <tool_call>{...}
 * - Fenced JSON code blocks (```json ... ```, ```tool_call ... ```)
 * - Bare JSON objects/arrays (e.g. {"tool":"list_files","params":{"dir":"."}})
 *
 * Returns { calls: Array<{ tool, params }>, cleanText: string }.
 */
function extractToolCalls(text, allowedTools = null) {
  const raw = String(text || "");
  if (!raw.trim()) return { calls: [], cleanText: "" };

  const allowedSet = new Set(ALL_KNOWN_TOOLS);
  if (allowedTools) {
    for (const t of allowedTools) {
      const name = typeof t === "string" ? t : t?.name;
      if (name) allowedSet.add(canonicalToolName(name));
    }
  }

  const found = []; // { start, end, calls }
  const takenRanges = [];

  // 1. Explicit XML / delimiter-wrapped tool calls (highest priority, multiple supported)
  const tagPatterns = [
    /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi,
    /<function_call>\s*([\s\S]*?)\s*<\/function_call>/gi,
    /<tool_use>\s*([\s\S]*?)\s*<\/tool_use>/gi,
    /<invoke>\s*([\s\S]*?)\s*<\/invoke>/gi,
    /<\|tool_call\|>\s*([\s\S]*?)\s*<\|\/tool_call\|>/gi,
    /\[TOOL_CALL\]\s*([\s\S]*?)\s*\[\/TOOL_CALL\]/gi,
  ];
  for (const re of tagPatterns) {
    let m;
    while ((m = re.exec(raw)) !== null) {
      const start = m.index;
      const end = m.index + m[0].length;
      if (overlaps(start, end, takenRanges)) continue;
      const parsed = tryParseLenientJson(m[1]);
      let calls = coerceParsedToToolCalls(parsed, allowedSet, { requireKnown: false });
      if (!calls.length) {
        // Sometimes multiple JSON objects sit inside one <tool_call>...</tool_call>
        for (const span of scanBalancedJsonSpans(m[1])) {
          const p = tryParseLenientJson(span.raw);
          calls.push(...coerceParsedToToolCalls(p, allowedSet, { requireKnown: false }));
        }
      }
      if (calls.length) {
        found.push({ start, end, calls });
        takenRanges.push({ start, end });
      }
    }
  }

  // 2. Unclosed <tool_call> / <function_call> at the end of a response (truncated or missing closing tag)
  const unclosedRe = /<(?:tool_call|function_call|tool_use)>\s*([\s\S]+)$/i;
  const unclosedMatch = raw.match(unclosedRe);
  if (unclosedMatch) {
    const start = unclosedMatch.index;
    const end = raw.length;
    if (!overlaps(start, end, takenRanges)) {
      const inner = unclosedMatch[1];
      const spans = scanBalancedJsonSpans(inner);
      const calls = [];
      for (const span of spans) {
        const parsed = tryParseLenientJson(span.raw);
        calls.push(...coerceParsedToToolCalls(parsed, allowedSet, { requireKnown: false }));
      }
      if (calls.length) {
        found.push({ start, end, calls });
        takenRanges.push({ start, end });
      }
    }
  }

  // 3. Fenced JSON / tool_call blocks whose JSON names a known tool
  const fenceRe = /```(?:json|tool_call|tool|javascript|js)?\s*\n([\s\S]*?)```/gi;
  let fm;
  while ((fm = fenceRe.exec(raw)) !== null) {
    const start = fm.index;
    const end = fm.index + fm[0].length;
    if (overlaps(start, end, takenRanges)) continue;
    const body = fm[1].trim();
    const parsed = tryParseLenientJson(body);
    let calls = coerceParsedToToolCalls(parsed, allowedSet, { requireKnown: true });
    if (!calls.length) {
      for (const span of scanBalancedJsonSpans(body)) {
        const p = tryParseLenientJson(span.raw);
        calls.push(...coerceParsedToToolCalls(p, allowedSet, { requireKnown: true }));
      }
    }
    if (calls.length) {
      found.push({ start, end, calls });
      takenRanges.push({ start, end });
    }
  }

  // 4. Bare JSON objects/arrays anywhere in the reply (e.g. {"tool":"list_files","params":{"dir":"."}})
  //    Strictly validated against allowedSet so prose JSON examples are never misfired.
  for (const span of scanBalancedJsonSpans(raw)) {
    if (overlaps(span.start, span.end, takenRanges)) continue;
    if (!/"(?:tool|tool_name|name|function|action|tool_calls)"\s*:/.test(span.raw)) continue;
    const parsed = tryParseLenientJson(span.raw);
    const calls = coerceParsedToToolCalls(parsed, allowedSet, { requireKnown: true });
    if (calls.length) {
      found.push({ start: span.start, end: span.end, calls });
      takenRanges.push({ start: span.start, end: span.end });
    }
  }

  found.sort((a, b) => a.start - b.start);
  const allCalls = found.flatMap((f) => f.calls);
  const cleanText = stripSpans(raw, takenRanges);
  return { calls: allCalls, cleanText };
}

/** Backwards-compatible helper returning the first extracted tool call (or null). */
function extractToolCall(text, allowedTools = null) {
  const { calls, cleanText } = extractToolCalls(text, allowedTools);
  if (!calls.length) return null;
  return {
    tool: calls[0].tool,
    params: calls[0].params,
    preamble: cleanText,
  };
}

/**
 * Buffers streamed tokens so raw tool-call XML or bare tool JSON never flashes
 * into the visible chat bubble while prose streams smoothly.
 */
function createStreamSanitizer(emitToken) {
  let full = "";
  let emittedLen = 0;
  let suppressed = false;

  const TOOL_START_PATTERNS = [
    /<tool_call\b/i,
    /<function_call\b/i,
    /<tool_use\b/i,
    /<invoke\b/i,
    /<\|tool_call\|>/i,
    /\[TOOL_CALL\]/i,
    /```(?:tool_call|tool)\b/i,
    /(?:^|\n)\s*\{\s*"(?:tool|tool_name|function|tool_calls)"\s*:/,
    /(?:^|\n)\s*\{\s*"name"\s*:\s*"[a-z0-9_]+"[\s\S]{0,40}"(?:params|arguments|args|input)"\s*:/i,
    /(?:^|\n)\s*```json\s*\n\s*\{\s*"(?:tool|tool_name|name|function)"\s*:/i,
  ];

  // Hold back a small tail when the tail could be the opening prefix of a tool marker
  const TAIL_HOLD_RE = /(<[a-z_|[\]]*|```[a-z_]*\s*\n?\s*\{?|\n\s*\{\s*(?:"(?:t|to|too|tool|n|na|nam|name|f|fu|fun|func|a|ac|act)[^"]*"?\s*:?\s*)?)$/i;

  return {
    push(tok) {
      if (!tok) return;
      full += tok;
      if (suppressed) return;

      for (const re of TOOL_START_PATTERNS) {
        const m = full.match(re);
        if (m) {
          const safeEnd = m.index;
          if (safeEnd > emittedLen) {
            emitToken(full.slice(emittedLen, safeEnd));
            emittedLen = safeEnd;
          }
          suppressed = true;
          return;
        }
      }

      let safeEnd = full.length;
      const tailSlice = full.slice(Math.max(emittedLen, full.length - 64));
      const holdMatch = tailSlice.match(TAIL_HOLD_RE);
      if (holdMatch && holdMatch[0].length > 0) {
        safeEnd = full.length - holdMatch[0].length;
      }

      if (safeEnd > emittedLen) {
        emitToken(full.slice(emittedLen, safeEnd));
        emittedLen = safeEnd;
      }
    },
    flush() {
      if (suppressed) return;
      if (full.length > emittedLen) {
        emitToken(full.slice(emittedLen));
        emittedLen = full.length;
      }
    },
    wasSuppressed() {
      return suppressed;
    },
  };
}

function stripInlineThinking(text) {
  return String(text || "").replace(
    /<(?:think|analysis|reasoning)\b[^>]*>[\s\S]*?(?:<\/(?:think|analysis|reasoning)\s*>|$)/gi,
    "",
  );
}

function createInlineThinkingRouter(emitText, emitThought) {
  let buffer = "";
  let insideThought = false;
  const openTag = /<(?:think|analysis|reasoning)\b[^>]*>/i;
  const closeTag = /<\/(?:think|analysis|reasoning)\s*>/i;
  const markerTail = 16;

  const drain = (final = false) => {
    while (buffer) {
      if (insideThought) {
        const closing = buffer.match(closeTag);
        if (closing) {
          if (closing.index > 0) emitThought(buffer.slice(0, closing.index));
          buffer = buffer.slice(closing.index + closing[0].length);
          insideThought = false;
          continue;
        }
        if (final) {
          emitThought(buffer);
          buffer = "";
          return;
        }
        const safeLength = Math.max(0, buffer.length - markerTail);
        if (safeLength) {
          emitThought(buffer.slice(0, safeLength));
          buffer = buffer.slice(safeLength);
        }
        return;
      }

      const opening = buffer.match(openTag);
      if (opening) {
        if (opening.index > 0) emitText(buffer.slice(0, opening.index));
        buffer = buffer.slice(opening.index + opening[0].length);
        insideThought = true;
        continue;
      }
      if (final) {
        emitText(buffer);
        buffer = "";
        return;
      }
      const safeLength = Math.max(0, buffer.length - markerTail);
      if (safeLength) {
        emitText(buffer.slice(0, safeLength));
        buffer = buffer.slice(safeLength);
      }
      return;
    }
  };

  return {
    push(token) {
      if (!token) return;
      buffer += String(token);
      drain();
    },
    flush() {
      drain(true);
    },
  };
}

function formatUserMessageWithAttachments(userMessage, attachments = []) {
  const baseText = String(userMessage || "");
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return { role: "user", content: baseText };
  }

  const blocks = [];
  let imageDataUrl = null;
  let remainingChars = 24000;

  for (const att of attachments) {
    if (!att || typeof att !== "object") continue;
    const name = String(att.name || att.path || "attachment");
    if (att.dataUrl && String(att.dataUrl).startsWith("data:image/")) {
      if (!imageDataUrl) {
        imageDataUrl = att.dataUrl;
      }
      blocks.push(`[Attached ${att.kind === "screenshot" ? "screenshot" : "image"}: ${name}]`);
      continue;
    }
    if (typeof att.content === "string" && att.content.length > 0 && remainingChars > 0) {
      const chunk = att.content.slice(0, remainingChars);
      remainingChars -= chunk.length;
      const truncatedNote = att.content.length > chunk.length ? "\n... (attachment truncated)" : "";
      const pathAttr = att.path ? ` path="${String(att.path).replace(/"/g, "&quot;")}"` : "";
      blocks.push(`<attachment name="${name.replace(/"/g, "&quot;")}"${pathAttr}>\n${chunk}${truncatedNote}\n</attachment>`);
    } else {
      const meta = [att.path, att.size ? `${att.size} bytes` : ""].filter(Boolean).join(", ");
      blocks.push(`[Attached file: ${name}${meta ? ` (${meta})` : ""}]`);
    }
  }

  const content = blocks.length ? `${baseText}\n\n${blocks.join("\n\n")}`.trim() : baseText;
  const msg = { role: "user", content };
  if (imageDataUrl) msg.imageDataUrl = imageDataUrl;
  return msg;
}

async function dispatchDesktopTool(
  rawName,
  params,
  {
    workspacePath, settings = {}, onEvent, skydiveHandlers, BrowserWindowCtor,
    mode = "code", skillCatalog, seenProjectInstructions, signal, onCommandOutput,
  } = {},
) {
  const name = canonicalToolName(rawName);
  const args = normalizeToolParams(name, params);

  switch (name) {
    case "list_skills": {
      const catalog = skillCatalog || getSkillCatalog({ workspacePath, mode });
      return { ok: true, result: listSkillsForQuery(catalog, args.query, args.limit) };
    }
    case "read_skill": {
      const catalog = skillCatalog || getSkillCatalog({ workspacePath, mode });
      const result = readSkill(catalog, args.id, workspacePath, args.offset, args.max_chars);
      onEvent?.({ type: "skill_read", skill: { id: result.id, name: result.name, source: result.source } });
      return { ok: true, result };
    }
    case "web_search":
      return { ok: true, result: await webSearch(args.query, args.count, settings) };
    case "generate_image":
    case "generate_video":
    case "generate_music": {
      const kind = name.slice("generate_".length);
      const result = await createMediaClient(settings).generate({ ...args, kind }, {
        signal,
        onProgress: (job) => onCommandOutput?.({
          stream: "stdout",
          text: `${job.status} · ${job.current_step || job.message || "media generation"}\n`,
        }),
      });
      return { ok: true, result: { id: result.id, status: result.status, outputs: result.outputs || [] } };
    }
    case "wikipedia":
      return { ok: true, result: await wikipediaLookup(args.query) };
    case "weather":
      return { ok: true, result: await weatherLookup(args.location) };
    case "calculator":
      return { ok: true, result: safeCalculate(args.expression) };
    case "unit_convert":
      return { ok: true, result: convertUnits(args.value, args.from, args.to) };
    case "current_datetime":
      return { ok: true, result: getDateTime(args.timezone) };
    case "system_stats":
      return { ok: true, result: getSystemStats() };
    case "memory_save":
      return { ok: true, result: await addMemory(args.fact || args.text, settings) };
    case "memory_search":
      return { ok: true, result: await searchMemory(args.query || "", settings) };
    case "browser_test_feature":
      return {
        ok: true,
        result: await browserTestFeature(args, { settings, onEvent, BrowserWindowCtor }),
      };
    case "browser_research":
      return {
        ok: true,
        result: await browserResearch(args, { settings, onEvent, BrowserWindowCtor }),
      };
    case "agent_browser_run":
      return {
        ok: true,
        result: await agentBrowserRun(args, { settings, onEvent, BrowserWindowCtor }),
      };
    case "skydive_run": {
      const goal = String(args.goal || "").trim();
      onEvent?.({
        type: "skydive_activated",
        tool: "skydive_run",
        goal,
        executionMode: args.execution_mode || settings?.skydive?.executionMode || "act",
        status: "running",
      });
      if (!goal) return { ok: false, error: "skydive_run requires a goal" };
      if (typeof skydiveHandlers?.run === "function") {
        const res = await skydiveHandlers.run({
          goal,
          executionMode: args.execution_mode,
          typingSpeed: args.typing_speed,
        });
        return { ok: true, result: res || { started: true, goal } };
      }
      return { ok: false, error: "Skydive desktop controller is not available in this runtime." };
    }
    case "skydive_screenshot": {
      onEvent?.({
        type: "skydive_activated",
        tool: "skydive_screenshot",
        goal: "Capture desktop screen",
        status: "running",
      });
      if (typeof skydiveHandlers?.screenshot === "function") {
        const shot = await skydiveHandlers.screenshot();
        return {
          ok: true,
          result: {
            captured: true,
            width: shot?.width,
            height: shot?.height,
            hasDataUrl: Boolean(shot?.dataUrl),
          },
        };
      }
      return { ok: false, error: "Skydive screen capture is not available in this runtime." };
    }
    case "create_artifact": {
      const artifact = {
        id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: String(args.title || "Untitled Artifact"),
        kind: String(args.kind || "markdown"),
        content: String(args.content || ""),
        createdAt: new Date().toISOString(),
      };
      onEvent?.({ type: "artifact", artifact });
      return { ok: true, result: { created: true, id: artifact.id, title: artifact.title } };
    }
    case "goal_plan":
    case "set_goal_plan": {
      const steps = Array.isArray(args.steps)
        ? args.steps.map((s, idx) =>
            typeof s === "string"
              ? { id: `st-${idx}`, text: s, status: "pending" }
              : {
                  id: s.id || `st-${idx}`,
                  text: String(s.text || s.label || ""),
                  status: ["pending", "in_progress", "done"].includes(s.status)
                    ? s.status
                    : "pending",
                },
          )
        : [];
      const plan = {
        title: String(args.title || "Active Goal"),
        steps,
        updatedAt: Date.now(),
      };
      onEvent?.({ type: "goal_plan", plan });
      return { ok: true, result: { updated: true, stepCount: steps.length } };
    }
    default: {
      if (WORKSPACE_TOOL_NAMES.has(name) && name !== "fetch_url" && !workspacePath) {
        return {
          ok: false,
          error:
            "No repository folder is currently open in Gizmo Desktop. Tell the user to click 'Open folder' in the top bar so you can inspect and edit their repo.",
        };
      }
      const scopedPaths = ["read_file", "file_outline", "write_file", "edit_file", "multi_edit", "revert_file"];
      const targets = name === "apply_patch"
        ? inspectUnifiedPatch(workspacePath, args.patch).files
        : args.path && scopedPaths.includes(name) ? [args.path] : [];
      const instructions = [...new Map(targets.flatMap((target) =>
        readProjectInstructions(workspacePath, target, { file: true, includeRoot: false }))
        .map((item) => [item.path, item])).values()];
      const edits = ["write_file", "edit_file", "multi_edit", "apply_patch", "revert_file"];
      if (seenProjectInstructions instanceof Set && edits.includes(name)) {
        const unread = instructions.filter((item) => !seenProjectInstructions.has(item.path));
        if (unread.length) {
          unread.forEach((item) => seenProjectInstructions.add(item.path));
          return {
            ok: false,
            error: "Review the project instructions for this file, then retry the edit.",
            result: { projectInstructions: unread },
          };
        }
      }
      const result = await executeWorkspaceTool(name, args, workspacePath, { signal, onOutput: onCommandOutput });
      if (result?.ok && result.result && instructions.length) {
        const newInstructions = seenProjectInstructions instanceof Set
          ? instructions.filter((item) => !seenProjectInstructions.has(item.path)) : instructions;
        if (seenProjectInstructions instanceof Set) {
          newInstructions.forEach((item) => seenProjectInstructions.add(item.path));
        }
        if (newInstructions.length) result.result = { projectInstructions: newInstructions, ...result.result };
      }
      return result;
    }
  }
}

/**
 * Detects false "I can't run code / no access to environment" LLM disclaimers
 * when the model actually HAS live workspace/shell/browser tools available.
 */
function looksLikeFalseCapabilityRefusal(text) {
  const s = String(text || "");
  if (!s.trim()) return false;
  const patterns = [
    /\b(?:i\s+)?(?:can(?:'t|not)|unable\s+to|do\s+not\s+have\s+(?:the\s+)?ability\s+to)\s+(?:run|execute|test|edit|modify|write|access|inspect)\s+(?:the\s+)?(?:code|files?|commands?|terminal|shell|tests?|live\s+features?|this\s+repo|local)/i,
    /\bwithout\s+access\s+to\s+(?:the\s+)?(?:actual\s+|local\s+|live\s+)?(?:environment|filesystem|files?|terminal|shell|codebase|repo|machine)/i,
    /\b(?:i\s+)?do(?:n't|\s+not)\s+have\s+(?:direct\s+|live\s+|local\s+)?access\s+to\s+(?:your\s+|the\s+)?(?:environment|filesystem|files?|terminal|shell|computer|machine|local)/i,
    /\bas\s+an?\s+(?:ai|language\s+model)[^.\n]{0,60}(?:can(?:'t|not)|unable\s+to)\s+(?:run|execute|edit|modify|access)/i,
  ];
  return patterns.some((re) => re.test(s));
}

function looksLikeUnexecutedActionPromise(userText, assistantText) {
  const request = String(userText || "").trim();
  const reply = String(assistantText || "").trim();
  if (!request || !reply) return false;
  if (/^(?:how (?:do i|can i|would i|to)|what|why|explain|tell me|could you (?:explain|tell me)|can you (?:explain|tell me)|is it possible to|would it be possible to)\b/i.test(request)) return false;
  const asksForAction = /\b(?:fix|edit|change|update|create|build|run|test|open|search|find|read|inspect|verify|install|launch|write|save|move|copy|delete|remove|organize|configure|implement|add|set up|publish|submit|send)\b/i.test(request);
  const promisesAction = /\b(?:(?:i|we)(?:\s+(?:will|am going to|are going to|can now)|['’]ll)|let me\s+(?:check|inspect|read|edit|fix|open|run|test|create|update|build|write|search|find|install|launch))\b/i.test(reply);
  return asksForAction && promisesAction;
}

async function runAgentTurn({
  settings = {},
  mode = "code",
  effort = "medium",
  provider,
  model,
  workspacePath = "",
  history = [],
  userMessage = "",
  attachments = [],
  skydiveEnabled = false,
  browserAgentEnabled = false,
  goalModeEnabled = false,
  onEvent,
  requestApproval,
  skydiveHandlers,
  BrowserWindowCtor,
  signal,
  chatCompletionFn = chatCompletion,
  skillBaseDir,
  allowedToolNames,
}) {
  const normalizedMode = mode === "work" ? "work" : "code";
  const effectiveSkydive = Boolean(skydiveEnabled || settings?.skydive?.enabled);
  const approvalMode = settings?.code?.approvalMode || "auto_edit";

  let repoSnapshot = null;
  if (normalizedMode === "code" && workspacePath && typeof getWorkspaceSnapshot === "function") {
    try {
      repoSnapshot = await getWorkspaceSnapshot(workspacePath);
    } catch {
      repoSnapshot = null;
    }
  }

  let skillCatalog = [];
  try {
    skillCatalog = getSkillCatalog({ baseDir: skillBaseDir, workspacePath, mode: normalizedMode });
  } catch {
    // The conversation can still proceed if the local skills directory is unavailable.
  }
  const activeSkills = selectSkills(skillCatalog, skillQueryForTurn(userMessage, history), workspacePath);
  const projectInstructions = normalizedMode === "code" ? readProjectInstructions(workspacePath) : [];
  const seenProjectInstructions = new Set(projectInstructions.map((item) => item.path));
  onEvent?.({ type: "skills_selected", skills: activeSkills.map(({ id, name, source }) => ({ id, name, source })) });

  const allowedTools = Array.isArray(allowedToolNames) ? new Set(allowedToolNames.map(canonicalToolName)) : null;
  const toolSpecs = getToolSpecsForMode(normalizedMode, {
    skydiveEnabled: effectiveSkydive,
    workspaceAvailable: Boolean(workspacePath),
  })
    .filter((spec) => !allowedTools || allowedTools.has(canonicalToolName(spec.name)));
  const systemPrompt = buildSystemPrompt({
    mode: normalizedMode,
    effort,
    workspacePath,
    repoPath: workspacePath,
    repoSnapshot,
    projectInstructions,
    activeSkills,
    toolSpecs,
    skydiveEnabled: effectiveSkydive,
    browserAgentEnabled: Boolean(browserAgentEnabled),
    goalModeEnabled: Boolean(goalModeEnabled),
    approvalMode,
    osPlatform: process.platform,
    username: settings?.gizmoUsername || "",
    role: settings?.gizmoRole || "",
  });

  const userTurnMsg = formatUserMessageWithAttachments(userMessage, attachments);
  const messages = [
    { role: "system", content: systemPrompt },
    ...(Array.isArray(history) ? history : []).map((m) => {
      let content = String(m.content || "");
      if (m.role === "assistant" && m.stopReason && Array.isArray(m.toolCalls)) {
        const actions = m.toolCalls.slice(-20).map((call) => ({
          tool: call.tool, status: call.status, path: call.params?.path || undefined,
        }));
        content += "\n\nPrevious turn's tool actions " + JSON.stringify(actions);
      }
      return { role: m.role, content };
    }),
    userTurnMsg,
  ];
  const turnStart = messages.length - 1;
  const roundSummaries = new Map();
  const scopedInstructionMemory = new Map();
  let contextNotified = false;
  const modelMessages = () => {
    const result = compactAgentMessages(messages, {
      turnStart, summaries: roundSummaries, scopedInstructions: [...scopedInstructionMemory.values()],
      maxChars: settings?.code?.contextBudgetChars,
    });
    if (result.compacted && !contextNotified) {
      contextNotified = true;
      onEvent?.({ type: "context_compacted" });
    }
    return result.messages;
  };

  // Generous multi-step autonomy in Code Mode and Goal Mode
  const maxRounds = normalizedMode === "code"
    ? goalModeEnabled
      ? 22
      : 16
    : goalModeEnabled
      ? 14
      : 8;

  let finalReply = "";
  let stopReason = null;
  let modelRecovery;
  let allThinking = "";
  const toolCalls = [];
  const mutatingEditTools = new Set(["write_file", "edit_file", "multi_edit", "apply_patch", "revert_file", "run_command"]);
  let effectiveApprovalMode = approvalMode;
  let refusalNudgeUsed = false;
  let executionNudgeUsed = false;
  let nativeToolsAvailable = true;
  const advertisedNames = new Set(toolSpecs.map((spec) => canonicalToolName(spec.name)));

  for (let round = 0; round < maxRounds; round++) {
    if (signal?.aborted) {
      stopReason = "cancelled";
      finalReply = "Stopped by user. Completed actions are preserved.";
      break;
    }
    onEvent?.({ type: "round_start", round });

    let roundText = "";
    const sanitizer = createStreamSanitizer((safeTok) => {
      roundText += safeTok;
      onEvent?.({ type: "token", token: safeTok, round });
    });
    const inlineThinking = createInlineThinkingRouter(
      (token) => sanitizer.push(token),
      (thoughtTok) => {
        if (!thoughtTok) return;
        allThinking += thoughtTok;
        onEvent?.({ type: "thinking", token: thoughtTok, round });
      },
    );

    let reply;
    let nativeResponse = null;
    try {
      reply = await chatCompletionFn({
        settings,
        provider,
        model,
        messages: modelMessages(),
        effort,
        useWebChat: false,
        toolSpecs: nativeToolsAvailable ? toolSpecs : undefined,
        onNativeResponse: (response) => { nativeResponse = response; },
        onNativeToolsUnsupported: () => { nativeToolsAvailable = false; },
        signal,
        onThought: (thoughtTok) => {
          if (!thoughtTok) return;
          allThinking += thoughtTok;
          onEvent?.({ type: "thinking", token: thoughtTok, round });
        },
        onToken: (tok) => inlineThinking.push(tok),
      });
    } catch (error) {
      inlineThinking.flush();
      if (signal?.aborted) {
        stopReason = "cancelled";
        finalReply = "Stopped by user. Completed actions are preserved.";
        break;
      }
      stopReason = "model_error";
      modelRecovery = error?.modelRecovery;
      const progress = toolCalls.length
        ? "Completed tool actions are preserved. Review the tool results and continue when ready."
        : "You can retry when ready.";
      finalReply = (roundText ? roundText.trim() + "\n\n" : "") +
        "The model stopped before finishing. " + progress + "\n\n" + String(error?.message || error);
      break;
    }

    inlineThinking.flush();
    const responseText = stripInlineThinking(reply);
    const { calls, cleanText } = nativeResponse ? {
      calls: nativeResponse.calls.map((call) => {
        const tool = canonicalToolName(call.name);
        return { tool, params: normalizeToolParams(tool, call.args) };
      }),
      cleanText: stripInlineThinking(nativeResponse.text),
    } : extractToolCalls(responseText, toolSpecs);
    if (!calls.length) {
      if (!String(cleanText || responseText || "").trim()) {
        stopReason = "model_error";
        finalReply = "The model returned an empty response. Review the progress and continue when ready.";
        break;
      }
      // Automatically catch and correct false "I can't run code / no environment access" refusals in Code Mode
      if (
        normalizedMode === "code" &&
        workspacePath &&
        !refusalNudgeUsed &&
        round + 1 < maxRounds &&
        looksLikeFalseCapabilityRefusal(cleanText || responseText)
      ) {
        refusalNudgeUsed = true;
        messages.push({ role: "assistant", content: responseText });
        messages.push({
          role: "user",
          content: [
            `CORRECTION: You DO have live local access to this computer and repository (${workspacePath}) right now!`,
            "Do NOT claim you cannot run code, edit files, or test live features.",
            "Immediately call your real tools using `<tool_call>{\"tool\":\"...\",\"params\":{...}}</tool_call>` — e.g.:",
            '- Read code: `<tool_call>{"tool":"read_file","params":{"path":"..."}}</tool_call>`',
            '- Search code: `<tool_call>{"tool":"grep_search","params":{"query":"..."}}</tool_call>`',
            '- Edit code: `<tool_call>{"tool":"edit_file","params":{"path":"...","target":"...","replacement":"..."}}</tool_call>`',
            '- Run commands/tests: `<tool_call>{"tool":"run_command","params":{"command":"..."}}</tool_call>`',
            '- Test web UIs: `<tool_call>{"tool":"browser_test_feature","params":{"url":"http://localhost:...","check_console":true}}</tool_call>`',
            "Execute the needed tool(s) right now instead of speculating.",
          ].join("\n"),
        });
        continue;
      }

      // Some local models answer with a promise instead of entering the tool
      // loop. Correct that once on the initial response so requested work starts
      // with a real tool call rather than an unexecuted plan.
      if (
        round === 0 &&
        round + 1 < maxRounds &&
        !executionNudgeUsed &&
        toolSpecs.length > 0 &&
        looksLikeUnexecutedActionPromise(userMessage, cleanText || responseText)
      ) {
        executionNudgeUsed = true;
        onEvent?.({ type: "agent_status", message: "Starting the requested work with a real tool call…" });
        messages.push({ role: "assistant", content: String(responseText || cleanText || "") });
        messages.push({
          role: "user",
          content: "You promised to perform the requested task but did not call a tool. Start the work now with the single most useful real tool call from the available tool list. Do not send another promise, plan, or explanation.",
        });
        continue;
      }

      sanitizer.flush();
      finalReply = cleanText || responseText.trim();
      break;
    }

    // Replace streamed text for this round with the sanitized prose preamble (no raw JSON)
    onEvent?.({ type: "round_text", text: cleanText, round });

    const roundResults = [];
    const canParallelize = calls.length > 1 && calls.every((c) => !MUTATING_TOOLS.has(c.tool));

    const executeSingleCall = async (call, callIdx) => {
      const callId = `tc-${Date.now()}-${round}-${callIdx}`;
      const startedAt = Date.now();
      const entry = {
        id: callId,
        tool: call.tool,
        params: call.params,
        status: "running",
        startedAt,
        durationMs: 0,
        result: null,
      };
      toolCalls.push(entry);

      if ((allowedTools && !allowedTools.has(call.tool)) || (nativeResponse && !advertisedNames.has(call.tool))) {
        entry.status = "error";
        entry.result = { ok: false, error: "This tool is unavailable for this turn." };
        onEvent?.({ type: "tool_result", call: { ...entry } });
        return { tool: call.tool, denied: false, result: entry.result };
      }

      const mediaApproval = MEDIA_TOOL_NAMES.has(call.tool);
      const needsApproval = mediaApproval || (
        typeof requestApproval === "function" &&
        (((normalizedMode === "code" || call.tool === "run_command") &&
          effectiveApprovalMode === "suggest" && mutatingEditTools.has(call.tool)) ||
          (effectiveApprovalMode === "auto_edit" && call.tool === "run_command")));

      if (needsApproval) {
        entry.status = "awaiting_approval";
        onEvent?.({ type: "tool_approval_required", call: { ...entry } });
        const decision = typeof requestApproval === "function" ? await requestApproval(entry) : false;
        const approved =
          decision === true ||
          decision === "always" ||
          Boolean(decision && typeof decision === "object" && decision.approved);
        const alwaysAllow =
          decision === "always" ||
          Boolean(decision && typeof decision === "object" && decision.alwaysAllow);
        if (approved && alwaysAllow && !mediaApproval) {
          effectiveApprovalMode = "full_auto";
        }
        if (!approved) {
          entry.status = "error";
          entry.durationMs = Date.now() - startedAt;
          entry.result = { ok: false, error: "Denied by user" };
          onEvent?.({ type: "tool_result", call: { ...entry } });
          return {
            tool: call.tool,
            denied: true,
            result: entry.result,
          };
        }
        entry.status = "running";
      }

      onEvent?.({ type: "tool_start", call: { ...entry } });

      let toolResult;
      try {
        toolResult = await dispatchDesktopTool(call.tool, call.params, {
          workspacePath,
          settings,
          onEvent,
          skydiveHandlers,
          BrowserWindowCtor,
          mode: normalizedMode,
          skillCatalog,
          seenProjectInstructions,
          signal,
          onCommandOutput: (output) => onEvent?.({ type: "tool_output", id: callId, ...output }),
        });
      } catch (err) {
        toolResult = { ok: false, error: err?.message || String(err) };
      }
      for (const item of toolResult?.result?.projectInstructions || []) {
        scopedInstructionMemory.set(item.path, item);
      }
      entry.status = toolResult?.ok ? "done" : "error";
      entry.durationMs = Date.now() - startedAt;
      entry.result = toolResult;
      onEvent?.({ type: "tool_result", call: { ...entry } });

      return {
        tool: call.tool,
        denied: false,
        result: toolResult,
      };
    };

    if (canParallelize) {
      const settled = await Promise.all(calls.map((c, idx) => executeSingleCall(c, idx)));
      roundResults.push(...settled);
    } else {
      for (let idx = 0; idx < calls.length; idx++) {
        if (signal?.aborted) break;
        roundResults.push(await executeSingleCall(calls[idx], idx));
      }
    }

    if (signal?.aborted) {
      stopReason = "cancelled";
      finalReply = "Stopped by user. Completed actions are preserved.";
      break;
    }
    roundSummaries.set(messages.length, summarizeToolRound(calls, roundResults));
    messages.push({ role: "assistant", content: responseText, ...(nativeResponse ? { nativeResponse } : {}) });

    const perToolBudget = Math.max(3500, Math.floor(16000 / Math.max(1, roundResults.length)));
    const resultContents = roundResults.map((r) => {
      if (r.denied) {
        return `The user declined to approve ${r.tool}. Respect their decision and suggest an alternative or stop.`;
      }
      const serialized = JSON.stringify(r.result);
      const clipped =
        serialized.length > perToolBudget
          ? `${serialized.slice(0, perToolBudget)}... (truncated)`
          : serialized;
      return clipped;
    });
    const resultBlocks = resultContents.map((content, index) =>
      `Tool result for ${roundResults[index].tool}:\n\`\`\`json\n${content}\n\`\`\``);

    messages.push({
      role: "user",
      content: `${resultBlocks.join("\n\n")}\n\nContinue solving the user's request. When calling another tool, wrap it in <tool_call>{"tool":"...","params":{...}}</tool_call>. When you have enough information, give a clear, complete final answer.`,
      ...(nativeResponse ? { toolResults: resultContents.map((content, index) => ({
        id: nativeResponse.calls[index].id, name: nativeResponse.calls[index].name,
        providerId: nativeResponse.calls[index].providerId, content, isError: !roundResults[index].result?.ok,
      })) } : {}),
    });
  }

  // Never end with an empty reply if the tool loop hit maxRounds
  if (!finalReply && toolCalls.length > 0 && !signal?.aborted) {
    stopReason = "round_limit";
    onEvent?.({ type: "round_start", round: maxRounds });
    messages.push({
      role: "user",
      content:
        "You have completed your tool calls for this turn. Do NOT call any more tools. Provide a clear, concise, thorough final answer to the user based on all tool outputs gathered above.",
    });
    try {
      const synthesisThinking = createInlineThinkingRouter(
        (token) => onEvent?.({ type: "token", token, round: maxRounds }),
        (token) => {
          if (!token) return;
          allThinking += token;
          onEvent?.({ type: "thinking", token, round: maxRounds });
        },
      );
      const synthesis = await chatCompletionFn({
        settings, provider, model, messages: modelMessages(), effort, useWebChat: false, signal,
        onThought: (token) => {
          if (!token) return;
          allThinking += token;
          onEvent?.({ type: "thinking", token, round: maxRounds });
        },
        onToken: (token) => synthesisThinking.push(token),
      });
      synthesisThinking.flush();
      const { cleanText } = extractToolCalls(stripInlineThinking(synthesis), toolSpecs);
      finalReply = cleanText || "The model reached its step limit while working.";
    } catch (error) {
      if (signal?.aborted) throw error;
      finalReply = "The model could not summarize the completed tool actions.";
    }
    finalReply += "\n\nThis turn reached its step limit. Review the progress and continue if work remains.";
  }

  onEvent?.({
    type: "done",
    reply: finalReply,
    thinking: allThinking || undefined,
    toolCalls,
    stopReason,
    ...(modelRecovery ? { modelRecovery } : {}),
  });
  return { reply: finalReply, thinking: allThinking || undefined, toolCalls, stopReason,
    ...(modelRecovery ? { modelRecovery } : {}) };
}

module.exports = {
  TOOL_ALIASES,
  getToolSpecsForMode,
  buildSystemPrompt,
  extractToolCalls,
  extractToolCall,
  createStreamSanitizer,
  createInlineThinkingRouter,
  stripInlineThinking,
  looksLikeFalseCapabilityRefusal,
  formatUserMessageWithAttachments,
  dispatchDesktopTool,
  runAgentTurn,
};
