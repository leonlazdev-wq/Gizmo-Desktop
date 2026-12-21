const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("skydiveOverlay", {
  onCommand: (handler) => {
    ipcRenderer.on("skydive:overlay", (_evt, payload) => handler(payload));
  },
});
