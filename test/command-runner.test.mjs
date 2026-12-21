import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { runCommand } = require("../electron/workspace-tools");
const { runAgentTurn } = require("../electron/agent-loop");

async function fixture(script, run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-command-"));
  fs.writeFileSync(path.join(root, "task.cjs"), script);
  try { return await run(root); }
  finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}

test("commands stream output and can be canceled while running", { timeout: 10000 }, async () => {
  await fixture("process.stdout.write('started\\n'); setInterval(() => {}, 1000);", async (root) => {
    const controller = new AbortController();
    const chunks = [];
    const result = await runCommand(root, "node task.cjs", 5000, {
      signal: controller.signal,
      onOutput: (chunk) => { chunks.push(chunk); controller.abort(); },
    });
    assert.equal(result.canceled, true);
    assert.equal(result.ok, false);
    assert.equal(result.timedOut, false);
    assert.ok(chunks.some((chunk) => chunk.stream === "stdout" && chunk.text.includes("started")));
  });
});

test("command output is bounded and retains the end of long logs", async () => {
  await fixture("process.stdout.write('BEGIN' + 'x'.repeat(80000) + 'END'); process.stderr.write('warning');",
    async (root) => {
      const result = await runCommand(root, "node task.cjs");
      assert.equal(result.ok, true);
      assert.equal(result.stdoutTruncated, true);
      assert.match(result.stdout, /^BEGIN/);
      assert.match(result.stdout, /END$/);
      assert.ok(result.stdout.length < 33000);
      assert.equal(result.stderr, "warning");
    });
});

test("commands time out and already-aborted commands never start", { timeout: 10000 }, async () => {
  await fixture("setInterval(() => {}, 1000);", async (root) => {
    const timed = await runCommand(root, "node task.cjs", 1000);
    assert.equal(timed.timedOut, true);
    assert.equal(timed.canceled, false);
    const controller = new AbortController();
    controller.abort();
    const canceled = await runCommand(root, "node task.cjs", 5000, { signal: controller.signal });
    assert.equal(canceled.canceled, true);
    assert.equal(canceled.exitCode, null);
  });
});

test("stopping an agent command preserves its tool history and streams output", { timeout: 10000 }, async () => {
  await fixture("process.stdout.write('started\\n'); setInterval(() => {}, 1000);", async (root) => {
    const controller = new AbortController();
    const events = [];
    const result = await runAgentTurn({
      workspacePath: root, skillBaseDir: path.join(root, "data"), userMessage: "Run the command",
      settings: { code: { approvalMode: "full_auto" } }, signal: controller.signal,
      chatCompletionFn: async () => '<tool_call>{"tool":"run_command","params":{"command":"node task.cjs"}}</tool_call>',
      onEvent: (event) => {
        events.push(event);
        if (event.type === "tool_output") controller.abort();
      },
    });
    assert.equal(result.stopReason, "cancelled");
    assert.equal(result.toolCalls.length, 1);
    assert.equal(result.toolCalls[0].result.result.canceled, true);
    assert.ok(events.some((event) => event.type === "tool_output"));
    assert.ok(events.some((event) => event.type === "done" && event.stopReason === "cancelled"));
  });
});

test("canceling a command also stops its child process", { timeout: 10000 }, async () => {
  await fixture("const { spawn } = require('node:child_process'); " +
    "spawn(process.execPath, ['child.cjs'], { stdio: 'inherit' }); " +
    "process.stdout.write('child started'); setInterval(() => {}, 1000);", async (root) => {
    fs.writeFileSync(path.join(root, "child.cjs"),
      "setTimeout(() => require('node:fs').writeFileSync('still-running', 'yes'), 1500);");
    const controller = new AbortController();
    const result = await runCommand(root, "node task.cjs", 5000, {
      signal: controller.signal, onOutput: () => controller.abort(),
    });
    assert.equal(result.canceled, true);
    await new Promise((resolve) => setTimeout(resolve, 1800));
    assert.equal(fs.existsSync(path.join(root, "still-running")), false);
  });
});
