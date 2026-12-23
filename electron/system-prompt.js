/**
 * Antigravity / Codex-caliber System Prompt Builder for Gizmo Desktop.
 * Dynamically renders every tool spec, mode workflow, auto-activating Agent Browser
 * rules, Skydive desktop control guidance, Goal Mode checklist rules, repository
 * snapshot, and active skills without bloating tokens.
 */
const { formatProjectInstructions } = require("./project-context");

const EFFORT_GUIDANCE = {
  low: {
    label: "LOW",
    guidance: "Be fast, concise, and direct. Minimize extra deliberation and focus on the shortest correct path.",
  },
  medium: {
    label: "MEDIUM",
    guidance: "Balance speed and thoroughness. Verify key assumptions, inspect files before editing, and run targeted checks.",
  },
  high: {
    label: "HIGH",
    guidance: "Think deeply before acting. Trace edge cases, verify root causes, validate end-to-end behavior, and leave zero loose ends.",
  },
  max: {
    label: "MAX",
    guidance: "Perform exhaustive analysis, design defensively, double-check every contract and failure mode, and verify thoroughly.",
  },
};

const APPROVAL_GUIDANCE = {
  suggest: "Suggest Mode — call edit/write/shell tools directly; Gizmo Desktop automatically asks the user to approve before running.",
  auto_edit: "Auto-Edit Mode — file edits apply automatically; call `run_command` directly and Gizmo Desktop automatically pops up a 1-click Approve button for the user.",
  full_auto: "Full-Auto Mode — edits and shell commands execute autonomously without pausing (still avoid destructive/irreversible system actions).",
};

const BROWSER_TOOL_NAMES = new Set([
  "browser_test_feature",
  "browser_research",
  "agent_browser_run",
]);

const SKYDIVE_TOOL_PREFIXES = ["skydive_"];

const WORKSPACE_TOOL_NAMES = new Set([
  "list_files",
  "list_dir",
  "find_files",
  "read_file",
  "file_outline",
  "grep_search",
  "search_code",
  "edit_file",
  "multi_edit",
  "apply_patch",
  "write_file",
  "delete_file",
  "revert_file",
  "run_command",
  "git_status",
  "git_diff",
  "git_log",
]);

const GOAL_ARTIFACT_TOOL_NAMES = new Set([
  "goal_plan",
  "set_goal_plan",
  "create_artifact",
]);

function formatParamSummary(spec) {
  const params = spec.params ?? spec.parameters;
  if (!params) return "";
  if (typeof params === "string") return params.trim();
  if (typeof params !== "object") return "";

  // JSON Schema format: { type: "object", properties: { ... }, required: [...] }
  if (params.properties && typeof params.properties === "object") {
    const req = new Set(Array.isArray(params.required) ? params.required : []);
    return Object.entries(params.properties)
      .map(([k, v]) => {
        const desc = v && typeof v === "object" ? v.description || v.type || "" : String(v || "");
        const opt = req.has(k) ? "" : "?";
        return `${k}${opt}${desc ? `: ${desc}` : ""}`;
      })
      .join(", ");
  }

  // Flat map format: { path: "relative file path", start_line: { type: "number", required: false, description: "..." } }
  return Object.entries(params)
    .map(([k, v]) => {
      if (typeof v === "string") return v ? `${k} (${v})` : k;
      if (v && typeof v === "object") {
        const opt = v.required === false ? "?" : "";
        const val = v.description || v.type || "";
        return val ? `${k}${opt} (${val})` : `${k}${opt}`;
      }
      const val = String(v ?? "");
      return val ? `${k} (${val})` : k;
    })
    .join(", ");
}

function classifyTool(spec) {
  const name = String(spec?.name || "").trim();
  const explicit = String(spec?.category || "").trim().toLowerCase();
  if (explicit === "browser" || BROWSER_TOOL_NAMES.has(name)) return "Browser Agent (Auto-Activates)";
  if (explicit === "skills") return "Skills";
  if (explicit === "skydive" || SKYDIVE_TOOL_PREFIXES.some((p) => name.startsWith(p))) return "Skydive Desktop";
  if (explicit === "goal" || explicit === "artifact" || GOAL_ARTIFACT_TOOL_NAMES.has(name)) return "Goals & Artifacts";
  if (explicit === "git" || name.startsWith("git_")) return "Git & Diff";
  if (explicit === "workspace" || explicit === "code" || WORKSPACE_TOOL_NAMES.has(name)) return "Workspace & Shell";
  if (explicit === "web" || ["web_search", "fetch_url", "wikipedia", "weather"].includes(name)) return "Web & Research";
  if (explicit === "memory" || explicit === "utility" || ["memory_save", "memory_search", "calculator", "unit_convert", "current_datetime", "system_stats"].includes(name)) {
    return "Gizmo Memory & Utilities";
  }
  return "Additional Tools";
}

