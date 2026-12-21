const { contextBridge } = require("electron");
const subscribe = () => () => {};
const agentListeners = new Set();
let turns = 0;
const settings = {
  mode: "code", activeProvider: "gizmo", activeModel: "auto", effort: "medium", workspacePath: "",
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
      } else {
        emit({ type: "done", reply: "Completed after retry.", toolCalls: [] });
      }
    }, 20);
    return { ok: true };
  },
});
