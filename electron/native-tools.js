// Translate the shared tool catalog and conversation into each provider's tool format.
const { randomUUID } = require("node:crypto");

const ENUMS = {
  kind: ["markdown", "code", "mermaid", "html"],
  execution_mode: ["act", "guide", "dry_run"],
  typing_speed: ["fast", "human"],
  speed: ["fast", "human"],
};

function objectSchema(properties, required = []) {
  return { type: "object", properties, required, additionalProperties: false };
}

function arraySchema(name) {
  if (name === "edits") {
    return { type: "array", items: objectSchema({
      target: { type: "string" }, replacement: { type: "string" },
      replace_all: { type: "boolean" }, occurrence: { type: "integer" },
    }, ["target", "replacement"]) };
  }
  if (name === "steps") {
    return { type: "array", items: objectSchema({
      text: { type: "string" }, status: { type: "string", enum: ["pending", "in_progress", "done"] },
    }, ["text"]) };
  }
  return { type: "array", items: { type: "string" } };
}

function toolSchema(spec) {
  const properties = {};
  const required = [];
  for (const [name, meta] of Object.entries(spec.parameters || spec.params || {})) {
    const description = typeof meta === "string" ? meta : String(meta?.description || "");
    const hint = typeof meta === "string" ? meta : String(meta?.type || "string");
    const optional = typeof meta === "string" ? /\boptional\b|\?/i.test(meta) : meta?.required === false;
    const type = /\barray\b/i.test(hint) ? "array" : /\bboolean\b/i.test(hint) ? "boolean"
      : /\binteger\b/i.test(hint) ? "integer" : /\bnumber\b/i.test(hint) ? "number" : "string";
    properties[name] = {
      ...(type === "array" ? arraySchema(name) : { type }),
      ...(type === "string" && ENUMS[name] ? { enum: ENUMS[name] } : {}),
      ...(description ? { description } : {}),
    };
    if (!optional) required.push(name);
  }
  return objectSchema(properties, required);
}

function declarations(specs) {
  return (Array.isArray(specs) ? specs : []).map((spec) => ({
    name: spec.name, description: spec.summary || spec.description || spec.name, schema: toolSchema(spec),
  }));
}

function parseArgs(value) {
  const args = typeof value === "string" ? JSON.parse(value || "{}") : value || {};
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Invalid tool arguments.");
  return args;
}

function nativeResponse(family, payload) {
  let text = "";
  let calls = [];
  let replay;
  if (family === "openai") {
    text = typeof payload.content === "string" ? payload.content : "";
    const raw = Array.isArray(payload.tool_calls) ? payload.tool_calls : [];
    calls = raw.map((call) => ({
      id: call.id || "call_" + randomUUID(), name: call.function?.name, args: parseArgs(call.function?.arguments),
    }));
    replay = {
      content: text || null,
      tool_calls: calls.map((call) => ({
        id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) },
      })),
      ...(payload.reasoning_content ? { reasoning_content: payload.reasoning_content } : {}),
    };
  } else if (family === "anthropic") {
    replay = payload;
    text = payload.filter((block) => block.type === "text").map((block) => block.text || "").join("");
    calls = payload.filter((block) => block.type === "tool_use").map((block) => ({
      id: block.id, name: block.name, args: parseArgs(block.input),
    }));
  } else if (family === "gemini") {
    replay = payload;
    text = payload.filter((part) => !part.thought && typeof part.text === "string").map((part) => part.text).join("");
    calls = payload.filter((part) => part.functionCall).map((part) => ({
      id: part.functionCall.id || "call_" + randomUUID(),
      providerId: part.functionCall.id, name: part.functionCall.name, args: parseArgs(part.functionCall.args),
    }));
  } else throw new Error("Unknown tool response format.");
  if (calls.some((call) => !call.id || typeof call.name !== "string" || !call.name)) {
    throw new Error("The model returned an incomplete tool call.");
  }
  return calls.length ? { family, text, calls, replay } : null;
}

function nativeReply(response) {
  const calls = response.calls.map((call) =>
    "<tool_call>" + JSON.stringify({ tool: call.name, params: call.args }) + "</tool_call>");
  return [response.text, ...calls].filter(Boolean).join("\n");
}

function matchingPair(messages, index, family) {
  const native = messages[index]?.nativeResponse;
  const results = messages[index + 1]?.toolResults;
  if (native?.family !== family || !Array.isArray(results) || results.length !== native.calls.length) return null;
  return results.every((result, i) => result.id === native.calls[i].id) ? { native, results } : null;
}

module.exports = { declarations, nativeResponse, nativeReply, matchingPair };
