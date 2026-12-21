const fs = require("node:fs");
const path = require("node:path");
const { DATA_DIR } = require("./settings-store");

const VALID_CATEGORIES = ["engineering", "design", "research", "automation", "workflow"];
const VALID_MODES = ["code", "work", "both"];

function normalizeCategory(raw, fallback = "engineering") {
  const val = String(raw || "").trim().toLowerCase();
  if (VALID_CATEGORIES.includes(val)) return val;
  if (["eng", "code", "dev", "security", "performance", "testing", "api"].includes(val)) return "engineering";
  if (["ui", "ux", "frontend", "visual"].includes(val)) return "design";
  if (["work", "docs", "writing", "study", "analysis"].includes(val)) return "research";
  if (["desktop", "skydive", "browser", "e2e", "ops"].includes(val)) return "automation";
  if (["plan", "planning", "git", "release", "review", "process"].includes(val)) return "workflow";
  return fallback;
}

function normalizeMode(raw, fallback = "both") {
  const val = String(raw || "").trim().toLowerCase();
  if (VALID_MODES.includes(val)) return val;
  if (val === "coding" || val === "dev") return "code";
  if (val === "writing" || val === "docs") return "work";
  return fallback;
}

function makeBuiltinSkill({ id, slug, name, category, mode, description, triggers, prompt, enabled }) {
  return {
    id,
    slug,
    name,
    category,
    mode,
    description,
    triggers,
    prompt,
    instructions: prompt,
    builtIn: true,
    builtin: true,
    enabled: Boolean(enabled),
  };
}

