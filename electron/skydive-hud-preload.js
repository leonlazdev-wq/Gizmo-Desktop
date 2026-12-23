const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, fn) {
  const handler = (_evt, payload) => fn(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld("skydiveHud", {
  platform: process.platform,
  run: (payload) => ipcRenderer.invoke("skydive:run", payload),
  stop: () => ipcRenderer.invoke("skydive:stop"),
  approve: (approved) => ipcRenderer.invoke("skydive:approve", { approved }),
  clearDrawings: () => ipcRenderer.invoke("skydive:clearDrawings"),
  closeHud: (restoreMain = true) => ipcRenderer.invoke("skydive:closeHud", { restoreMain }),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  getModelStatus: () => ipcRenderer.invoke("skydive:modelStatus"),
  voiceReady: () => ipcRenderer.invoke("skydive:voiceReady"),
  voiceTranscribe: (wav) => ipcRenderer.invoke("skydive:voiceTranscribe", wav),
  watchReplies: (enabled) => ipcRenderer.invoke("skydive:replyWatch", enabled),
  setReplyPanelVisible: (visible) => ipcRenderer.invoke("skydive:replyPanel", visible),
  sendReply: (text, send = false) => ipcRenderer.invoke("skydive:replySend", { text, send }),
  onEvent: (fn) => subscribe("skydive:event", fn),
  onHudState: (fn) => subscribe("skydive:hudState", fn),
});
