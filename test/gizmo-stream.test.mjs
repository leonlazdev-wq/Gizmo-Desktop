import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chatCompletion } = require("../electron/provider-client");

async function withStream(events, check, { keepOpen = false, dropFirst = false } = {}) {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    if (dropFirst && requests === 1) {
      req.socket.destroy();
      return;
    }
    req.resume();
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const event of events) {
      res.write(`data: ${typeof event === "string" ? event : JSON.stringify(event)}\r\n\r\n`);
    }
    if (!keepOpen) res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const settings = {
      gizmoServerUrl: `http://127.0.0.1:${server.address().port}`,
      gizmoToken: "fixture-token",
      gizmoRole: "admin",
    };
    await check((onToken) => chatCompletion({
      settings, provider: "gizmo", model: "local:fixture.gguf",
      messages: [{ role: "user", content: "Hello" }], onToken,
      signal: AbortSignal.timeout(2000),
    }), () => requests);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("Gizmo stream rejects errors after partial text", async () => {
  await withStream([{ content: "Partial answer" }, { error: "Connection interrupted" }, "[DONE]"], async (run) => {
    const tokens = [];
    await assert.rejects(run((token) => tokens.push(token)), /Connection interrupted/);
    assert.deepEqual(tokens, ["Partial answer"]);
  });
});

test("Gizmo stream rejects an unexpected EOF after partial text", async () => {
  await withStream([{ content: "Partial answer" }], async (run, requests) => {
    await assert.rejects(run(), /ended before completion/);
    assert.equal(requests(), 1);
  });
});

test("Gizmo raw chat retries a connection lost before output once", async () => {
  await withStream([{ content: "Recovered" }, "[DONE]"], async (run, requests) => {
    assert.equal(await run(), "Recovered");
    assert.equal(requests(), 2);
  }, { dropFirst: true });
});

test("Gizmo raw chat never retries after a thought or a server error", async () => {
  await withStream([{ thought: "Thinking" }], async (run, requests) => {
    await assert.rejects(run(), /ended before completion/);
    assert.equal(requests(), 1);
  });
  await withStream([{ error: "Provider unavailable" }, "[DONE]"], async (run, requests) => {
    await assert.rejects(run(), /Provider unavailable/);
    assert.equal(requests(), 1);
  });
});

test("Gizmo stream finishes at DONE even when the connection stays open", async () => {
  await withStream([{ thought: "Thinking" }, { content: "Complete ✓" }, "[DONE]"], async (run) => {
    assert.equal(await run(), "Complete ✓");
  }, { keepOpen: true });
});

test("Gizmo stream explains a completed response with no visible answer", async () => {
  await withStream([{ thought: "Thinking" }, "[DONE]"], async (run) => {
    await assert.rejects(run(), /returned no answer/);
  });
});

test("Gizmo stream reports malformed events and callback failures", async () => {
  await withStream(["{broken", "[DONE]"], async (run) => {
    await assert.rejects(run(), /invalid stream event/);
  });
  await withStream([{ content: "Hello" }, "[DONE]"], async (run) => {
    await assert.rejects(run(() => { throw new Error("callback failed"); }), /callback failed/);
  });
});
