import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chatCompletion, loadGizmoLocalModel } = require("../electron/provider-client");
const { runAgentTurn } = require("../electron/agent-loop");

async function serverFor(handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const record = { method: req.method, url: req.url, body: body ? JSON.parse(body) : null };
    requests.push(record);
    const [status, data] = handler(record, requests);
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    settings: { gizmoServerUrl: `http://127.0.0.1:${server.address().port}`, gizmoToken: "test", gizmoRole: "admin" },
    requests,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
  };
}

const selected = "Muse-Glimmer-1.5-30B-Uncensored-Q5_K_M.gguf";
const changed = { code: "cli_model_changed", error: "The selected local model is no longer loaded.", loaded_model: "" };

test("a changed Gizmo model produces actionable recovery information through the agent", async () => {
  const mock = await serverFor(() => [409, changed]);
  try {
    const events = [];
    const result = await runAgentTurn({
      settings: mock.settings, provider: "gizmo", model: "local:" + selected,
      mode: "work", userMessage: "Hello", onEvent: (event) => events.push(event),
    });
    assert.equal(result.stopReason, "model_error");
    assert.deepEqual(result.modelRecovery, { model: selected, loadedModel: "" });
    assert.deepEqual(events.find((event) => event.type === "done").modelRecovery, result.modelRecovery);
    assert.match(result.reply, /selected local model is no longer loaded/i);
    assert.doesNotMatch(result.reply, /check sign-in/i);
    assert.equal(mock.requests.length, 1);
  } finally { await mock.close(); }
});

test("explicit model load waits until the selected model is ready", async () => {
  let polls = 0;
  const mock = await serverFor(({ url }) => {
    if (url === "/api/models/load") return [202, { loading: true, model: selected }];
    if (url === "/api/models/load-status") return [200, ++polls === 1
      ? { loading: true, model: selected, phase: "warming" }
      : { loading: false, loaded_model: selected, phase: "ready", healthy: true }];
    return [404, {}];
  });
  try {
    const result = await loadGizmoLocalModel(mock.settings, selected, { pollIntervalMs: 1, timeoutMs: 1000 });
    assert.equal(result.loadedModel, selected);
    assert.deepEqual(mock.requests[0].body, { filename: selected });
    assert.equal(mock.requests.filter((r) => r.url === "/api/models/load-status").length, 2);
  } finally { await mock.close(); }
});

test("a failed or replaced load is reported without retrying chat", async () => {
  const mock = await serverFor(({ url }) => url === "/api/models/load"
    ? [202, { loading: true, model: selected }]
    : [200, { loading: false, phase: "failed", error: "Insufficient memory", loaded_model: "" }]);
  try {
    await assert.rejects(loadGizmoLocalModel(mock.settings, selected, { pollIntervalMs: 1, timeoutMs: 1000 }), /Insufficient memory/);
    assert.ok(mock.requests.every((r) => r.url.startsWith("/api/models/load")));
  } finally { await mock.close(); }
});

test("unrelated errors do not offer model reload", async () => {
  const mock = await serverFor(() => [409, { code: "other", error: "Another operation is running" }]);
  try {
    const result = await runAgentTurn({
      settings: mock.settings, provider: "gizmo", model: "local:" + selected, mode: "work", userMessage: "Hello",
    });
    assert.equal(result.modelRecovery, undefined);
  } finally { await mock.close(); }
});

test("a model replaced during loading is never reported as ready", async () => {
  const mock = await serverFor(({ url }) => url === "/api/models/load"
    ? [202, { loading: true, model: selected }]
    : [200, { loading: false, healthy: true, loaded_model: "other.gguf", phase: "ready" }]);
  try {
    await assert.rejects(loadGizmoLocalModel(mock.settings, selected, { pollIntervalMs: 1, timeoutMs: 1000 }),
      /did not become ready/);
  } finally { await mock.close(); }
});

test("a concurrent model load is reported without starting another request", async () => {
  const mock = await serverFor(() => [409, { error: "Another model is currently loading" }]);
  try {
    await assert.rejects(loadGizmoLocalModel(mock.settings, selected, { pollIntervalMs: 1, timeoutMs: 1000 }),
      /Another model is currently loading/);
    assert.equal(mock.requests.length, 1);
  } finally { await mock.close(); }
});
