const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('swarasenseDesktop', {
  version: '1.3.0',
  titleBar: true,
  saveFile: (name, data) => ipcRenderer.invoke('save-file', name, data),
  setTheme: (dark) => ipcRenderer.send('set-theme', !!dark),
});