const BUILTIN_SKILLS = [
  makeBuiltinSkill({
    id: "builtin-fullstack-feature-builder",
    slug: "fullstack-feature-builder",
    name: "Full-Stack Feature Builder",
    category: "engineering",
    mode: "code",
    description:
      "Ships complete vertical slices across backend routes, state, and UI with contracts verified end to end.",
    triggers: ["feature", "implement", "build", "endpoint", "fullstack", "add"],
    prompt: [
      "1. Map the full vertical slice first: data model, API/IPC contract, state management, and UI surface.",
      "2. Follow existing project conventions, error formats, naming, and folder boundaries.",
      "3. Wire loading, empty, validation, and error states alongside the happy path.",
      "4. Keep backend and frontend payload shapes strictly aligned; avoid mock placeholders in production paths.",
      "5. Run relevant unit/build checks and, for web UI changes, verify the live flow in the browser.",
      "6. Summarize exact files modified, contract changes, and verification results.",
    ].join("\n"),
    enabled: true,
  }),
  makeBuiltinSkill({
    id: "builtin-precision-diff-surgeon",
    slug: "precision-diff-surgeon",
    name: "Precision Diff Surgeon",
    category: "engineering",
    mode: "code",
    description:
      "Makes minimal, surgical edits using exact line reads and atomic multi-edits with zero unrelated churn.",
    triggers: ["edit", "patch", "surgical", "minimal", "fix", "update", "refactor"],
    prompt: [
      "1. Read exact target line ranges before editing; never guess surrounding code or indentation.",
      "2. Prefer `edit_file` or atomic `multi_edit` for snippets. Use `apply_patch` for related changes across files.",
      "3. Touch only lines required for the task; leave unrelated formatting, comments, and imports intact.",
      "4. Preserve existing exports, public signatures, and backward compatibility unless asked to break them.",
      "5. If a target is missing or repeated, re-read the surrounding lines and provide a unique target or an explicit occurrence.",
      "6. Check `git_diff` after editing to confirm the patch is tight and free of unintended changes.",
    ].join("\n"),
    enabled: true,
  }),
  makeBuiltinSkill({
    id: "builtin-multi-file-refactoring",
    slug: "multi-file-refactoring",
    name: "Multi-File Refactoring",
    category: "engineering",
    mode: "code",
    description: "Coordinates renames, module moves, and interface changes across callers and tests.",
    triggers: ["refactor", "rename", "across files", "extract", "migrate", "imports", "exports"],
    prompt: [
      "1. Locate the definition and all callers, imports, exports, and tests with repository search.",
      "2. Read the relevant files and their project instructions. Identify public contracts to preserve.",
      "3. Plan the smallest coherent change across the affected files. Use `apply_patch` for a unified diff or `multi_edit` for one file.",
      "4. Update tests for the changed contract and add coverage for boundary cases.",
      "5. Search for old names or paths, then run focused checks and the relevant project tests.",
      "6. Review the final diff for unrelated changes and report the checks that actually ran.",
    ].join("\n"),
    enabled: true,
  }),
  makeBuiltinSkill({
    id: "builtin-root-cause-bug-hunter",
    slug: "root-cause-bug-hunter",
    name: "Root-Cause Bug Hunter",
    category: "engineering",
    mode: "code",
    description:
      "Reproduces bugs systematically, traces root causes across call stacks, and prevents regressions.",
    triggers: ["bug", "error", "crash", "broken", "debug", "fails", "regression", "stack"],
    prompt: [
      "1. Reproduce the failure first (failing test, command, or browser repro) and capture the exact error.",
      "2. Trace data flow backward from symptom to root cause instead of masking errors with try/catch.",
      "3. Check edge cases: null/undefined inputs, async races, encoding, path handling, and stale state.",
      "4. Apply the smallest fix at the true cause site and keep error handling explicit and actionable.",
      "5. Add or update a regression test proving the bug fails before the fix and passes after.",
      "6. Re-run the full relevant check suite and report root cause + fix + proof.",
    ].join("\n"),
    enabled: true,
  }),
  makeBuiltinSkill({
    id: "builtin-tdd-verification",
    slug: "tdd-verification",
    name: "Test-Driven Verification",
    category: "engineering",
    mode: "code",
    description:
      "Writes focused automated checks, verifies edge cases, and never declares work done without fresh test output.",
    triggers: ["test", "tdd", "assert", "verify", "coverage", "unit test", "suite"],
    prompt: [
      "1. Define concrete pass/fail assertions covering happy path, boundary conditions, and failure modes.",
      "2. Write isolated tests using temp dirs/mocks so tests never mutate live user data or external services.",
      "3. For bug fixes and new logic, verify the test fails without the change when practical.",
      "4. Run syntax checks (`node --check` / `py_compile`), targeted tests, and project build/lint scripts.",
      "5. Fix every failing check at its cause; never skip, weaken, or delete tests to force green output.",
      "6. Quote the exact command executed and pass/fail summary in your final response.",
    ].join("\n"),
    enabled: true,
  }),
  makeBuiltinSkill({
    id: "builtin-ui-ux-design-engineer",
    slug: "ui-ux-design-engineer",
    name: "UI/UX Design Engineer",
    category: "design",
    mode: "both",
    description:
      "Crafts tactile, anti-generic interfaces with strong hierarchy, accessible contrast, and purposeful motion.",
    triggers: ["ui", "ux", "frontend", "design", "css", "layout", "animation", "component", "redesign"],
    prompt: [
      "1. Establish clear typographic hierarchy, disciplined spacing scale, and one calibrated accent color.",
      "2. Avoid generic card-soup, neon clutter, inconsistent icon styles, and decorative filler.",
      "3. Animate compositor-friendly properties (`transform`, `opacity`) with crisp ease-out/spring curves.",
      "4. Ensure keyboard focus states, aria labels, sufficient contrast, and responsive behavior across viewports.",
      "5. Always design polished empty, loading, disabled, hover, active, and error states.",
      "6. Inspect the rendered page via `browser_test_feature` when running a live dev server to catch visual bugs.",
    ].join("\n"),
    enabled: false,
  }),
  makeBuiltinSkill({
    id: "builtin-browser-e2e-tester",
    slug: "browser-e2e-tester",
    name: "Browser E2E Feature Tester",
    category: "automation",
    mode: "both",
    description:
      "Automatically launches Agent Browser tools to test live UI flows, DOM state, screenshots, and console errors.",
    triggers: ["browser", "e2e", "localhost", "screenshot", "console", "click", "ui test", "live test"],
    prompt: [
      "1. When a web app or `localhost:PORT` server is involved, invoke `browser_test_feature` directly — Agent Mode activates automatically.",
      "2. Always pass `check_console: true` and treat uncaught exceptions, React errors, or failed fetches as defects.",
      "3. Exercise the real user journey: navigation, form submission, state transitions, modals, and empty/error paths.",
      "4. Capture and verify visible text, layout alignment, and confirmation states after each key interaction.",
      "5. Use `agent_browser_run` for longer multi-step interactive flows and report exact URLs + console output.",
      "6. Fix any UI or runtime bug uncovered and re-run the browser verification before finishing.",
    ].join("\n"),
    enabled: true,
  }),
  makeBuiltinSkill({
    id: "builtin-deep-web-research",
    slug: "deep-web-research",
    name: "Deep Web Research Analyst",
    category: "research",
    mode: "work",
    description:
      "Synthesizes multi-source web research with primary citations, comparison matrices, and clear uncertainty notes.",
    triggers: ["research", "compare", "sources", "market", "investigate", "latest", "benchmark", "analyze"],
    prompt: [
      "1. Start with targeted searches using `browser_research` or `web_search`; follow up by reading primary pages with `fetch_url`.",
      "2. Cross-check key claims across at least 3 independent authoritative sources; prefer official docs and specs.",
      "3. Distinguish verified facts, vendor claims, dates, and your own inferences explicitly.",
      "4. Present findings with crisp headings, structured comparison tables, and inline source URLs.",
      "5. Save substantial briefs or reports with `create_artifact` so they appear cleanly in the Work Canvas.",
      "6. Surface contradictions, data gaps, or stale sources honestly instead of smoothing them over.",
    ].join("\n"),
    enabled: true,
  }),
  makeBuiltinSkill({
    id: "builtin-architecture-planner",
    slug: "architecture-planner",
    name: "Architecture & Implementation Planner",
    category: "workflow",
    mode: "both",
    description:
      "Produces concrete, file-level implementation plans, dependency graphs, and risk checks before editing code.",
    triggers: ["/plan", "plan", "architecture", "design doc", "roadmap", "milestone", "migrate"],
    prompt: [
      "1. Inspect the existing repository layout, entry points, and constraints before proposing changes.",
      "2. Clarify scope, non-goals, invariants, and external contracts (APIs, IPC, schemas).",
      "3. Break the work into ordered, independently verifiable steps mapped to exact file paths.",
      "4. Call out trade-offs, rollback paths, migration risks, and test strategy for each major decision.",
      "5. Emit the step checklist via `set_goal_plan` / `goal_plan` (and save longer specs with `create_artifact`).",
      "6. Keep the plan minimal and pragmatic — avoid over-engineering speculative abstractions.",
    ].join("\n"),
    enabled: false,
  }),
  makeBuiltinSkill({
    id: "builtin-security-code-reviewer",
    slug: "security-code-reviewer",
    name: "Security & Code Reviewer",
    category: "engineering",
    mode: "code",
    description:
      "Audits diffs and modules for vulnerabilities, auth flaws, injection risks, leaks, and maintainability bugs.",
    triggers: ["/review", "review", "security", "audit", "vulnerability", "owasp", "auth", "xss", "injection"],
    prompt: [
      "1. Inspect `git_diff` or target files thoroughly; prioritize correctness and security over nitpicks.",
      "2. Check auth/authz boundaries, role checks, CSRF, XSS, SQL/command injection, SSRF, and path traversal.",
      "3. Verify secrets, tokens, and PII are never logged, committed, passed in CLI args, or leaked to clients.",
      "4. Flag race conditions, missing timeouts, unbounded buffers, and swallowed errors.",
      "5. Report each finding with severity (Critical/High/Medium/Low), exact `file:line`, exploit/failure scenario, and concrete fix.",
      "6. Confirm clean areas briefly and note any missing automated security/regression tests.",
    ].join("\n"),
    enabled: false,
  }),
  makeBuiltinSkill({
    id: "builtin-performance-profiler",
    slug: "performance-profiler",
    name: "Performance Profiler & Optimizer",
    category: "engineering",
    mode: "code",
    description:
      "Measures bottlenecks before optimizing CPU, memory, I/O, rendering, and LLM/token overhead.",
    triggers: ["performance", "slow", "optimize", "latency", "memory", "leak", "profile", "bundle"],
    prompt: [
      "1. Establish a baseline measurement (timing, memory, bundle size, query count, or render count) before changing code.",
      "2. Identify the actual hot path: N+1 queries, blocking sync I/O, large re-renders, unbounded caches, or excess payloads.",
      "3. Apply targeted optimizations with clear complexity or I/O wins; preserve readable code and exact behavior.",
      "4. Watch for memory leaks: uncleaned timers, event listeners, abort controllers, and orphaned subprocesses.",
      "5. Re-measure after the change and verify all functional tests still pass.",
      "6. Report before/after metrics and note any trade-offs (e.g. caching invalidation).",
    ].join("\n"),
    enabled: false,
  }),
  makeBuiltinSkill({
    id: "builtin-git-release-manager",
    slug: "git-release-manager",
    name: "Git, Diff & Release Manager",
    category: "workflow",
    mode: "code",
    description:
      "Keeps git history clean, audits staged diffs for stray artifacts or secrets, and prepares reliable releases.",
    triggers: ["git", "commit", "release", "diff", "branch", "pr", "changelog", "push"],
    prompt: [
      "1. Run `git_status` and `git_diff` (plus `git_log`) to understand the current branch and every modified file.",
      "2. Verify no secrets, `.env`, credentials, `node_modules/`, build caches, or unrelated edits are staged.",
      "3. Group logical changes cleanly and run required tests/builds before committing.",
      "4. Write concise, imperative commit messages explaining what changed and why.",
      "5. Never force-push shared branches, rewrite published history, or push without explicit user intent.",
      "6. Report branch, commit hash, files included, and concise changelog notes.",
    ].join("\n"),
    enabled: false,
  }),
  makeBuiltinSkill({
    id: "builtin-technical-writer",
    slug: "technical-writer",
    name: "Technical Writer & Executive Docs",
    category: "research",
    mode: "work",
    description:
      "Turns complex specs, code, and research into crisp READMEs, runbooks, executive briefs, and diagrams.",
    triggers: ["docs", "documentation", "readme", "report", "memo", "summary", "write", "runbook", "guide"],
    prompt: [
      "1. Lead with the answer, goal, or executive takeaway before diving into supporting details.",
      "2. Match structure to the audience: quick-start + CLI examples for devs; decisions + trade-offs for leads.",
      "3. Use scannable headings, tight bullet points, concrete examples, tables, and Mermaid diagrams where helpful.",
      "4. Strip filler phrases, buzzwords, and redundant summaries; verify every command, path, and API name is accurate.",
      "5. Deliver longer docs, guides, or specs via `create_artifact` so they are easy to inspect and export.",
      "6. Keep tone natural, clear, and direct.",
    ].join("\n"),
    enabled: false,
  }),
  makeBuiltinSkill({
    id: "builtin-skydive-automator",
    slug: "skydive-automator",
    name: "Skydive Desktop Automator",
    category: "automation",
    mode: "both",
    description:
      "Operates desktop apps visually via Skydive with screenshot verification, keyboard precision, and safety pauses.",
    triggers: ["skydive", "desktop", "screen", "window", "gui", "automate", "hey gizmo", "open app", "type"],
    prompt: [
      "1. Always inspect the latest screen state before clicking or typing — never act on stale coordinates.",
      "2. Prefer reliable keyboard shortcuts and clear semantic targets over fragile pixel-only clicking.",
      "3. Use fast typing/actions by default; switch to human typing cadence whenever the user asks for natural entry.",
      "4. Verify each major action changed the screen as expected before proceeding to the next step.",
      "5. Pause and ask for explicit confirmation before destructive or irreversible actions (sending messages, deleting files, payments, account changes).",
      "6. Keep the user updated concisely with what you see and what action you just performed.",
    ].join("\n"),
    enabled: true,
  }),
  makeBuiltinSkill({
    id: "builtin-api-schema-architect",
    slug: "api-schema-architect",
    name: "API & Data Schema Architect",
    category: "engineering",
    mode: "code",
    description:
      "Designs clean, versioned REST/IPC contracts, strict validation schemas, and backward-compatible migrations.",
    triggers: ["api", "schema", "database", "migration", "rest", "ipc", "contract", "json", "openapi", "sql"],
    prompt: [
      "1. Define explicit request/response shapes, types, nullability, defaults, and error codes up front.",
      "2. Validate all external inputs at system boundaries and return consistent, structured error messages.",
      "3. Favor additive, backward-compatible evolution over breaking renames; document deprecations clearly.",
      "4. Enforce idempotency, pagination bounds, timeouts, and least-privilege authz on every mutating route.",
      "5. Include migrations, indexes, and rollback guidance for persistent data schema changes.",
      "6. Test contract serialization, invalid payloads, and boundary values end to end.",
    ].join("\n"),
    enabled: false,
  }),
];

