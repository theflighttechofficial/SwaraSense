const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('swarasenseDesktop', {
  version: '2.0.0-preview.1', // keep in step with package.json
  titleBar: true,
  saveFile: (name, data) => ipcRenderer.invoke('save-file', name, data),
  setTheme: (dark) => ipcRenderer.send('set-theme', !!dark),
});
