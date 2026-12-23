import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { runAgentTurn, getToolSpecsForMode, createInlineThinkingRouter, stripInlineThinking } = require("../electron/agent-loop");

function call(tool, params) {
  return `<tool_call>${JSON.stringify({ tool, params })}</tool_call>`;
}

test("Code Agent exposes real terminal tools and executes them inside the selected workspace", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-agent-terminal-"));
  const workspace = path.join(root, "workspace");
  const data = path.join(root, "data");
  fs.mkdirSync(workspace);
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(workspace, "check.cjs"), 'console.log("terminal tool works");\n');
  assert.ok(getToolSpecsForMode("code").some((spec) => spec.name === "run_command"));
  assert.equal(getToolSpecsForMode("work").some((spec) => spec.name === "run_command"), false);
  assert.ok(getToolSpecsForMode("work", { workspaceAvailable: true }).some((spec) => spec.name === "run_command"));
  assert.ok(getToolSpecsForMode("work").some((spec) => spec.name === "web_search"));
  let round = 0;
  try {
    const result = await runAgentTurn({
      workspacePath: workspace,
      skillBaseDir: data,
      mode: "code",
      settings: { code: { approvalMode: "full_auto" } },
      userMessage: "Run check.cjs in the terminal and report what it prints.",
      chatCompletionFn: async ({ messages }) => {
        if (round++ === 0) return call("run_command", { command: "node check.cjs" });
        assert.match(messages.at(-1).content, /terminal tool works/);
        return "The terminal printed: terminal tool works.";
      },
    });
    assert.equal(result.toolCalls.length, 1);
    assert.equal(result.toolCalls[0].tool, "run_command");
    assert.equal(result.toolCalls[0].status, "done");
    assert.equal(result.toolCalls[0].result.result.stdout, "terminal tool works");
    assert.match(result.reply, /terminal tool works/);

    let workRound = 0;
    let workApprovals = 0;
    const workResult = await runAgentTurn({
      workspacePath: workspace,
      skillBaseDir: data,
      mode: "work",
      settings: { code: { approvalMode: "auto_edit" } },
      userMessage: "Run the current workspace check script.",
      requestApproval: async (entry) => {
        workApprovals++;
        assert.equal(entry.tool, "run_command");
        return true;
      },
      chatCompletionFn: async ({ messages }) => {
        if (workRound++ === 0) return call("run_command", { command: "node check.cjs" });
        assert.match(messages.at(-1).content, /terminal tool works/);
        return "The workspace check passed.";
      },
    });
    assert.equal(workResult.toolCalls[0].status, "done");
    assert.equal(workApprovals, 1);
    assert.match(workResult.reply, /workspace check passed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("inline local-model thinking tags stream as reasoning and stay out of the answer", () => {
  const visible = [];
  const thinking = [];
  const router = createInlineThinkingRouter((token) => visible.push(token), (token) => thinking.push(token));
  for (const token of ["Answer: ", "<thi", "nk>checking ", "the result", "</thi", "nk> 4"]) router.push(token);
  router.flush();

  assert.equal(visible.join(""), "Answer:  4");
  assert.equal(thinking.join(""), "checking the result");
  assert.equal(stripInlineThinking("<think>private detail</think>Answer"), "Answer");
});

test("live inline model reasoning is retained in the completed agent turn", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-inline-thinking-"));
  const events = [];
  try {
    const result = await runAgentTurn({
      skillBaseDir: root,
      userMessage: "What is 2 + 2?",
      onEvent: (event) => events.push(event),
      chatCompletionFn: async ({ onToken }) => {
        for (const token of ["<thi", "nk>Checking the arithmetic.", "</think>", " 4"]) onToken(token);
        return "<think>Checking the arithmetic.</think> 4";
      },
    });
    assert.equal(result.reply, "4");
    assert.equal(result.thinking, "Checking the arithmetic.");
    assert.match(events.filter((event) => event.type === "thinking").map((event) => event.token).join(""), /Checking the arithmetic\./);
    assert.equal(events.filter((event) => event.type === "token").map((event) => event.token).join("").includes("<think>"), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an initial promise is corrected into a real tool call before the turn can finish", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-initial-tool-loop-"));
  const workspace = path.join(root, "workspace");
  const data = path.join(root, "data");
  fs.mkdirSync(workspace);
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(workspace, "item.js"), "export const status = 'old';\n");
  let step = 0;
  const events = [];
  try {
    const result = await runAgentTurn({
      workspacePath: workspace,
      skillBaseDir: data,
      settings: { code: { approvalMode: "full_auto" } },
      userMessage: "Edit item.js and run the test",
      onEvent: (event) => events.push(event),
      chatCompletionFn: async ({ messages }) => {
        if (step++ === 0) return "I'll edit the file and verify the test now.";
        if (step === 2) {
          assert.match(messages.at(-1).content, /You promised to perform the requested task/);
          return call("edit_file", { path: "item.js", target: "old", replacement: "ready" });
        }
        assert.match(fs.readFileSync(path.join(workspace, "item.js"), "utf8"), /ready/);
        return "Updated item.js and verified the change.";
      },
    });

    assert.equal(result.reply, "Updated item.js and verified the change.");
    assert.deepEqual(result.toolCalls.map((tool) => tool.status), ["done"]);
    assert.ok(events.some((event) => event.type === "agent_status" && /real tool call/.test(event.message)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a coding turn recovers from a failed edit and verifies the change", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-coding-turn-"));
  const workspace = path.join(root, "workspace");
  const data = path.join(root, "data");
  fs.mkdirSync(workspace);
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(workspace, "AGENTS.md"), "Run node check.cjs after changes.");
  fs.writeFileSync(path.join(workspace, "answer.cjs"), "module.exports = 41;\n");
  fs.writeFileSync(path.join(workspace, "check.cjs"),
    'require("node:assert/strict").equal(require("./answer.cjs"), 42); console.log("check passed");\n');
  const events = [];
  let step = 0;
  try {
    const result = await runAgentTurn({
      workspacePath: workspace,
      skillBaseDir: data,
      settings: { code: { approvalMode: "full_auto" } },
      userMessage: "Fix the answer and run the test",
      onEvent: (event) => events.push(event),
      chatCompletionFn: async ({ messages }) => {
        const feedback = messages.at(-1).content;
        switch (step++) {
          case 0:
            assert.match(messages[0].content, /Run node check.cjs/);
            return call("read_file", { path: "answer.cjs" });
          case 1:
            assert.match(feedback, /module.exports = 41/);
            return call("edit_file", { path: "answer.cjs", target: "wrong target", replacement: "42" });
          case 2:
            assert.match(feedback, /not found|did not match|could not find/i);
            return call("edit_file", { path: "answer.cjs", target: "41", replacement: "42" });
          case 3:
            assert.match(feedback, /"ok":true/);
            return call("run_command", { command: "node check.cjs" });
          case 4:
            assert.match(feedback, /check passed/);
            return "Updated the answer and verified the test.";
          default:
            throw new Error("Unexpected extra model round");
        }
      },
    });
    assert.equal(result.reply, "Updated the answer and verified the test.");
    assert.equal(fs.readFileSync(path.join(workspace, "answer.cjs"), "utf8"), "module.exports = 42;\n");
    assert.deepEqual(result.toolCalls.map((entry) => entry.status), ["done", "error", "done", "done"]);
    assert.ok(events.some((event) => event.type === "done"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a new directory's instructions are presented before the first edit", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-scoped-turn-"));
  const workspace = path.join(root, "workspace");
  const data = path.join(root, "data");
  fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(workspace, "src", "AGENTS.md"), "Use named exports.");
  fs.writeFileSync(path.join(workspace, "src", "item.js"), "export const count = 1;\n");
  let step = 0;
  try {
    const result = await runAgentTurn({
      workspacePath: workspace, skillBaseDir: data,
      settings: { code: { approvalMode: "full_auto" } },
      userMessage: "Update the count",
      chatCompletionFn: async ({ messages }) => {
        const edit = call("edit_file", { path: "src/item.js", target: "1", replacement: "2" });
        if (step++ === 0) return edit;
        if (step === 2) {
          assert.match(messages.at(-1).content, /Use named exports/);
          assert.match(fs.readFileSync(path.join(workspace, "src", "item.js"), "utf8"), /1/);
          return edit;
        }
        return "Updated.";
      },
    });
    assert.deepEqual(result.toolCalls.map((entry) => entry.status), ["error", "done"]);
    assert.match(fs.readFileSync(path.join(workspace, "src", "item.js"), "utf8"), /2/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a model interruption preserves completed edits and supplies context on continuation", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-resume-turn-"));
  const workspace = path.join(root, "workspace");
  const data = path.join(root, "data");
  fs.mkdirSync(workspace);
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(workspace, "item.js"), "export const count = 1;\n");
  let step = 0;
  try {
    const result = await runAgentTurn({
      workspacePath: workspace, skillBaseDir: data,
      settings: { code: { approvalMode: "full_auto" } },
      userMessage: "Update the count",
      chatCompletionFn: async () => {
        if (step++ === 0) return call("edit_file", { path: "item.js", target: "1", replacement: "2" });
        throw new Error("Connection interrupted");
      },
    });
    assert.equal(result.stopReason, "model_error");
    assert.equal(result.toolCalls[0].status, "done");
    assert.match(fs.readFileSync(path.join(workspace, "item.js"), "utf8"), /2/);
    const resumed = await runAgentTurn({
      workspacePath: workspace, skillBaseDir: data, userMessage: "Continue",
      history: [{ role: "assistant", content: result.reply, ...result }],
      chatCompletionFn: async ({ messages }) => {
        assert.match(messages[1].content, /"tool":"edit_file","status":"done","path":"item.js"/);
        return "Continuing from the current state.";
      },
    });
    assert.equal(resumed.stopReason, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an interrupted first response retains visible text and can be retried", async () => {
  const result = await runAgentTurn({
    userMessage: "Explain the example",
    chatCompletionFn: async ({ onToken }) => {
      onToken("Here is the example.");
      throw new Error("The model connection was interrupted.");
    },
  });
  assert.equal(result.stopReason, "model_error");
  assert.match(result.reply, /Here is the example/);
  assert.match(result.reply, /connection was interrupted/);
  assert.equal(result.toolCalls.length, 0);
});

test("a limited tool turn reports unavailable tools without executing them", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-limited-turn-"));
  const data = path.join(root, "data");
  fs.mkdirSync(data);
  let step = 0;
  try {
    const result = await runAgentTurn({
      workspacePath: root, skillBaseDir: data, userMessage: "Inspect the project",
      allowedToolNames: ["read_file"],
      chatCompletionFn: async ({ messages }) => {
        if (step++ === 0) return call("write_file", { path: "item.js", content: "changed" });
        assert.match(messages.at(-1).content, /unavailable for this turn/);
        return "Inspection complete.";
      },
    });
    assert.equal(result.toolCalls[0].status, "error");
    assert.equal(fs.existsSync(path.join(root, "item.js")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a turn that reaches its tool limit offers a resumable result", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-limit-turn-"));
  const workspace = path.join(root, "workspace");
  const data = path.join(root, "data");
  fs.mkdirSync(workspace);
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(workspace, "item.js"), "export const count = 1;\n");
  let step = 0;
  try {
    const result = await runAgentTurn({
      workspacePath: workspace, skillBaseDir: data, userMessage: "Inspect the item",
      chatCompletionFn: async () => step++ < 16 ? call("read_file", { path: "item.js" }) : "Inspected the item.",
    });
    assert.equal(result.stopReason, "round_limit");
    assert.equal(result.toolCalls.length, 16);
    assert.match(result.reply, /step limit/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
