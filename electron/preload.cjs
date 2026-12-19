const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('swarasenseDesktop', {
  version: '3.0.0', // keep in step with package.json
  titleBar: true,
  saveFile: (name, data) => ipcRenderer.invoke('save-file', name, data),
  setTheme: (dark) => ipcRenderer.send('set-theme', !!dark),
});
