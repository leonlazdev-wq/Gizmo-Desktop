import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { runAgentTurn, getToolSpecsForMode } = require("../electron/agent-loop");
const { declarations } = require("../electron/native-tools");

function sse(events) {
  const text = events.map((event) => "data: " + (typeof event === "string" ? event : JSON.stringify(event)) + "\n\n").join("");
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 13) controller.enqueue(bytes.slice(i, i + 13));
      controller.close();
    },
  }), { headers: { "content-type": "text/event-stream" } });
}

async function fixture(handler, run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-native-tools-"));
  const workspace = path.join(root, "workspace");
  const data = path.join(root, "data");
  fs.mkdirSync(workspace);
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(workspace, "item.txt"), "hello\n");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => handler(JSON.parse(options.body), url);
  try { return await run(workspace, data); }
  finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function turn(workspace, data, provider, settings, allowedToolNames = ["read_file", "list_files"]) {
  return runAgentTurn({
    workspacePath: workspace, skillBaseDir: data, provider, model: "fixture-model",
    settings: { ...settings, code: { approvalMode: "full_auto" } },
    userMessage: "Read the sample file.", allowedToolNames,
  });
}

test("native declarations retain required fields, types and nested edit schemas", () => {
  const tools = declarations(getToolSpecsForMode("code", { skydiveEnabled: true }));
  const read = tools.find((tool) => tool.name === "read_file").schema;
  assert.deepEqual(read.required, ["path"]);
  assert.equal(read.properties.start_line.type, "number");
  const edit = tools.find((tool) => tool.name === "multi_edit").schema;
  assert.equal(edit.properties.edits.items.properties.replace_all.type, "boolean");
  assert.deepEqual(edit.properties.edits.items.required, ["target", "replacement"]);
  assert.deepEqual(tools.find((tool) => tool.name === "set_goal_plan").schema.properties.steps.items.required, ["text"]);
  assert.deepEqual(tools.find((tool) => tool.name === "skydive_run").schema.properties.execution_mode.enum,
    ["act", "guide", "dry_run"]);
});

test("OpenAI-compatible streaming calls replay multiple results using tool roles", async () => {
  const requests = [];
  await fixture((body) => {
    requests.push(body);
    if (requests.length === 1) return sse([
      { choices: [{ delta: { tool_calls: [
        { index: 0, id: "call_a", function: { name: "read_file", arguments: '{"pa' } },
        { index: 1, id: "call_b", function: { name: "list_files", arguments: '{"dir":' } },
      ] } }] },
      { choices: [{ delta: { tool_calls: [
        { index: 0, function: { arguments: 'th":"item.txt"}' } },
        { index: 1, function: { arguments: '"."}' } },
      ] }, finish_reason: "tool_calls" }] }, "[DONE]",
    ]);
    return sse([{ choices: [{ delta: { content: "Read successfully." }, finish_reason: "stop" }] }, "[DONE]"]);
  }, async (workspace, data) => {
    const result = await turn(workspace, data, "custom", { customOpenAiUrl: "http://fixture.invalid" });
    assert.equal(result.reply, "Read successfully.");
    assert.deepEqual(result.toolCalls.map((call) => call.status), ["done", "done"]);
  });
  assert.deepEqual(requests[0].tools.map((tool) => tool.function.name), ["list_files", "read_file"]);
  const messages = requests[1].messages;
  const assistant = messages.find((message) => message.tool_calls);
  assert.equal(assistant.tool_calls[0].id, "call_a");
  assert.deepEqual(messages.filter((message) => message.role === "tool").map((message) => message.tool_call_id),
    ["call_a", "call_b"]);
  assert.match(messages.find((message) => message.tool_call_id === "call_a").content, /hello/);
});

test("Anthropic streaming replays tool blocks and error results", async () => {
  const requests = [];
  await fixture((body) => {
    requests.push(body);
    if (requests.length === 1) return sse([
      { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_1", name: "read_file", input: {} } },
      { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"path":' } },
      { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '"missing.txt"}' } },
      { type: "message_delta", delta: { stop_reason: "tool_use" } }, { type: "message_stop" },
    ]);
    return sse([
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "File missing." } },
      { type: "message_stop" },
    ]);
  }, async (workspace, data) => {
    const result = await turn(workspace, data, "anthropic", { anthropicApiKey: "fixture" });
    assert.equal(result.reply, "File missing.");
    assert.equal(result.toolCalls[0].status, "error");
  });
  assert.equal(requests[0].tools.find((tool) => tool.name === "read_file").input_schema.type, "object");
  const messages = requests[1].messages;
  assert.equal(messages.at(-2).content[0].type, "tool_use");
  assert.equal(messages.at(-2).content[0].input.path, "missing.txt");
  assert.equal(messages.at(-1).content[0].tool_use_id, "toolu_1");
  assert.equal(messages.at(-1).content[0].is_error, true);
});

test("Gemini preserves function-call parts and thought signatures on replay", async () => {
  const requests = [];
  const part = { functionCall: { id: "gemini_call", name: "read_file", args: { path: "item.txt" } },
    thoughtSignature: "fixture-signature" };
  await fixture((body) => {
    requests.push(body);
    return Response.json({ candidates: [{ content: { parts: requests.length === 1
      ? [{ thought: true, text: "Thinking" }, part] : [{ text: "Read successfully." }] } }] });
  }, async (workspace, data) => {
    const result = await turn(workspace, data, "gemini", { geminiApiKey: "fixture" });
    assert.equal(result.reply, "Read successfully.");
    assert.equal(result.toolCalls[0].status, "done");
  });
  assert.equal(requests[0].tools[0].functionDeclarations[0].parametersJsonSchema.type, "object");
  assert.deepEqual(requests[1].contents.at(-2).parts[1], part);
  const response = requests[1].contents.at(-1).parts[0].functionResponse;
  assert.equal(response.name, "read_file");
  assert.equal(response.id, "gemini_call");
  assert.match(response.response.output, /hello/);
});

test("unsupported native tools fall back once and continue with text calls", async () => {
  const requests = [];
  await fixture((body) => {
    requests.push(body);
    if (requests.length === 1) return Response.json({ error: "This model does not support tools" }, { status: 400 });
    const content = requests.length === 2 ? '<tool_call>{"tool":"read_file","params":{"path":"item.txt"}}</tool_call>' : "Done.";
    return Response.json({ choices: [{ message: { content } }] });
  }, async (workspace, data) => {
    const result = await turn(workspace, data, "custom", { customOpenAiUrl: "http://fixture.invalid" });
    assert.equal(result.reply, "Done.");
    assert.equal(result.toolCalls[0].status, "done");
  });
  assert.ok(requests[0].tools.length);
  assert.equal(requests[1].tools, undefined);
  assert.equal(requests[2].tools, undefined);
  assert.ok(requests[2].messages.some((message) => message.content.includes("hello")));
});

test("an interrupted native call never executes an incomplete edit", async () => {
  await fixture(() => sse([{ choices: [{ delta: { tool_calls: [{
    index: 0, id: "call_1", function: { name: "write_file", arguments: '{"path":"new.txt","content":"hello"}' },
  }] } }] }]), async (workspace, data) => {
    const result = await turn(workspace, data, "custom", { customOpenAiUrl: "http://fixture.invalid" }, ["write_file"]);
    assert.equal(result.stopReason, "model_error");
    assert.match(result.reply, /before its tool call was complete/);
    assert.equal(fs.existsSync(path.join(workspace, "new.txt")), false);
  });
});
