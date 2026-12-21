const fs = require("node:fs");
const path = require("node:path");
const { DATA_DIR } = require("./settings-store");

const BUILTIN_SKILLS = [
  {
    id: "builtin-code-architect",
    name: "Code Architect",
    slug: "code-architect",
    category: "Engineering",
    description:
      "Plans clean, modular edits across a codebase, checks tests before finishing, and avoids brittle patches.",
    triggers: ["refactor", "architecture", "implement", "build", "fix bug"],
    instructions: [
      "1. Inspect the relevant files and project structure before editing.",
      "2. Keep edits minimal, idiomatic, and matching the surrounding style.",
      "3. Run the project's test suite or build check after changes.",
      "4. Report exact file paths and test results concisely.",
    ].join("\n"),
    builtin: true,
    enabled: true,
  },
  {
    id: "builtin-ui-craft",
    name: "UI Design Craft",
    slug: "ui-design-craft",
    category: "Design",
    description:
      "Builds crisp, tactile interfaces with intentional typography, calibrated contrast, and spring micro-interactions.",
    triggers: ["ui", "frontend", "design", "css", "animation", "component"],
    instructions: [
      "1. Use disciplined typography (Geist / Satoshi + monospace for code/numbers).",
      "2. Keep a cohesive neutral palette with one calibrated accent color.",
      "3. Animate transform and opacity only, with ease-out curves and tactile :active states.",
      "4. Always include loading, empty, and error states.",
    ].join("\n"),
    builtin: true,
    enabled: false,
  },
  {
    id: "builtin-deep-research",
    name: "Deep Research & Synthesis",
    slug: "deep-research",
    category: "Work",
    description:
      "Gathers multiple primary sources, cross-checks claims, and outputs structured executive summaries with citations.",
    triggers: ["research", "compare", "analyze", "report", "sources"],
    instructions: [
      "1. Gather at least 3 distinct primary or authoritative sources when researching.",
      "2. Separate verified facts from inferences.",
      "3. Structure deliverables with clear headings, comparison tables, and direct links.",
    ].join("\n"),
    builtin: true,
    enabled: true,
  },
  {
    id: "builtin-skydive-navigator",
    name: "Skydive Desktop Operator",
    slug: "skydive-operator",
    category: "Automation",
    description:
      "Guides Hey Gizmo desktop control safely: verifies visible targets before clicking and pauses on destructive prompts.",
    triggers: ["skydive", "desktop", "screen", "click", "open app", "hey gizmo"],
    instructions: [
      "1. Always inspect the latest screenshot before issuing coordinates.",
      "2. Prefer keyboard shortcuts and semantic targets over fragile blind clicks.",
      "3. Pause and ask for confirmation before sending messages, deleting files, or making payments.",
    ].join("\n"),
    builtin: true,
    enabled: true,
  },
  {
    id: "builtin-study-coach",
    name: "Study & Writing Coach",
    slug: "study-coach",
    category: "Work",
    description:
      "Helps structure essays, notes, flashcards, and explanations clearly without losing the user's own voice.",
    triggers: ["essay", "study", "homework", "notes", "explain", "school"],
    instructions: [
      "1. Break complex topics into clear intuition first, then concrete examples.",
      "2. Keep prose direct, natural, and well-structured without robotic filler.",
      "3. When using Agent Mode for schoolwork, respect the user's chosen typing speed (Fast vs Human).",
    ].join("\n"),
    builtin: true,
    enabled: false,
  },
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
  let meta = {};
  let body = text.trim();
  if (fm) {
    body = fm[2].trim();
    for (const line of fm[1].split(/\r?\n/)) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim().toLowerCase();
      const val = line.slice(idx + 1).trim();
      meta[key] = val;
    }
  }
  const triggers = meta.triggers
    ? meta.triggers
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
  return {
    id: `custom-${slug}`,
    slug,
    name: meta.name || slug,
    category: meta.category || "Custom",
    description: meta.description || "Custom user skill",
    triggers,
    instructions: body,
    builtin: false,
    enabled: meta.enabled !== "false",
  };
}

function formatSkillMarkdown(skill) {
  const triggers = Array.isArray(skill.triggers)
    ? skill.triggers.join(", ")
    : String(skill.triggers || "");
  return [
    "---",
    `name: ${String(skill.name || skill.slug || "Custom Skill").replace(/\r?\n/g, " ")}`,
    `description: ${String(skill.description || "").replace(/\r?\n/g, " ")}`,
    `category: ${String(skill.category || "Custom").replace(/\r?\n/g, " ")}`,
    `triggers: ${triggers.replace(/\r?\n/g, " ")}`,
    `enabled: ${skill.enabled === false ? "false" : "true"}`,
    "---",
    "",
    String(skill.instructions || "").trim(),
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
    // Ignore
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
        const parsed = parseSkillMarkdown(
          fs.readFileSync(mdPath, "utf8"),
          entry.name,
        );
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
  const record = {
    id: `custom-${slug}`,
    slug,
    name: String(skill.name || slug).trim(),
    category: String(skill.category || "Custom").trim() || "Custom",
    description: String(skill.description || "").trim(),
    triggers: Array.isArray(skill.triggers)
      ? skill.triggers.map((t) => String(t).trim()).filter(Boolean)
      : String(skill.triggers || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
    instructions: String(skill.instructions || "").trim(),
    builtin: false,
    enabled: skill.enabled !== false,
  };
  fs.writeFileSync(
    path.join(folder, "SKILL.md"),
    formatSkillMarkdown(record),
    "utf8",
  );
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

function buildActiveSkillsPrompt(baseDir = DATA_DIR, extraRemoteSkills = []) {
  const active = listSkills(baseDir).filter((s) => s.enabled);
  const all = [...active, ...extraRemoteSkills.filter((s) => s && s.enabled)];
  if (!all.length) return "";
  return (
    "\n\n## Active Skills\n" +
    all
      .map(
        (s) =>
          `### ${s.name} (${s.category || "Skill"})\n${s.description ? s.description + "\n" : ""}${s.instructions || ""}`,
      )
      .join("\n\n")
  );
}

module.exports = {
  BUILTIN_SKILLS,
  slugify,
  parseSkillMarkdown,
  formatSkillMarkdown,
  listSkills,
  createOrUpdateSkill,
  toggleSkill,
  deleteCustomSkill,
  buildActiveSkillsPrompt,
};
