const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("mizanDesktop", {
  getConfig: () => ipcRenderer.invoke("get-config"),
  chooseMode: (mode, cloudUrl, remember) => ipcRenderer.invoke("choose-mode", { mode, cloudUrl, remember }),
  retry: () => ipcRenderer.invoke("retry"),
  onStatus: (cb) => ipcRenderer.on("status", (_e, t) => cb(t)),
  // 3.63.0: silent printing to a named printer (kitchen stations, receipts) — the browser alone can only open the print dialog
  printers: () => ipcRenderer.invoke("printers"),
  printHtml: (html, opts) => ipcRenderer.invoke("print-html", { html, opts }),
  isDesktop: true,
});
