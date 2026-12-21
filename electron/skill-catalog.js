const fs = require("node:fs");
const path = require("node:path");
const { getActiveSkills, normalizeMode } = require("./skills-store");

const SKILL_TOOL_SPECS = [
  {
    name: "list_skills", category: "skills",
    description: "Find available built-in, custom and workspace skills by task.",
    params: { query: "optional task or keyword", limit: "optional number" },
  },
  {
    name: "read_skill", category: "skills",
    description: "Read a skill's complete instructions. Use nextOffset to continue long skills.",
    params: { id: "skill ID from list_skills", offset: "optional character offset", max_chars: "optional page size" },
  },
];

const STOP_WORDS = new Set([
  "about", "after", "also", "and", "are", "before", "code", "file", "files", "for", "from",
  "have", "help", "into", "make", "more", "need", "only", "project", "should", "skill",
  "that", "the", "their", "this", "use", "using", "when", "with", "work", "your",
]);
const GENERAL_TRIGGERS = new Set([
  "add", "build", "edit", "feature", "fix", "implement", "plan", "refactor", "review", "test", "update",
]);
const WORD_FORMS = {
  tests: "test", testing: "test", tested: "test", debugging: "debug", debugged: "debug",
  designs: "design", designing: "design", documentation: "docs", documents: "docs",
  building: "build", builds: "build", components: "component", reviewing: "review",
  changes: "change", migrations: "migration", errors: "error", layouts: "layout",
};

function words(value) {
  return String(value || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)?.map((word) => WORD_FORMS[word] || word) || [];
}

function meaningfulWords(value) {
  return [...new Set(words(value).filter((word) => word.length > 1 && !STOP_WORDS.has(word)))];
}

function frontmatter(raw) {
  const match = String(raw || "").match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { meta: {}, body: String(raw || "").trim() };
  const meta = {};
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const field = lines[i].match(/^([\w-]+):\s*(.*)$/);
    if (!field) continue;
    let value = field[2].trim();
    if (/^[>|][+-]?$/.test(value) || !value) {
      const continuation = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
        continuation.push(lines[++i].trim().replace(/^-\s*/, ""));
      }
      value = continuation.join(field[1] === "triggers" ? "," : " ");
    }
    meta[field[1].toLowerCase()] = value.replace(/^["']|["']$/g, "");
  }
  return { meta, body: String(raw).slice(match[0].length).trim() };
}

