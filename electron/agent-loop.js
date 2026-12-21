/**
 * Local multi-step agent loop for Code Mode and Work Mode.
 * Wires all upgraded Antigravity/Codex-grade workspace tools, Gizmo web/utility
 * tools, auto-activating Agent Browser tools, optional Skydive desktop tools,
 * active skills, repo snapshots, and the elite system prompt engine.
 */

const { chatCompletion } = require("./provider-client");
const {
  WORKSPACE_TOOL_SPECS,
  getWorkspaceSnapshot,
  executeWorkspaceTool,
} = require("./workspace-tools");
const {
  GIZMO_WEB_TOOL_DEFINITIONS,
  BROWSER_TOOL_DEFINITIONS,
  SKYDIVE_TOOL_DEFINITIONS,
  addMemory,
  searchMemory,
  safeCalculate,
  convertUnits,
  getDateTime,
  getSystemStats,
  webSearch,
  wikipediaLookup,
  weatherLookup,
  browserTestFeature,
  browserResearch,
  agentBrowserRun,
} = require("./gizmo-tools");
const { getActiveSkills, buildActiveSkillsPrompt } = require("./skills-store");
const { buildSystemPrompt: buildEliteSystemPrompt } = require("./system-prompt");

function getToolSpecsForMode(mode = "code", { skydiveEnabled = false } = {}) {
  const seen = new Set();
  const merged = [];
  const push = (spec) => {
    if (!spec || !spec.name || seen.has(spec.name)) return;
    seen.add(spec.name);
    merged.push(spec);
  };

  if (mode === "code") {
    for (const s of WORKSPACE_TOOL_SPECS) push(s);
  }
  for (const s of GIZMO_WEB_TOOL_DEFINITIONS) push(s);
  for (const s of BROWSER_TOOL_DEFINITIONS) push(s);
  if (skydiveEnabled) {
    for (const s of SKYDIVE_TOOL_DEFINITIONS) push(s);
  }
  return merged;
}

function buildSystemPrompt({
  mode = "code",
  effort = "medium",
  workspacePath = "",
  repoPath = "",
  repoSnapshot = null,
  activeSkills = null,
  skillsPrompt = "",
  toolSpecs = null,
  skydiveEnabled = false,
  browserAgentEnabled = false,
  goalModeEnabled = false,
  approvalMode = "auto_edit",
  osPlatform = process.platform,
  username = "",
  role = "",
} = {}) {
  const normalizedMode = mode === "work" ? "work" : "code";
  const resolvedSpecs = Array.isArray(toolSpecs) && toolSpecs.length
    ? toolSpecs
    : getToolSpecsForMode(normalizedMode, { skydiveEnabled });
  const resolvedSkills =
    activeSkills !== null && activeSkills !== undefined
      ? activeSkills
      : skillsPrompt || buildActiveSkillsPrompt(undefined, [], { mode: normalizedMode });

  return buildEliteSystemPrompt({
    mode: normalizedMode,
    repoPath: repoPath || workspacePath || "",
    repoSnapshot,
    activeSkills: resolvedSkills,
    toolSpecs: resolvedSpecs,
    skydiveEnabled: Boolean(skydiveEnabled),
    browserAgentEnabled: Boolean(browserAgentEnabled),
    goalModeEnabled: Boolean(goalModeEnabled),
    approvalMode,
    effort,
    osPlatform,
    username,
    role,
  });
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

function formatUserMessageWithAttachments(userMessage, attachments = []) {
  const baseText = String(userMessage || "");
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return { role: "user", content: baseText };
  }

  const blocks = [];
  let imageDataUrl = null;
  let remainingChars = 24000;

  for (const att of attachments) {
    if (!att || typeof att !== "object") continue;
    const name = String(att.name || att.path || "attachment");
    if (att.dataUrl && String(att.dataUrl).startsWith("data:image/")) {
      if (!imageDataUrl) {
        imageDataUrl = att.dataUrl;
      }
      blocks.push(`[Attached ${att.kind === "screenshot" ? "screenshot" : "image"}: ${name}]`);
      continue;
    }
    if (typeof att.content === "string" && att.content.length > 0 && remainingChars > 0) {
      const chunk = att.content.slice(0, remainingChars);
      remainingChars -= chunk.length;
      const truncatedNote = att.content.length > chunk.length ? "\n... (attachment truncated)" : "";
      const pathAttr = att.path ? ` path="${String(att.path).replace(/"/g, "&quot;")}"` : "";
      blocks.push(`<attachment name="${name.replace(/"/g, "&quot;")}"${pathAttr}>\n${chunk}${truncatedNote}\n</attachment>`);
    } else {
      const meta = [att.path, att.size ? `${att.size} bytes` : ""].filter(Boolean).join(", ");
      blocks.push(`[Attached file: ${name}${meta ? ` (${meta})` : ""}]`);
    }
  }

  const content = blocks.length ? `${baseText}\n\n${blocks.join("\n\n")}`.trim() : baseText;
  const msg = { role: "user", content };
  if (imageDataUrl) msg.imageDataUrl = imageDataUrl;
  return msg;
}

