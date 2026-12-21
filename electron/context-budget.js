// Keep the current task and system instructions intact while condensing older turns.
const DEFAULT_CONTEXT_CHARS = 72000;

function contextBudget(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0
    ? Math.min(240000, Math.max(24000, Math.floor(number))) : DEFAULT_CONTEXT_CHARS;
}

function messageSize(message) {
  return String(message?.content || "").length + 40;
}

function clipText(value, limit) {
  const text = String(value || "");
  if (text.length <= limit) return text;
  const marker = "\n[... earlier content condensed ...]\n";
  if (limit <= marker.length) return text.slice(0, limit);
  const room = limit - marker.length;
  const head = Math.floor(room * 0.65);
  return text.slice(0, head) + marker + text.slice(text.length - (room - head));
}

function compactAgentMessages(
  messages, { turnStart = 1, summaries = new Map(), scopedInstructions = [], maxChars } = {},
) {
  const limit = contextBudget(maxChars);
  if (messages.reduce((total, message) => total + messageSize(message), 0) <= limit) {
    return { messages, compacted: false };
  }
  const system = messages[0];
  const task = messages[turnStart];
  if (!system || !task || turnStart < 1) return { messages, compacted: false };

  const summaryLimit = Math.min(6000, Math.floor(limit * 0.08));
  let room = Math.max(0, limit - messageSize(system) - messageSize(task) - summaryLimit);
  const groups = [];
  for (let i = turnStart + 1; i < messages.length; i += 2) {
    groups.push({ index: i, messages: messages.slice(i, Math.min(i + 2, messages.length)) });
  }
  const keptGroups = [];
  let clipped = false;
  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i];
    const size = group.messages.reduce((total, message) => total + messageSize(message), 0);
    if (size <= room) {
      keptGroups.unshift(group.messages);
      room -= size;
    } else {
      // The newest tool result is needed to continue even if fixed instructions exceed the budget.
      if (!keptGroups.length || (group.messages.length === 2 && !keptGroups.some((kept) => kept.length === 2))) {
        const allocation = Math.max(room, 4000);
        const perMessage = group.messages.length === 1 ? [allocation - 40] :
          [Math.floor(allocation * 0.3) - 40, Math.floor(allocation * 0.7) - 40];
        clipped = group.messages.some((message, index) => String(message.content || "").length > perMessage[index]);
        keptGroups.unshift(group.messages.map((message, index) => {
          // A clipped call or result cannot be replayed as a complete native tool exchange.
          const { nativeResponse, toolResults, ...rest } = message;
          return { ...rest, content: clipText(message.content, perMessage[index]) };
        }));
        room = 0;
      }
      break;
    }
  }
  const history = [];
  for (let i = turnStart - 1; i > 0; i--) {
    if (messageSize(messages[i]) > room) break;
    history.unshift(messages[i]);
    room -= messageSize(messages[i]);
  }
  const omittedGroups = groups.slice(0, groups.length - keptGroups.length);
  const omittedHistory = turnStart - 1 - history.length;
  if (!omittedGroups.length && !omittedHistory && !clipped) return { messages, compacted: false };
  const notes = [];
  if (omittedHistory) {
    notes.push("[Earlier conversation: " + omittedHistory + " messages omitted.]");
    if (!history.some((message) => message.role === "user")) {
      const previousTask = messages.slice(1, turnStart - history.length).reverse()
        .find((message) => message.role === "user");
      if (previousTask) notes.push("[Most recent omitted user request]\n" + clipText(previousTask.content, 3000));
    }
  }
  if (omittedGroups.length) {
    const entries = omittedGroups.map((group) =>
      summaries.get(group.index) || String(group.messages[0]?.content || "").slice(0, 180));
    notes.push("[Earlier actions in this turn]\n" + clipText(entries.join("\n"), summaryLimit - 100));
  }
  if (scopedInstructions.length) {
    let remaining = 12000;
    const blocks = [];
    for (const item of [...scopedInstructions].reverse()) {
      if (remaining < 100) break;
      const full = String(item.content || "");
      const content = full.slice(0, remaining);
      blocks.push("### " + item.path + "\n" + content +
        (content.length < full.length || item.truncated ? "\n[Read the full instruction file if needed.]" : ""));
      remaining -= content.length;
    }
    if (blocks.length) notes.push("[Previously read project instructions, by directory]\n" + blocks.join("\n\n"));
    if (blocks.length < scopedInstructions.length) {
      notes.push("[Other scoped instructions were omitted. Read the relevant instruction file before editing.]");
    }
  }
  const currentTask = notes.length ? { ...task, content: task.content + "\n\n" + notes.join("\n") } : task;
  return {
    messages: [system, ...history, currentTask, ...keptGroups.flat()],
    compacted: true,
  };
}

function summarizeToolRound(calls, results) {
  return calls.map((call, index) => {
    const result = results[index]?.result;
    const target = call.params?.path || call.params?.command || call.params?.query || "";
    const code = result?.result?.exitCode;
    const outcome = result?.ok ? "done" : "failed";
    const detail = result?.error || (code ? result?.result?.stderr : "") || "";
    return (call.tool + " " + String(target).slice(0, 200) + " (" + outcome +
      (code != null ? ", exit " + code : "") + ")" + (detail ? " " + String(detail).slice(0, 160) : "")).trim();
  }).join("\n");
}

module.exports = { DEFAULT_CONTEXT_CHARS, contextBudget, compactAgentMessages, summarizeToolRound };
