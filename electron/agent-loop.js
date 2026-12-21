/**
 * Local multi-step agent loop for Code Mode and Work Mode.
 * Supports Antigravity/Codex-grade Code tools (files, diffs, revert, shell,
 * goal planning) AND the full Gizmo Web utility tool suite (web_search,
 * fetch_url, wikipedia, weather, calculator, unit_convert, memory, artifacts).
 */

const { chatCompletion, EFFORT_PROFILES } = require("./provider-client");
const { CODE_TOOL_DEFINITIONS, executeWorkspaceTool } = require("./workspace-tools");
const {
  GIZMO_WEB_TOOL_DEFINITIONS,
  addMemory,
  searchMemory,
  safeCalculate,
  convertUnits,
  getDateTime,
  getSystemStats,
  webSearch,
  wikipediaLookup,
  weatherLookup,
} = require("./gizmo-tools");
const { buildActiveSkillsPrompt } = require("./skills-store");

function buildSystemPrompt({ mode, effort, workspacePath, skillsPrompt }) {
  const effortProfile = EFFORT_PROFILES[effort] || EFFORT_PROFILES.medium;

  const toolSyntax = [
    "When you need a tool, output a single tool call block:",
    '<tool_call>{"tool":"tool_name","params":{...}}</tool_call>',
    "Wait for the tool result before continuing. When the task is complete, respond cleanly without a tool_call block.",
  ].join("\n");

  if (mode === "code") {
    const allTools = [
      ...CODE_TOOL_DEFINITIONS,
      {
        name: "revert_file",
        description: "Revert the most recent edit_file/write_file change on a workspace file.",
        params: { path: "relative file path" },
      },
      ...GIZMO_WEB_TOOL_DEFINITIONS,
    ];
    const toolLines = allTools
      .map((t) => `- ${t.name}(${Object.keys(t.params).join(", ")}) — ${t.description}`)
      .join("\n");

    return [
      "You are Gizmo Desktop in CODE MODE — an Antigravity / Codex-grade software engineering studio.",
      `Workspace root: ${workspacePath || "(no folder opened yet — ask the user to open a project folder if file access is needed)"}`,
      `Effort level: ${effortProfile.label.toUpperCase()} — ${effortProfile.guidance}`,
      "",
      "For multi-step coding goals, call `set_goal_plan` early to show a crisp live checklist of steps, and update it as you finish each step.",
      "Always inspect files before editing, keep edits clean and verified with tests, and summarize exact file paths.",
      "",
      "## Tools",
      toolSyntax,
      "",
      toolLines,
      skillsPrompt || "",
    ].join("\n");
  }

  // Work Mode — full Gizmo Web tool suite + artifacts + memory
  const workToolLines = GIZMO_WEB_TOOL_DEFINITIONS.map(
    (t) => `- ${t.name}(${Object.keys(t.params).join(", ")}) — ${t.description}`,
  ).join("\n");

  return [
    "You are Gizmo Desktop in WORK MODE — a calm, high-agency research, writing, study, and productivity studio with all of Gizmo's tools.",
    `Effort level: ${effortProfile.label.toUpperCase()} — ${effortProfile.guidance}`,
    "Use `create_artifact` for substantial documents, plans, reports, or Mermaid diagrams so they appear in the live Work Canvas.",
    "Use `set_goal_plan` when tackling multi-step goals.",
    "",
    "## Tools",
    toolSyntax,
    "",
    workToolLines,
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

async function dispatchDesktopTool(name, params, { workspacePath, settings, onEvent }) {
  const args = params && typeof params === "object" ? params : {};
  switch (name) {
    case "web_search":
      return { ok: true, result: await webSearch(args.query, args.count) };
    case "wikipedia":
      return { ok: true, result: await wikipediaLookup(args.query) };
    case "weather":
      return { ok: true, result: await weatherLookup(args.location) };
    case "calculator":
      return { ok: true, result: safeCalculate(args.expression) };
    case "unit_convert":
      return { ok: true, result: convertUnits(args.value, args.from, args.to) };
    case "current_datetime":
      return { ok: true, result: getDateTime(args.timezone) };
    case "system_stats":
      return { ok: true, result: getSystemStats() };
    case "memory_save":
      return { ok: true, result: await addMemory(args.fact || args.text, settings) };
    case "memory_search":
      return { ok: true, result: await searchMemory(args.query || "", settings) };
    case "create_artifact": {
      const artifact = {
        id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: String(args.title || "Untitled Artifact"),
        kind: String(args.kind || "markdown"),
        content: String(args.content || ""),
        createdAt: new Date().toISOString(),
      };
      onEvent?.({ type: "artifact", artifact });
      return { ok: true, result: { created: true, id: artifact.id, title: artifact.title } };
    }
    case "set_goal_plan": {
      const steps = Array.isArray(args.steps)
        ? args.steps.map((s, idx) =>
            typeof s === "string"
              ? { id: `st-${idx}`, text: s, status: "pending" }
              : {
                  id: s.id || `st-${idx}`,
                  text: String(s.text || s.label || ""),
                  status: ["pending", "in_progress", "done"].includes(s.status)
                    ? s.status
                    : "pending",
                },
          )
        : [];
      const plan = {
        title: String(args.title || "Active Goal"),
        steps,
        updatedAt: Date.now(),
      };
      onEvent?.({ type: "goal_plan", plan });
      return { ok: true, result: { updated: true, stepCount: steps.length } };
    }
    default:
      return executeWorkspaceTool(name, args, workspacePath);
  }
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
  requestApproval,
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

  // Give Code Mode generous multi-step goal autonomy (like Antigravity/Codex)
  const maxRounds = mode === "code" ? 16 : 8;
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
      useWebChat: false,
      signal,
      onToken: (tok) => {
        streamed += tok;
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

    // Codex-style Approval Mode gate in Code Mode:
    // - suggest: ask before write_file, edit_file, run_command
    // - auto_edit: auto-apply file edits, ask before run_command
    // - full_auto: execute autonomously
    const approvalMode = settings?.code?.approvalMode || "auto_edit";
    const needsApproval =
      mode === "code" &&
      typeof requestApproval === "function" &&
      ((approvalMode === "suggest" && ["write_file", "edit_file", "run_command"].includes(call.tool)) ||
        (approvalMode === "auto_edit" && call.tool === "run_command"));

    if (needsApproval) {
      entry.status = "awaiting_approval";
      onEvent?.({ type: "tool_approval_required", call: entry });
      const approved = await requestApproval(entry);
      if (!approved) {
        entry.status = "error";
        entry.result = { ok: false, error: "Denied by user" };
        onEvent?.({ type: "tool_result", call: entry });
        messages.push({ role: "assistant", content: reply });
        messages.push({
          role: "user",
          content: `The user declined to approve ${call.tool}. Respect their decision and suggest an alternative or stop.`,
        });
        continue;
      }
      entry.status = "running";
    }

    onEvent?.({ type: "tool_start", call: entry });

    let toolResult;
    try {
      toolResult = await dispatchDesktopTool(call.tool, call.params, {
        workspacePath,
        settings,
        onEvent,
      });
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
  dispatchDesktopTool,
  runAgentTurn,
};
