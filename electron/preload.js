const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, handler) {
  const listener = (_evt, data) => handler(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("gizmo", {
  platform: process.platform,

  // Settings & Sessions
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (patch) => ipcRenderer.invoke("settings:save", patch),
  getSessions: () => ipcRenderer.invoke("sessions:get"),
  saveSessions: (sessions) => ipcRenderer.invoke("sessions:save", sessions),

  // Models & Auth
  discoverModels: (override) => ipcRenderer.invoke("models:discover", override),
  loadGizmoLocalModel: (model) => ipcRenderer.invoke("gizmo:loadLocalModel", model),
  loginGizmo: (payload) => ipcRenderer.invoke("gizmo:login", payload),
  logoutGizmo: () => ipcRenderer.invoke("gizmo:logout"),
  checkAuth: () => ipcRenderer.invoke("gizmo:checkAuth"),
  syncKeysToGizmoWeb: () => ipcRenderer.invoke("gizmo:syncKeys"),

  // Chat / Code / Work Agent
  sendChat: (payload) => ipcRenderer.invoke("chat:send", payload),
  agentRun: (payload) => ipcRenderer.invoke("agent:run", payload),
  runAgent: (payload) => ipcRenderer.invoke("agent:run", payload),
  approveChatTool: (approved, alwaysAllow = false) =>
    ipcRenderer.invoke("chat:approveTool", { approved, alwaysAllow }),
  abortChat: () => ipcRenderer.invoke("chat:abort"),
  onChatEvent: (fn) => subscribe("chat:event", fn),
  onAgentEvent: (fn) => subscribe("agent:event", fn),

  // Composer + Attachments & Screen Context
  pickAttachmentFiles: () => ipcRenderer.invoke("dialog:pickAttachments"),
  captureScreenContext: () => ipcRenderer.invoke("context:captureScreen"),

  // Code Mode Workspace
  pickWorkspace: () => ipcRenderer.invoke("workspace:pick"),
  listWorkspaceFiles: (workspacePath, dir) =>
    ipcRenderer.invoke("workspace:files", { workspacePath, dir }),
  readWorkspaceFile: (workspacePath, relPath) =>
    ipcRenderer.invoke("workspace:read", { workspacePath, relPath }),
  writeWorkspaceFile: (workspacePath, relPath, content) =>
    ipcRenderer.invoke("workspace:write", { workspacePath, relPath, content }),
  revertWorkspaceFile: (workspacePath, relPath, revision) =>
    ipcRenderer.invoke("workspace:revert", { workspacePath, relPath, revision }),
  getGitInfo: (workspacePath) => ipcRenderer.invoke("workspace:git", { workspacePath }),
  getGitDiff: (workspacePath, relPath) =>
    ipcRenderer.invoke("workspace:diff", { workspacePath, relPath }),
  runCommand: (workspacePath, command) =>
    ipcRenderer.invoke("workspace:run", { workspacePath, command }),

  // Gizmo Tools & Memory
  getToolsCatalog: () => ipcRenderer.invoke("tools:catalog"),
  runGizmoTool: (name, params) => ipcRenderer.invoke("tools:run", { name, params }),
  reviewMedia: (options) => ipcRenderer.invoke("media:review", options),
  runMedia: (request) => ipcRenderer.invoke("media:run", request),
  cancelMedia: (requestId) => ipcRenderer.invoke("media:cancel", requestId),
  onMediaProgress: (fn) => subscribe("media:progress", fn),
  previewMedia: (output) => ipcRenderer.invoke("media:preview", output),
  saveMedia: (output) => ipcRenderer.invoke("media:save", output),
  listMemories: (query) => ipcRenderer.invoke("memory:list", { query }),
  addMemory: (fact) => ipcRenderer.invoke("memory:add", { fact }),
  deleteMemory: (id) => ipcRenderer.invoke("memory:delete", { id }),

  // Skills Studio
  listSkills: () => ipcRenderer.invoke("skills:list"),
  saveSkill: (skill) => ipcRenderer.invoke("skills:save", skill),
  toggleSkill: (id, enabled) => ipcRenderer.invoke("skills:toggle", { id, enabled }),
  deleteSkill: (slug) => ipcRenderer.invoke("skills:delete", { slug }),
  fetchRemoteSkills: () => ipcRenderer.invoke("skills:fetchRemote"),

  // Agent Mode v3 (Browser)
  agentStatus: () => ipcRenderer.invoke("gizmoAgent:status"),
  agentStart: (opts) => ipcRenderer.invoke("gizmoAgent:start", opts),
  agentRunTask: (task, speedMode) => ipcRenderer.invoke("gizmoAgent:task", { task, speedMode }),
  agentStop: () => ipcRenderer.invoke("gizmoAgent:stop"),

  // Skydive ("Hey Gizmo")
  skydiveCapabilities: () => ipcRenderer.invoke("skydive:capabilities"),
  skydiveStartupStatus: () => ipcRenderer.invoke("skydive:startupStatus"),
  skydiveVoiceInstalled: () => ipcRenderer.invoke("skydive:voiceInstalled"),
  skydiveVoiceReady: () => ipcRenderer.invoke("skydive:voiceReady"),
  skydiveVoiceTranscribe: (wav) => ipcRenderer.invoke("skydive:voiceTranscribe", wav),
  skydiveReplyWatch: (enabled) => ipcRenderer.invoke("skydive:replyWatch", enabled),
  skydiveReplySend: (text, send = false) => ipcRenderer.invoke("skydive:replySend", { text, send }),
  skydiveScreenshot: () => ipcRenderer.invoke("skydive:screenshot"),
  skydiveStart: (payload) => ipcRenderer.invoke("skydive:start", payload),
  skydiveStop: () => ipcRenderer.invoke("skydive:stop"),
  skydiveApprove: (approved) => ipcRenderer.invoke("skydive:approve", { approved }),
  openSkydiveHud: (opts) => ipcRenderer.invoke("skydive:openHud", opts),
  closeSkydiveHud: (opts) => ipcRenderer.invoke("skydive:closeHud", opts),
  clearSkydiveDrawings: () => ipcRenderer.invoke("skydive:clearDrawings"),
  drawOnScreen: (items) => ipcRenderer.invoke("skydive:draw", { items }),
  onSkydiveEvent: (fn) => subscribe("skydive:event", fn),
  onSkydiveWake: (fn) => subscribe("skydive:wake", fn),
  onDeepLink: (fn) => subscribe("gizmo:deeplink", fn),

  openExternal: (url) => ipcRenderer.invoke("shell:openExternal", url),
  openGizmoWebApp: (url) => ipcRenderer.invoke("gizmoWeb:open", url),
});
