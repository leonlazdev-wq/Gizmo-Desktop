/**
 * Local multi-step agent loop for Code Mode and Work Mode.
 * Parses structured <tool_call>{...}</tool_call> or fenced JSON tool blocks,
 * executes workspace tools locally, and streams live status updates to the UI.
 */

const { chatCompletion, EFFORT_PROFILES } = require("./provider-client");
const { CODE_TOOL_DEFINITIONS, executeWorkspaceTool } = require("./workspace-tools");
const { buildActiveSkillsPrompt } = require("./skills-store");

function buildSystemPrompt({ mode, effort, workspacePath, skillsPrompt }) {
  const effortProfile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;

  if (mode === "code") {
    const toolLines = CODE_TOOL_DEFINITIONS.map(
      (t) => `- ${t.name}(${Object.keys(t.params).join(", ")}) — ${t.description}`,
    ).join("\n");

    return [
      "You are Gizmo Desktop in CODE MODE — an expert software engineering studio (like Antigravity and Codex).",
      `Workspace root: ${workspacePath || "(no folder opened yet — ask the user to open a project folder if file access is needed)"}`,
      `Effort level: ${effortProfile.label.toUpperCase()} — ${effortProfile.guidance}`,
      "",
      "## Local Engineering Tools",
      "When you need to inspect files, edit code, search the repo, or run commands, output a single tool call block:",
      '<tool_call>{"tool":"read_file","params":{"path":"src/App.jsx"}}</tool_call>',
      "Wait for the tool result before continuing. When the task is complete, answer clearly without a tool_call block.",
      "",
      "Available tools:",
      toolLines,
      skillsPrompt || "",
    ].join("\n");
  }

  // Work Mode
  return [
    "You are Gizmo Desktop in WORK MODE — a calm, sharp research, writing, planning, and productivity partner.",
    `Effort level: ${effortProfile.label.toUpperCase()} — ${effortProfile.guidance}`,
    "",
    "You can fetch public pages when needed using:",
    '<tool_call>{"tool":"fetch_url","params":{"url":"https://..."}}</tool_call>',
    "Structure long answers with clean markdown headings, concise tables, and actionable next steps.",
    skillsPrompt || "",
  ].join("\n");
}

function extractToolCall(text) {
  const raw = String(text || "");
  const xmlMatch = raw.match(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/i);
  if (xmlMatch) {
    try {
      const parsed = JSON.parse(xmlMatch[1]);
      if (parsed && typeof parsed.tool === "string") {
        return {
          tool: parsed.tool,
          params: parsed.params && typeof parsed.params === "object" ? parsed.params : {},
          preamble: raw.slice(0, xmlMatch.index).trim(),
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

async function runAgentTurn({
  settings,
  mode,
  effort,
  provider,
  model,
  workspacePath,
  history,
  userMessage,
  onEvent,
  signal,
}) {
  const skillsPrompt = buildActiveSkillsPrompt();
  const systemPrompt = buildSystemPrompt({
    mode,
    effort,
    workspacePath,
    skillsPrompt,
  });

  const messages = [
    { role: "system", content: systemPrompt },
    ...(Array.isArray(history) ? history : []).map((m) => ({
      role: m.role,
      content: m.content,
    })),
    { role: "user", content: userMessage },
  ];

  // Work Mode on Gizmo Server with no workspace tools needed can stream directly
  // through Gizmo's full web pipeline (search, calculator, memory, media, etc.)
  const useWebChat = mode === "work" && (provider || settings.activeProvider) === "gizmo";

  const maxRounds = mode === "code" ? 12 : 4;
  let finalReply = "";
  const toolCalls = [];

  for (let round = 0; round < maxRounds; round++) {
    if (signal?.aborted) throw new Error("Cancelled");
    let streamed = "";
    const reply = await chatCompletion({
      settings,
      provider,
      model,
      messages,
      effort,
      useWebChat: useWebChat && round === 0,
      signal,
      onToken: (tok) => {
        streamed += tok;
        // Hide raw <tool_call> tag from live stream once it begins
        if (!streamed.includes("<tool_call>")) {
          onEvent?.({ type: "token", token: tok, round });
        }
      },
    });

    const call = extractToolCall(reply);
    if (!call) {
      finalReply = reply;
      break;
    }

    const callId = `tc-${Date.now()}-${round}`;
    const entry = {
      id: callId,
      tool: call.tool,
      params: call.params,
      status: "running",
      result: null,
    };
    toolCalls.push(entry);
    onEvent?.({ type: "tool_start", call: entry });

    let toolResult;
    try {
      toolResult = await executeWorkspaceTool(call.tool, call.params, workspacePath);
    } catch (err) {
      toolResult = { ok: false, error: err.message };
    }
    entry.status = toolResult.ok ? "done" : "error";
    entry.result = toolResult;
    onEvent?.({ type: "tool_result", call: entry });

    messages.push({ role: "assistant", content: reply });
    messages.push({
      role: "user",
      content: `Tool result for ${call.tool}:\n\`\`\`json\n${JSON.stringify(toolResult).slice(
        0,
        14000,
      )}\n\`\`\`\nContinue solving the user's request.`,
    });
  }

  onEvent?.({ type: "done", reply: finalReply, toolCalls });
  return { reply: finalReply, toolCalls };
}

module.exports = {
  buildSystemPrompt,
  extractToolCall,
  runAgentTurn,
};