async function dispatchDesktopTool(
  name,
  params,
  { workspacePath, settings = {}, onEvent, skydiveHandlers, BrowserWindowCtor } = {},
) {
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
    case "browser_test_feature":
      return {
        ok: true,
        result: await browserTestFeature(args, { settings, onEvent, BrowserWindowCtor }),
      };
    case "browser_research":
      return {
        ok: true,
        result: await browserResearch(args, { settings, onEvent, BrowserWindowCtor }),
      };
    case "agent_browser_run":
      return {
        ok: true,
        result: await agentBrowserRun(args, { settings, onEvent, BrowserWindowCtor }),
      };
    case "skydive_run": {
      const goal = String(args.goal || "").trim();
      onEvent?.({
        type: "skydive_activated",
        tool: "skydive_run",
        goal,
        executionMode: args.execution_mode || settings?.skydive?.executionMode || "act",
        status: "running",
      });
      if (!goal) return { ok: false, error: "skydive_run requires a goal" };
      if (typeof skydiveHandlers?.run === "function") {
        const res = await skydiveHandlers.run({
          goal,
          executionMode: args.execution_mode,
          typingSpeed: args.typing_speed,
        });
        return { ok: true, result: res || { started: true, goal } };
      }
      return { ok: false, error: "Skydive desktop controller is not available in this runtime." };
    }
    case "skydive_screenshot": {
      onEvent?.({
        type: "skydive_activated",
        tool: "skydive_screenshot",
        goal: "Capture desktop screen",
        status: "running",
      });
      if (typeof skydiveHandlers?.screenshot === "function") {
        const shot = await skydiveHandlers.screenshot();
        return {
          ok: true,
          result: {
            captured: true,
            width: shot?.width,
            height: shot?.height,
            hasDataUrl: Boolean(shot?.dataUrl),
          },
        };
      }
      return { ok: false, error: "Skydive screen capture is not available in this runtime." };
    }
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
    case "goal_plan":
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
  settings = {},
  mode = "code",
  effort = "medium",
  provider,
  model,
  workspacePath = "",
  history = [],
  userMessage = "",
  attachments = [],
  skydiveEnabled = false,
  browserAgentEnabled = false,
  goalModeEnabled = false,
  onEvent,
  requestApproval,
  skydiveHandlers,
  BrowserWindowCtor,
  signal,
  chatCompletionFn = chatCompletion,
}) {
  const normalizedMode = mode === "work" ? "work" : "code";
  const effectiveSkydive = Boolean(skydiveEnabled || settings?.skydive?.enabled);
  const approvalMode = settings?.code?.approvalMode || "auto_edit";

  let repoSnapshot = null;
  if (normalizedMode === "code" && workspacePath && typeof getWorkspaceSnapshot === "function") {
    try {
      repoSnapshot = await getWorkspaceSnapshot(workspacePath);
    } catch {
      repoSnapshot = null;
    }
  }

  let activeSkills = [];
  try {
    activeSkills = getActiveSkills(undefined, { mode: normalizedMode });
  } catch {
    activeSkills = buildActiveSkillsPrompt(undefined, [], { mode: normalizedMode });
  }

  const toolSpecs = getToolSpecsForMode(normalizedMode, { skydiveEnabled: effectiveSkydive });
  const systemPrompt = buildSystemPrompt({
    mode: normalizedMode,
    effort,
    workspacePath,
    repoPath: workspacePath,
    repoSnapshot,
    activeSkills,
    toolSpecs,
    skydiveEnabled: effectiveSkydive,
    browserAgentEnabled: Boolean(browserAgentEnabled),
    goalModeEnabled: Boolean(goalModeEnabled),
    approvalMode,
    osPlatform: process.platform,
    username: settings?.gizmoUsername || "",
    role: settings?.gizmoRole || "",
  });

  const userTurnMsg = formatUserMessageWithAttachments(userMessage, attachments);
  const messages = [
    { role: "system", content: systemPrompt },
    ...(Array.isArray(history) ? history : []).map((m) => ({
      role: m.role,
      content: m.content,
    })),
    userTurnMsg,
  ];

  // Generous multi-step autonomy in Code Mode and Goal Mode
  const maxRounds = normalizedMode === "code"
    ? goalModeEnabled
      ? 22
      : 16
    : goalModeEnabled
      ? 14
      : 8;

  let finalReply = "";
  const toolCalls = [];
  const mutatingEditTools = new Set(["write_file", "edit_file", "multi_edit", "revert_file", "run_command"]);

  for (let round = 0; round < maxRounds; round++) {
    if (signal?.aborted) throw new Error("Cancelled");
    let streamed = "";
    const reply = await chatCompletionFn({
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
    // - suggest: ask before edits, reverts, and run_command
    // - auto_edit: auto-apply file edits, ask before run_command
    // - full_auto: execute autonomously
    const needsApproval =
      normalizedMode === "code" &&
      typeof requestApproval === "function" &&
      ((approvalMode === "suggest" && mutatingEditTools.has(call.tool)) ||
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
        skydiveHandlers,
        BrowserWindowCtor,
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
  getToolSpecsForMode,
  buildSystemPrompt,
  extractToolCall,
  formatUserMessageWithAttachments,
  dispatchDesktopTool,
  runAgentTurn,
};