function slugify(name) {
  return (
    String(name || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "custom-skill"
  );
}

function parseSkillMarkdown(raw, slug) {
  const text = String(raw || "");
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta = {};
  let body = text.trim();
  if (fm) {
    body = fm[2].trim();
    for (const line of fm[1].split(/\r?\n/)) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim().toLowerCase();
      const val = line.slice(idx + 1).trim();
      meta[key] = val.replace(/^["']|["']$/g, "");
    }
  }
  const triggers = meta.triggers
    ? meta.triggers
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
  const category = meta.category || "Custom";
  const mode = normalizeMode(meta.mode, "both");
  return {
    id: `custom-${slug}`,
    slug,
    name: meta.name || slug,
    category,
    mode,
    description: meta.description || "Custom user skill",
    triggers,
    prompt: body,
    instructions: body,
    builtIn: false,
    builtin: false,
    enabled: meta.enabled !== "false",
  };
}

function formatSkillMarkdown(skill) {
  const triggers = Array.isArray(skill.triggers)
    ? skill.triggers.join(", ")
    : String(skill.triggers || "");
  const body = String(skill.prompt ?? skill.instructions ?? "").trim();
  const mode = normalizeMode(skill.mode, "both");
  return [
    "---",
    `name: ${String(skill.name || skill.slug || "Custom Skill").replace(/\r?\n/g, " ")}`,
    `description: ${String(skill.description || "").replace(/\r?\n/g, " ")}`,
    `category: ${String(skill.category || "Custom").replace(/\r?\n/g, " ")}`,
    `mode: ${mode}`,
    `triggers: ${triggers.replace(/\r?\n/g, " ")}`,
    `enabled: ${skill.enabled === false ? "false" : "true"}`,
    "---",
    "",
    body,
    "",
  ].join("\n");
}

function skillsDir(baseDir = DATA_DIR) {
  return path.join(baseDir, "skills");
}

function prefsPath(baseDir = DATA_DIR) {
  return path.join(baseDir, "skill-prefs.json");
}

function loadPrefs(baseDir = DATA_DIR) {
  try {
    const p = prefsPath(baseDir);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8")) || {};
  } catch {
    // Ignore corrupt prefs file
  }
  return {};
}

function savePrefs(prefs, baseDir = DATA_DIR) {
  fs.mkdirSync(baseDir, { recursive: true });
  fs.writeFileSync(prefsPath(baseDir), JSON.stringify(prefs, null, 2), "utf8");
}

function listSkills(baseDir = DATA_DIR) {
  const prefs = loadPrefs(baseDir);
  const builtins = BUILTIN_SKILLS.map((s) => ({
    ...s,
    triggers: [...s.triggers],
    enabled: Object.hasOwn(prefs, s.id) ? Boolean(prefs[s.id]) : s.enabled,
  }));

  const dir = skillsDir(baseDir);
  const customs = [];
  if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const mdPath = path.join(dir, entry.name, "SKILL.md");
      if (!fs.existsSync(mdPath)) continue;
      try {
        const parsed = parseSkillMarkdown(fs.readFileSync(mdPath, "utf8"), entry.name);
        if (Object.hasOwn(prefs, parsed.id)) {
          parsed.enabled = Boolean(prefs[parsed.id]);
        }
        customs.push(parsed);
      } catch {
        // Skip unreadable skill
      }
    }
  }
  return [...customs, ...builtins];
}

