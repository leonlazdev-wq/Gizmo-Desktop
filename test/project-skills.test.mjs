import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const catalog = require("../electron/skill-catalog");
const { readProjectInstructions } = require("../electron/project-context");
const { dispatchDesktopTool, runAgentTurn, getToolSpecsForMode } = require("../electron/agent-loop");

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-project-skills-"));
  const workspace = path.join(root, "workspace");
  const data = path.join(root, "data");
  fs.mkdirSync(workspace);
  fs.mkdirSync(data);
  const write = (name, content) => {
    const file = path.join(workspace, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  write("AGENTS.md", "Run the project test command.");
  write("CLAUDE.md", "This fallback should not be loaded.");
  write("src/AGENTS.md", "Use the component conventions.");
  write("src/App.jsx", "export const App = () => null;\n");
  write(".agents/skills/react-components/SKILL.md", [
    "---", "name: React Components", "description: Build accessible React components.",
    "triggers: react, component", "---", "Use semantic elements and test rendering.",
    "x".repeat(15000),
  ].join("\n"));
  write("Skills/writing/report/SKILL.md", [
    "---", "name: Report Writing", "description: Prepare reports.", "mode: work",
    "triggers: report", "---", "Write for the intended audience.",
  ].join("\n"));
  return { workspace, data, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("project instructions follow directory scope and AGENTS takes precedence", () => {
  const f = fixture();
  try {
    const instructions = readProjectInstructions(f.workspace, "src/App.jsx", { file: true });
    assert.deepEqual(instructions.map((i) => i.path), ["AGENTS.md", "src/AGENTS.md"]);
    assert.equal(instructions[0].content, "Run the project test command.");
    assert.deepEqual(readProjectInstructions(f.workspace, "../other", { file: true }), []);
  } finally { f.cleanup(); }
});

test("catalog discovers project skills, filters modes and reads long instructions in pages", () => {
  const f = fixture();
  try {
    const skills = catalog.getSkillCatalog({ baseDir: f.data, workspacePath: f.workspace, mode: "code" });
    const selected = catalog.selectSkills(skills, "Fix the React component", f.workspace);
    assert.equal(selected[0].name, "React Components");
    assert.equal(selected[0].nextOffset, 6000);
    assert.ok(!skills.some((s) => s.name === "Report Writing"));
    const first = catalog.readSkill(skills, selected[0].id, f.workspace, 0, 12000);
    const second = catalog.readSkill(skills, selected[0].id, f.workspace, first.nextOffset, 12000);
    assert.equal(first.content.length, 12000);
    assert.equal(second.offset, 12000);
    assert.equal(second.nextOffset, null);
    const work = catalog.getSkillCatalog({ baseDir: f.data, workspacePath: f.workspace, mode: "work" });
    assert.ok(work.some((s) => s.name === "Report Writing"));
    assert.equal(catalog.selectSkills(skills, "hello", f.workspace).length, 0);
  } finally { f.cleanup(); }
});

test("follow-up requests retain the preceding task's skill context", () => {
  const f = fixture();
  try {
    const skills = catalog.getSkillCatalog({ baseDir: f.data, workspacePath: f.workspace });
    const query = catalog.skillQueryForTurn("Continue work", [
      { role: "user", content: "Fix the React component" },
      { role: "assistant", content: "The model stopped." },
    ]);
    assert.equal(catalog.selectSkills(skills, query, f.workspace)[0].name, "React Components");
    assert.equal(catalog.skillQueryForTurn("Write a report", []), "Write a report");
  } finally { f.cleanup(); }
});

test("generic verbs do not select an unrelated full-stack skill for a test task", () => {
  const f = fixture();
  try {
    const skills = catalog.getSkillCatalog({ baseDir: f.data, workspacePath: f.workspace });
    const selected = catalog.selectSkills(skills, "Fix the slug function and add regression tests", f.workspace);
    assert.ok(selected.some((skill) => skill.name === "Test-Driven Verification"));
    assert.ok(!selected.some((skill) => skill.name === "Full-Stack Feature Builder"));
  } finally { f.cleanup(); }
});

test("cross-file refactor requests select the refactoring skill", () => {
  const f = fixture();
  try {
    const skills = catalog.getSkillCatalog({ baseDir: f.data, workspacePath: f.workspace, mode: "code" });
    const selected = catalog.selectSkills(skills, "Rename an exported function across files and update imports", f.workspace);
    assert.ok(selected.some((skill) => skill.name === "Multi-File Refactoring"));
    const skill = selected.find((item) => item.name === "Multi-File Refactoring");
    assert.match(skill.prompt, /apply_patch/);
  } finally { f.cleanup(); }
});

test("file reads and skill tools return scoped project context", async () => {
  const f = fixture();
  try {
    const skills = catalog.getSkillCatalog({ baseDir: f.data, workspacePath: f.workspace });
    const context = { workspacePath: f.workspace, skillCatalog: skills };
    const read = await dispatchDesktopTool("read_file", { path: "src/App.jsx" }, context);
    assert.equal(read.result.projectInstructions[0].path, "src/AGENTS.md");
    const list = await dispatchDesktopTool("list_skills", { query: "React", limit: 3 }, context);
    assert.equal(list.result.skills[0].name, "React Components");
    const skill = await dispatchDesktopTool("read_skill", { id: list.result.skills[0].id }, context);
    assert.match(skill.result.content, /semantic elements/);
    assert.ok(getToolSpecsForMode("work").some((t) => t.name === "read_skill"));
  } finally { f.cleanup(); }
});

test("agent uses scoped instructions and selected skills during a complete tool round", async () => {
  const f = fixture();
  try {
    const prompts = [];
    const events = [];
    const result = await runAgentTurn({
      workspacePath: f.workspace, skillBaseDir: f.data, userMessage: "Fix the React component",
      onEvent: (event) => events.push(event),
      chatCompletionFn: async ({ messages }) => {
        prompts.push(messages);
        if (prompts.length === 1) return '<tool_call>{"tool":"read_file","params":{"path":"src/App.jsx"}}</tool_call>';
        return "The component is ready.";
      },
    });
    assert.match(prompts[0][0].content, /Run the project test command/);
    assert.match(prompts[0][0].content, /React Components/);
    assert.match(prompts[0][0].content, /read_skill/);
    assert.match(prompts[1].at(-1).content, /Use the component conventions/);
    assert.ok(events.find((e) => e.type === "skills_selected").skills.some((s) => s.name === "React Components"));
    assert.equal(result.reply, "The component is ready.");
  } finally { f.cleanup(); }
});