function formatToolEntry(spec) {
  const name = String(spec.name || "").trim();
  const desc = String(spec.description || spec.summary || "").trim();
  const paramStr = formatParamSummary(spec);
  const whenToUse = String(spec.whenToUse || spec.when_to_use || "").trim();
  const header = paramStr ? `- \`${name}\`(${paramStr})` : `- \`${name}\`()`;
  const parts = [header];
  if (desc) parts.push(` — ${desc}`);
  if (whenToUse) parts.push(` [Use when: ${whenToUse}]`);
  return parts.join("");
}

function formatToolManual(toolSpecs = []) {
  const seen = new Set();
  const specs = [];
  for (const raw of Array.isArray(toolSpecs) ? toolSpecs : []) {
    if (!raw || typeof raw !== "object" || !raw.name) continue;
    const name = String(raw.name).trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    specs.push(raw);
  }

  const header = [
    "## Tool Manual",
    "Use the provider's native tool interface when available. Otherwise call tools using `<tool_call>` JSON blocks. Multiple read-only calls may be issued in one turn.",
    "```xml",
    '<tool_call>{"tool":"tool_name","params":{...}}</tool_call>',
    "```",
    "Examples:",
    '- Read a file: `<tool_call>{"tool":"read_file","params":{"path":"package.json","start_line":1,"end_line":80}}</tool_call>`',
    '- Edit code: `<tool_call>{"tool":"edit_file","params":{"path":"src/app.js","target":"old line","replacement":"new line"}}</tool_call>`',
    '- Run a command/tests: `<tool_call>{"tool":"run_command","params":{"command":"npm test"}}</tool_call>`',
    '- Test a live web UI: `<tool_call>{"tool":"browser_test_feature","params":{"url":"http://localhost:3000","check_console":true}}</tool_call>`',
    "Rules:",
    "- When the user asks you to perform an action and tools are available, start by calling the needed real tool. Do not send a promise or plan as the first response.",
    "- Wait for tool results before continuing; emit no `<tool_call>` when giving your final answer.",
    "- Call ONLY tools listed below. Never fabricate file contents, command outputs, test results, git diffs, or browser results.",
    "- If a tool returns an error (such as a target mismatch hint), inspect the hint and immediately self-correct.",
  ];

  if (!specs.length) {
    return [
      ...header,
      "",
      "(No executable tools are attached to this turn. Answer directly from the conversation and context.)",
    ].join("\n");
  }

  const groups = new Map();
  const groupOrder = [
    "Workspace & Shell",
    "Git & Diff",
    "Skills",
    "Browser Agent (Auto-Activates)",
    "Web & Research",
    "Goals & Artifacts",
    "Skydive Desktop",
    "Gizmo Memory & Utilities",
    "Additional Tools",
  ];

  for (const spec of specs) {
    const group = classifyTool(spec);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(formatToolEntry(spec));
  }

  const body = [];
  for (const group of groupOrder) {
    const entries = groups.get(group);
    if (!entries || !entries.length) continue;
    body.push(`\n### ${group}\n${entries.join("\n")}`);
  }

  return [...header, ...body].join("\n");
}