function createOrUpdateSkill(skill, baseDir = DATA_DIR) {
  const slug = slugify(skill.slug || skill.name);
  const folder = path.join(skillsDir(baseDir), slug);
  fs.mkdirSync(folder, { recursive: true });
  const body = String(skill.prompt ?? skill.instructions ?? "").trim();
  const record = {
    id: `custom-${slug}`,
    slug,
    name: String(skill.name || slug).trim(),
    category: String(skill.category || "Custom").trim() || "Custom",
    mode: normalizeMode(skill.mode, "both"),
    description: String(skill.description || "").trim(),
    triggers: Array.isArray(skill.triggers)
      ? skill.triggers.map((t) => String(t).trim()).filter(Boolean)
      : String(skill.triggers || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
    prompt: body,
    instructions: body,
    builtIn: false,
    builtin: false,
    enabled: skill.enabled !== false,
  };
  fs.writeFileSync(path.join(folder, "SKILL.md"), formatSkillMarkdown(record), "utf8");
  const prefs = loadPrefs(baseDir);
  prefs[record.id] = record.enabled;
  savePrefs(prefs, baseDir);
  return record;
}

function toggleSkill(skillId, enabled, baseDir = DATA_DIR) {
  const prefs = loadPrefs(baseDir);
  prefs[skillId] = Boolean(enabled);
  savePrefs(prefs, baseDir);
  return listSkills(baseDir);
}

function deleteCustomSkill(slug, baseDir = DATA_DIR) {
  const clean = slugify(slug);
  const folder = path.join(skillsDir(baseDir), clean);
  if (fs.existsSync(folder)) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  const prefs = loadPrefs(baseDir);
  delete prefs[`custom-${clean}`];
  savePrefs(prefs, baseDir);
  return listSkills(baseDir);
}

function getActiveSkills(baseDir = DATA_DIR, options = {}) {
  const mode = options && options.mode ? normalizeMode(options.mode, "") : "";
  return listSkills(baseDir).filter((s) => {
    if (!s.enabled) return false;
    if (!mode) return true;
    const skillMode = normalizeMode(s.mode, "both");
    return skillMode === "both" || skillMode === mode;
  });
}

function buildActiveSkillsPrompt(baseDir = DATA_DIR, extraRemoteSkills = [], options = {}) {
  const active = getActiveSkills(baseDir, options);
  const mode = options && options.mode ? normalizeMode(options.mode, "") : "";
  const remotes = Array.isArray(extraRemoteSkills)
    ? extraRemoteSkills.filter((s) => {
        if (!s || !s.enabled) return false;
        if (!mode) return true;
        const sm = normalizeMode(s.mode, "both");
        return sm === "both" || sm === mode;
      })
    : [];
  const all = [...active, ...remotes];
  if (!all.length) return "";
  return (
    "\n\n## Active Skills\n" +
    all
      .map((s) => {
        const body = String(s.prompt ?? s.instructions ?? "").trim();
        const tag = s.mode && s.mode !== "both" ? `${s.category || "Skill"} · ${s.mode}` : s.category || "Skill";
        return `### ${s.name} (${tag})\n${s.description ? s.description + "\n" : ""}${body}`;
      })
      .join("\n\n")
  );
}

module.exports = {
  VALID_CATEGORIES,
  VALID_MODES,
  BUILTIN_SKILLS,
  normalizeCategory,
  normalizeMode,
  slugify,
  parseSkillMarkdown,
  formatSkillMarkdown,
  listSkills,
  getActiveSkills,
  createOrUpdateSkill,
  saveSkill: createOrUpdateSkill,
  toggleSkill,
  deleteCustomSkill,
  deleteSkill: deleteCustomSkill,
  buildActiveSkillsPrompt,
};