function readHeader(file) {
  const fd = fs.openSync(file, "r");
  try {
    const buffer = Buffer.alloc(16384);
    return buffer.subarray(0, fs.readSync(fd, buffer, 0, buffer.length, 0)).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function projectSkills(workspacePath) {
  if (!workspacePath) return [];
  const root = path.resolve(workspacePath);
  const found = new Map();
  const seenFiles = new Set();
  function directories(dir) {
    try {
      return fs.readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map((entry) => path.join(dir, entry.name)).sort();
    } catch { return []; }
  }
  function add(dir) {
    const file = path.join(dir, "SKILL.md");
    try {
      const canonical = fs.realpathSync(file);
      if (seenFiles.has(canonical)) return true;
      const { meta } = frontmatter(readHeader(file));
      seenFiles.add(canonical);
      const relative = path.relative(root, file).split(path.sep).join("/");
      const name = meta.name || path.basename(dir).replace(/[-_]/g, " ");
      found.set(relative, {
        id: "project:" + relative, slug: path.basename(dir), name,
        description: (meta.description || name).slice(0, 500),
        category: meta.category || "project", mode: normalizeMode(meta.mode, "both"),
        triggers: (meta.triggers || "").split(",").map((s) => s.trim()).filter(Boolean),
        enabled: meta.enabled !== "false", source: "project", path: relative,
      });
      return true;
    } catch { return false; }
  }
  for (const base of [".agents/skills", ".claude/skills", "skills", "Skills"]) {
    for (const dir of directories(path.join(root, base))) {
      if (!add(dir)) for (const nested of directories(dir)) add(nested);
    }
  }
  return [...found.values()];
}

function getSkillCatalog({ baseDir, workspacePath = "", mode = "code" } = {}) {
  const normalized = normalizeMode(mode, "code");
  let local = [];
  try {
    local = getActiveSkills(baseDir, { mode: normalized })
      .map((skill) => ({ ...skill, source: skill.builtIn ? "built-in" : "custom" }));
  } catch {
    // Workspace skills remain available if the local skills directory cannot be read.
  }
  const project = projectSkills(workspacePath)
    .filter((skill) => skill.enabled && (skill.mode === "both" || skill.mode === normalized));
  return [...project, ...local];
}

function rankSkills(catalog, query) {
  const queryWords = new Set(meaningfulWords(query));
  if (!queryWords.size) return [];
  const normalizedQuery = " " + words(query).join(" ") + " ";
  return catalog.map((skill) => {
    let score = 0;
    for (const trigger of skill.triggers || []) {
      const phrase = words(trigger).join(" ");
      if (phrase && normalizedQuery.includes(" " + phrase + " ") &&
          meaningfulWords(trigger).length) score += GENERAL_TRIGGERS.has(phrase) ? 2 : 6;
    }
    const nameWords = meaningfulWords(skill.name);
    score += nameWords.filter((word) => queryWords.has(word)).length * 3;
    score += meaningfulWords(skill.description).filter((word) => queryWords.has(word)).length;
    return { skill, score };
  }).filter((entry) => entry.score >= 3)
    .sort((a, b) => b.score - a.score || a.skill.id.localeCompare(b.skill.id));
}

function readSkill(catalog, id, workspacePath = "", offset = 0, maxChars = 6000) {
  const key = String(id || "").trim();
  const exact = catalog.find((s) => s.id === key);
  const matches = exact ? [exact] : catalog.filter((s) => s.slug === key || s.name.toLowerCase() === key.toLowerCase());
  if (matches.length !== 1) throw new Error(matches.length ? "Skill name is ambiguous. Use its ID." : "Skill not found.");
  const skill = matches[0];
  const body = skill.source === "project"
    ? frontmatter(fs.readFileSync(path.join(workspacePath, skill.path), "utf8")).body
    : String(skill.prompt || skill.instructions || "");
  const start = Math.min(body.length, Math.max(0, Math.floor(Number(offset) || 0)));
  const pageSize = Math.min(12000, Math.max(500, Math.floor(Number(maxChars) || 6000)));
  const end = Math.min(body.length, start + pageSize);
  return {
    id: skill.id, name: skill.name, source: skill.source,
    offset: start, totalChars: body.length, nextOffset: end < body.length ? end : null,
    content: body.slice(start, end),
  };
}

function selectSkills(catalog, query, workspacePath = "", limit = 3) {
  return rankSkills(catalog, query).slice(0, limit).flatMap(({ skill }) => {
    try {
      const result = readSkill(catalog, skill.id, workspacePath);
      return [{ ...skill, prompt: result.content.slice(0, 6000),
        nextOffset: result.totalChars > 6000 ? 6000 : null }];
    } catch { return []; }
  });
}

function listSkillsForQuery(catalog, query = "", limit = 30) {
  const count = Math.min(50, Math.max(1, Math.floor(Number(limit) || 30)));
  const matches = query ? rankSkills(catalog, query).map((entry) => entry.skill) : catalog;
  return {
    total: matches.length,
    skills: matches.slice(0, count).map(({ id, name, description, source, mode }) =>
      ({ id, name, description, source, mode })),
  };
}

function skillQueryForTurn(message, history = []) {
  const current = String(message || "").trim();
  const followUp = /^(?:continue\b|keep going\b|go on\b|try again\b|do it\b|yes[.!?]*$|fix (?:it|that|this)[.!?]*$)/i;
  if (!followUp.test(current) || !Array.isArray(history)) return current;
  const previous = [...history].reverse().find((item) =>
    item?.role === "user" && typeof item.content === "string" && item.content.trim() && !followUp.test(item.content.trim()));
  return previous ? current + "\n" + previous.content.slice(0, 2000) : current;
}

module.exports = {
  SKILL_TOOL_SPECS, getSkillCatalog, projectSkills, rankSkills, readSkill, selectSkills,
  listSkillsForQuery, skillQueryForTurn,
};