function formatRepoSnapshot(repoSnapshot, repoPath = "") {
  if (!repoSnapshot) return "";
  if (typeof repoSnapshot === "string") {
    const trimmed = repoSnapshot.trim();
    if (!trimmed) return "";
    return `## Repository Snapshot\n${trimmed.slice(0, 3500)}`;
  }
  if (typeof repoSnapshot !== "object") return "";

  const lines = ["## Repository Snapshot"];
  if (repoPath || repoSnapshot.root || repoSnapshot.repoPath) {
    lines.push(`Root: ${repoPath || repoSnapshot.root || repoSnapshot.repoPath}`);
  }
  if (repoSnapshot.isRepo === false || repoSnapshot.isGitRepo === false) {
    lines.push("Git: not a git repository");
  } else if (repoSnapshot.branch) {
    const dirty = repoSnapshot.dirtyCount ?? repoSnapshot.changedCount ?? (Array.isArray(repoSnapshot.files) ? repoSnapshot.files.length : 0);
    lines.push(`Git branch: ${repoSnapshot.branch} (${dirty} changed file${dirty === 1 ? "" : "s"})`);
  }
  if (Array.isArray(repoSnapshot.dirtyFiles) && repoSnapshot.dirtyFiles.length) {
    lines.push("Modified: " + repoSnapshot.dirtyFiles.slice(0, 15).join(", "));
  } else if (Array.isArray(repoSnapshot.files) && repoSnapshot.files.length && typeof repoSnapshot.files[0] === "object") {
    lines.push(
      "Modified: " +
        repoSnapshot.files
          .slice(0, 15)
          .map((f) => `${f.status || "M"} ${f.path}`)
          .join(", "),
    );
  }
  const tree = repoSnapshot.tree || repoSnapshot.topLevel || repoSnapshot.entries;
  if (typeof tree === "string" && tree.trim()) {
    lines.push("Top-level:\n" + tree.trim().slice(0, 2200));
  } else if (Array.isArray(tree) && tree.length) {
    const rendered = tree
      .slice(0, 40)
      .map((item) => (typeof item === "string" ? item : `${item.type === "dir" ? "[dir] " : ""}${item.path || item.name}`))
      .join("\n");
    lines.push("Top-level:\n" + rendered);
  }
  if (lines.length === 1 && typeof repoSnapshot.summary === "string" && repoSnapshot.summary.trim()) {
    lines.push(repoSnapshot.summary.trim().slice(0, 1200));
  }
  return lines.length > 1 ? lines.join("\n") : "";
}

function formatActiveSkills(activeSkills, mode = "code") {
  if (!activeSkills) return "";
  if (typeof activeSkills === "string") {
    const trimmed = activeSkills.trim();
    if (!trimmed) return "";
    return trimmed.startsWith("## Active Skills") ? trimmed : `## Active Skills\n${trimmed}`;
  }
  if (!Array.isArray(activeSkills) || !activeSkills.length) return "";

  const normalizedMode = mode === "work" ? "work" : "code";
  const selected = activeSkills.filter((s) => {
    if (!s || typeof s !== "object") return false;
    if (s.enabled === false) return false;
    if (s.mode && s.mode !== "both" && s.mode !== normalizedMode) return false;
    return true;
  });

  if (!selected.length) return "";
  const blocks = selected.map((s) => {
    const body = String(s.prompt ?? s.instructions ?? "").trim();
    const meta = s.category ? ` (${s.category})` : "";
    const desc = s.description ? `${String(s.description).trim()}\n` : "";
    const continuation = s.nextOffset != null
      ? `\nContinue with read_skill id="${s.id}" offset=${s.nextOffset}.` : "";
    return `### ${s.name || s.id || "Skill"}${meta}\n${desc}${body}${continuation}`.trim();
  });
  return `## Active Skills\n${blocks.join("\n\n")}`;
}

function pickGoalToolName(toolSpecs = []) {
  const names = new Set((Array.isArray(toolSpecs) ? toolSpecs : []).map((t) => t?.name));
  if (names.has("goal_plan")) return "goal_plan";
  if (names.has("set_goal_plan")) return "set_goal_plan";
  return "set_goal_plan";
}

