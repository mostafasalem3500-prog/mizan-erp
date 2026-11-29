const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("mizanDesktop", {
  getConfig: () => ipcRenderer.invoke("get-config"),
  chooseMode: (mode, cloudUrl, remember) => ipcRenderer.invoke("choose-mode", { mode, cloudUrl, remember }),
  retry: () => ipcRenderer.invoke("retry"),
  onStatus: (cb) => ipcRenderer.on("status", (_e, t) => cb(t)),
  // 3.63.0: silent printing to a named printer (kitchen stations, receipts) — the browser alone can only open the print dialog
  printers: () => ipcRenderer.invoke("printers"),
  printHtml: (html, opts) => ipcRenderer.invoke("print-html", { html, opts }),
  // 3.64.0: a request to the card provider's program on this PC or the local network (the page itself may only call its own server)
  terminalRequest: (req) => ipcRenderer.invoke("terminal-request", req),
  isDesktop: true,
});
