const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('notesApi', {
  loadDefault: () => ipcRenderer.invoke('load-default'),
  openNotebook: () => ipcRenderer.invoke('open-notebook'),
  saveNotebook: (payload) => ipcRenderer.invoke('save-notebook', payload),
  saveAsNotebook: (payload) => ipcRenderer.invoke('save-as-notebook', payload),
  openExternal: (url) => ipcRenderer.invoke('open-external', url)
});