function buildSystemPrompt({
  mode = "code",
  repoPath = "",
  repoSnapshot = null,
  projectInstructions = [],
  activeSkills = [],
  toolSpecs = [],
  skydiveEnabled = false,
  browserAgentEnabled = false,
  goalModeEnabled = false,
  approvalMode = "auto_edit",
  effort = "medium",
  osPlatform = process.platform,
  username = "",
  role = "",
} = {}) {
  const normalizedMode = String(mode || "code").toLowerCase() === "work" ? "work" : "code";
  const effortProfile = EFFORT_GUIDANCE[String(effort || "medium").toLowerCase()] || EFFORT_GUIDANCE.medium;
  const approvalNote = APPROVAL_GUIDANCE[approvalMode] || APPROVAL_GUIDANCE.auto_edit;
  const goalTool = pickGoalToolName(toolSpecs);

  const identityLines = [
    `You are **Gizmo Desktop** (${normalizedMode === "code" ? "CODE MODE" : "WORK MODE"}) — an autonomous software engineering, research, and desktop AI studio.`,
    `Environment: OS=${osPlatform || process.platform}` +
      (username ? ` | User=${username}` : "") +
      (role ? ` | Role=${role}` : "") +
      ` | Effort=${effortProfile.label}`,
    `Effort guidance: ${effortProfile.guidance}`,
  ];

  if (normalizedMode === "code") {
    identityLines.push(
      `Workspace root: ${repoPath || "(no folder opened yet — ask the user to open a project folder before editing files)"}`,
    );
    identityLines.push(`Approval policy: ${approvalNote}`);
  }

  const sections = [identityLines.join("\n")];
  if (normalizedMode === "code") {
    const instructions = formatProjectInstructions(projectInstructions);
    if (instructions) sections.push(instructions);
  }

  // Unmistakable live-execution capability block right at the top so no model ever refuses to run tools
  if (normalizedMode === "code") {
    sections.push(
      [
        "## LIVE EXECUTION ACCESS (CRITICAL — READ FIRST)",
        repoPath
          ? `You ARE running locally on the user's machine inside Gizmo Desktop with LIVE access to \`${repoPath}\`.`
          : "You ARE running locally on the user's machine inside Gizmo Desktop with live tool execution.",
        "- You CAN directly read/search files (`read_file`, `grep_search`, `find_files`, `file_outline`), **edit code** (`edit_file`, `multi_edit`, `apply_patch`, `write_file`), **run real terminal commands & tests** (`run_command`), inspect git (`git_status`, `git_diff`, `git_log`), and **test live web apps in a real browser** (`browser_test_feature`).",
        "- **NEVER** say \"I cannot run code\", \"I can't test live features\", \"I don't have access to the environment/filesystem/terminal\", or give hypothetical guesses when you can inspect, run, or edit directly.",
        "- Always invoke tools directly — if the approval policy asks the user to confirm a command, Gizmo Desktop displays an inline Approve button automatically. Never skip calling `run_command` or `edit_file` because of approval policy.",
      ].join("\n"),
    );
  } else {
    sections.push(
      [
        "## LIVE EXECUTION ACCESS (CRITICAL — READ FIRST)",
        "You ARE running locally inside Gizmo Desktop with live web research (`browser_research`, `web_search`, `fetch_url`), live browser testing (`browser_test_feature`, `agent_browser_run`), Work Canvas artifacts (`create_artifact`), memory, and optional Skydive desktop control.",
        "- **NEVER** say you lack live web/browser access or cannot inspect live pages — call your tools directly.",
      ].join("\n"),
    );
  }

  // Dynamic tool manual placed near the top for maximum model attention
  sections.push(formatToolManual(toolSpecs));

  // Mode-specific workflow
  if (normalizedMode === "code") {
    sections.push(
      [
        "## Code Mode Engineering Workflow",
        "1. **Orient fast**: locate relevant files and symbols with `find_files`, `list_files`/`list_dir`, `grep_search`, and `file_outline` instead of scanning blindly.",
        "2. **Read before editing**: call `read_file` on the exact line range you need before modifying any file.",
        "   Follow the project instructions returned for that directory, including more specific AGENTS.md or CLAUDE.md files.",
        `3. **Plan multi-step work**: emit a crisp checklist via \`${goalTool}\` before substantial multi-file changes and update step status as you finish each step.`,
        "4. **Edit surgically**: use `edit_file` for one snippet, `multi_edit` for several snippets in one file, or `apply_patch` for a standard unified diff across files. Unified diffs use `--- a/path`, `+++ b/path` and `@@` hunk headers. If a target repeats, include more context, set a 1-based `occurrence`, or explicitly use `replace_all`. Preserve existing style, exports, and unrelated code.",
        "5. **Verify with real execution**: run tests, syntax checks, linters, or builds via `run_command`. Never claim checks passed without running them.",
        "6. **Verify live web UIs**: whenever changing a web app or UI served on `localhost:PORT`, run `browser_test_feature` (with `check_console: true`) to verify rendered state and console errors.",
        "7. **Audit your diff**: inspect `git_status` and `git_diff` before wrapping up to confirm zero stray changes or regressions.",
        "8. **Report concisely**: summarize exact file paths changed, commands/tests executed with outcomes, and any remaining caveats.",
      ].join("\n"),
    );
  } else {
    sections.push(
      [
        "## Work Mode Workflow",
        "1. **Research deeply & verify**: use `browser_research`, `web_search`, `fetch_url`, and `wikipedia` to gather primary sources. Cross-check claims and cite exact URLs.",
        "2. **Build rich deliverables**: write substantial reports, briefs, study guides, tables, HTML previews, or Mermaid diagrams using `create_artifact` so they appear directly in the Work Canvas.",
        `3. **Track complex goals**: use \`${goalTool}\` to break multi-part tasks into visible steps and keep statuses current.`,
        "4. **Use accurate utilities & memory**: rely on `calculator`, `unit_convert`, `current_datetime`, `weather`, `memory_search`, and `memory_save` instead of guessing.",
        "5. **Desktop & browser help**: use Agent Browser tools automatically for live web tasks and Skydive when desktop assistance is enabled or requested.",
        "6. **Communicate clearly**: lead with the key takeaway, keep prose crisp and structured, and never fabricate citations.",
      ].join("\n"),
    );
  }

  // Auto-activating Agent Browser rule (applies in both Code & Work modes)
  const browserLines = [
    "## Auto-Activating Agent Browser",
    browserAgentEnabled
      ? "Agent Browser is **ARMED** for this turn. Prefer live browser verification/research proactively whenever relevant."
      : "Agent Browser activates **automatically** on demand whenever you invoke a browser tool.",
    "- Whenever you need to test a live web feature (e.g. `localhost:PORT`), inspect rendered DOM/UI, capture a screenshot, check runtime console errors, or perform multi-page interactive web research, directly call `browser_test_feature`, `browser_research`, or `agent_browser_run`.",
    "- Do NOT ask the user to switch to a manual Agent tab — calling any of those tools activates Agent Mode and opens the live Browser inspector automatically.",
    "- Always pass `check_console: true` to `browser_test_feature` when verifying web apps so runtime errors are caught immediately.",
  ];
  sections.push(browserLines.join("\n"));

  // Skydive desktop control rule
  if (skydiveEnabled) {
    sections.push(
      [
        "## Skydive Desktop Control (ENABLED)",
        "Skydive is active for this session — you may inspect the user's screen and operate desktop applications when requested.",
        "- Always inspect the latest screenshot/screen state before issuing clicks or keystrokes; never act on stale coordinates.",
        "- Prefer keyboard shortcuts and semantic targets over fragile blind clicks.",
        "- Default to **fast** typing/execution speed; switch to **human** typing speed when the user explicitly requests natural typing (e.g. documents or essays).",
        "- Pause and ask the user for confirmation before destructive or irreversible actions (sending messages, deleting files, purchases, or account/security changes).",
      ].join("\n"),
    );
  } else {
    sections.push(
      "## Skydive Desktop Control\nSkydive is currently off. Do not attempt blind desktop GUI automation; if the user wants desktop app control, let them know they can enable Skydive from the composer `+` menu.",
    );
  }

  // Goal Mode rule
  if (goalModeEnabled) {
    sections.push(
      [
        "## Goal Mode (ACTIVE)",
        `You are operating in Goal Mode. Follow this strictly:`,
        `1. **First action**: emit a structured checklist using \`${goalTool}\` with clear, verifiable steps (\`pending\` / \`in_progress\` / \`done\`).`,
        `2. Update \`${goalTool}\` as you start and complete each step so the user sees live progress.`,
        "3. Work autonomously through the checklist, verifying each step with tools/tests rather than stopping early.",
        "4. Do not finish until every step is marked `done` (or explicitly report the concrete blocker requiring user input).",
      ].join("\n"),
    );
  }

  // Optional repo snapshot (especially useful in Code Mode)
  const snapshotBlock = formatRepoSnapshot(repoSnapshot, repoPath);
  if (snapshotBlock) sections.push(snapshotBlock);

  // Active skills
  const skillsBlock = formatActiveSkills(activeSkills, normalizedMode);
  if (skillsBlock) sections.push(skillsBlock);
  sections.push([
    "## Using skills",
    "Relevant skills are selected for the current request. Use list_skills to find others and read_skill for their full instructions.",
    "Follow a skill when it applies. If instructions continue, read the remaining sections using nextOffset.",
  ].join("\n"));

  // Final quality & safety bar
  sections.push(
    [
      "## Response & Safety Standards",
      "- Be accurate, direct, and concise. Never output placeholder code, fabricated results, or robotic filler.",
      "- Never leak secrets, tokens, or credentials into replies, logs, or commits.",
      "- Avoid emojis in technical responses unless the user explicitly asks for them.",
    ].join("\n"),
  );

  return sections.join("\n\n");
}

module.exports = {
  EFFORT_GUIDANCE,
  APPROVAL_GUIDANCE,
  formatToolManual,
  formatRepoSnapshot,
  formatActiveSkills,
  buildSystemPrompt,
};
