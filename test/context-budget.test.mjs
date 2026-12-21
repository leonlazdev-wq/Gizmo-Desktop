import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { contextBudget, compactAgentMessages, summarizeToolRound } = require("../electron/context-budget");
const { runAgentTurn } = require("../electron/agent-loop");

test("small conversations remain unchanged and budgets are bounded", () => {
  const messages = [{ role: "system", content: "Rules" }, { role: "user", content: "Task" }];
  const result = compactAgentMessages(messages);
  assert.equal(result.messages, messages);
  assert.equal(result.compacted, false);
  assert.equal(contextBudget(-1), 72000);
  assert.equal(contextBudget(1), 24000);
  assert.equal(contextBudget(999999), 240000);
});

test("compaction keeps the task, image and recent results while summarizing earlier actions", () => {
  const system = { role: "system", content: "S".repeat(6000) };
  const task = { role: "user", content: "Fix the parser", imageDataUrl: "data:image/png;base64,abc" };
  const messages = [system, { role: "user", content: "H".repeat(12000) }, task];
  const summaries = new Map();
  for (let i = 0; i < 4; i++) {
    summaries.set(messages.length, "read_file src/file" + i + " (done)");
    messages.push({ role: "assistant", content: "call " + i }, { role: "user", content: "R".repeat(9000) + i });
  }
  const result = compactAgentMessages(messages, { turnStart: 2, summaries, maxChars: 24000 });
  assert.equal(result.compacted, true);
  assert.equal(result.messages[0], system);
  const current = result.messages.find((message) => message.imageDataUrl);
  assert.equal(current.imageDataUrl, task.imageDataUrl);
  assert.match(current.content, /Fix the parser/);
  assert.match(current.content, /read_file src\/file0/);
  assert.match(result.messages.at(-1).content, /3$/);
  assert.equal(messages[2].content, "Fix the parser");
});

test("tool summaries retain paths and command outcomes", () => {
  const summary = summarizeToolRound(
    [{ tool: "edit_file", params: { path: "src/a.js" } }, { tool: "run_command", params: { command: "node check.cjs" } }],
    [{ result: { ok: true } }, { result: { ok: false, result: { exitCode: 1, stderr: "test failed" } } }],
  );
  assert.match(summary, /edit_file src\/a.js \(done\)/);
  assert.match(summary, /node check.cjs \(failed, exit 1\) test failed/);
});

test("compaction retains relevant scoped instructions and an omitted user request", () => {
  const messages = [
    { role: "system", content: "Rules".repeat(1200) },
    { role: "user", content: "Fix the parser without changing its API." },
    { role: "assistant", content: "H".repeat(30000) },
    { role: "user", content: "Continue" },
    { role: "assistant", content: "Read file" },
    { role: "user", content: "R".repeat(30000) },
  ];
  const result = compactAgentMessages(messages, {
    turnStart: 3, maxChars: 24000,
    scopedInstructions: [{ path: "src/AGENTS.md", content: "Keep the public API." }],
  });
  const task = result.messages.find((message) => message.content.startsWith("Continue"));
  assert.match(task.content, /Fix the parser without changing its API/);
  assert.match(task.content, /src\/AGENTS.md/);
  assert.match(task.content, /Keep the public API/);
  assert.match(result.messages.at(-1).content, /condensed/);
});

test("long agent turns notify once and retain the latest tool result", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-context-test-"));
  const data = path.join(root, "data");
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(root, "large.txt"), "important line\n".repeat(1200));
  const events = [];
  let step = 0;
  try {
    const result = await runAgentTurn({
      workspacePath: root, skillBaseDir: data, userMessage: "Inspect the large file",
      settings: { code: { contextBudgetChars: 24000 } },
      onEvent: (event) => events.push(event),
      chatCompletionFn: async ({ messages }) => {
        if (step++ < 3) return '<tool_call>{"tool":"read_file","params":{"path":"large.txt"}}</tool_call>';
        assert.match(messages.at(-1).content, /important line/);
        assert.match(messages[1].content, /Inspect the large file/);
        return "Inspected.";
      },
    });
    assert.equal(result.reply, "Inspected.");
    assert.equal(events.filter((event) => event.type === "context_compacted").length, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("compaction removes native metadata from clipped tool exchanges", () => {
  const assistant = { role: "assistant", content: "A".repeat(30000), nativeResponse: { calls: [{ id: "call" }] } };
  const result = { role: "user", content: "R".repeat(30000), toolResults: [{ id: "call", content: "result" }] };
  const messages = [{ role: "system", content: "Rules" }, { role: "user", content: "Task" }, assistant, result];
  assert.equal(compactAgentMessages(messages, { turnStart: 1, maxChars: 100000 }).messages[2], assistant);
  const compacted = compactAgentMessages(messages, { turnStart: 1, maxChars: 24000 });
  assert.equal(compacted.compacted, true);
  assert.equal(compacted.messages[2].nativeResponse, undefined);
  assert.equal(compacted.messages[3].toolResults, undefined);
  assert.match(compacted.messages[3].content, /condensed/);
});
