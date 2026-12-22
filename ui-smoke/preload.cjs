const { contextBridge } = require("electron");
const subscribe = () => () => {};
const agentListeners = new Set();
let turns = 0;
let loads = 0;
const revertRequests = [];
const webAppRequests = [];
const settings = {
  mode: "code", activeProvider: "gizmo", activeModel: "auto", effort: "medium", workspacePath: "/fixture/project",
  gizmoServerUrl: "http://127.0.0.1:7861",
  code: { approvalMode: "auto_edit", contextBudgetChars: 72000 },
  appearance: { theme: "gizmo", accent: "cyan", motion: "reduced" },
  skydive: { continuousListening: false },
};
const skills = [{
  id: "fixture-components", name: "Component Tests", category: "engineering", mode: "code",
  description: "Test components.", instructions: "Use focused tests.", enabled: true, builtIn: true,
}];

contextBridge.exposeInMainWorld("gizmo", {
  getSettings: async () => settings,
  getSessions: async () => [],
  listSkills: async () => skills,
  checkAuth: async () => ({ authenticated: false, serverOnline: false }),
  discoverModels: async () => ({ groups: [], status: {} }),
  loadGizmoLocalModel: async () => ++loads === 1
    ? { error: "Model temporarily unavailable" } : { loadedModel: "fixture.gguf" },
  getGitInfo: async () => ({ isRepo: true, branch: "main" }),
  getGitDiff: async () => ({ ok: true, diff: "" }),
  listWorkspaceFiles: async () => ({ ok: true, entries: [] }),
  getRevertRequests: async () => revertRequests,
  getWebAppRequests: async () => webAppRequests,
  openGizmoWebApp: async (url) => { webAppRequests.push(url); return { ok: true }; },
  revertWorkspaceFile: async (_workspace, path, revision) => {
    revertRequests.push({ path, revision });
    return revertRequests.length === 1 ? { ok: false, error: "File changed since the last edit" } : { ok: true };
  },
  onChatEvent: subscribe,
  onAgentEvent: (listener) => { agentListeners.add(listener); return () => agentListeners.delete(listener); },
  onSkydiveEvent: subscribe,
  onSkydiveWake: subscribe, onDeepLink: subscribe,
  saveSettings: async (patch) => { Object.assign(settings, patch); return settings; },
  saveSessions: async () => {},
  runAgent: async ({ requestId }) => {
    const turn = ++turns;
    setTimeout(() => {
      const emit = (event) => agentListeners.forEach((listener) => listener({ requestId, ...event }));
      if (turn === 1) {
        emit({ type: "skills_selected", skills: [{ id: "fixture-components", name: "Component Tests", source: "built-in" }] });
        emit({ type: "context_compacted" });
        emit({ type: "done", reply: "The model stopped before finishing.", stopReason: "model_error", toolCalls: [] });
      } else if (turn === 3) {
        emit({ type: "done", reply: "The selected local model is no longer loaded.",
          stopReason: "model_error", modelRecovery: { model: "fixture.gguf", loadedModel: "" }, toolCalls: [] });
      } else if (turn === 4) {
        emit({ type: "done", reply: "Recovered model successfully.", toolCalls: [] });
      } else if (turn === 5) {
        const call = { id: "command-fixture", tool: "run_command", status: "running",
          params: { command: "node check.cjs" } };
        emit({ type: "tool_start", call });
        emit({ type: "tool_output", id: call.id, stream: "stdout", text: "Running check..." });
        setTimeout(() => {
          const done = { ...call, status: "done", result: { ok: true, result: {
            exitCode: 0, stdout: "Running check...\nPassed", stderr: "",
          } } };
          emit({ type: "tool_result", call: done });
          emit({ type: "done", reply: "Command completed.", toolCalls: [done] });
        }, 600);
      } else {
        const call = {
          id: "patch-fixture", tool: "apply_patch", status: "done", params: {},
          result: { ok: true, result: {
            diff: "--- a/src/item.js\n+++ b/src/item.js\n@@ -1 +1 @@\n- old\n+ new",
            files: [{ path: "src/item.js", canRevert: true, revision: "fixture-revision" }],
          } },
        };
        emit({ type: "tool_start", call: { ...call, status: "running" } });
        emit({ type: "tool_result", call });
        emit({ type: "done", reply: "Completed after retry.", toolCalls: [call] });
      }
    }, 20);
    return { ok: true };
  },
});
