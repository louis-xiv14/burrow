// Gives the /pet page the same bridge as the macOS window: window.webkit.messageHandlers.burrow.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("burrowNative", { postMessage: (msg) => ipcRenderer.send("burrow", msg) });
