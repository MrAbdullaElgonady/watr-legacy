'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('watrDesktop', {
  scan: () => ipcRenderer.invoke('media:scan'),
  browse: (p) => ipcRenderer.invoke('media:browse', p || ''),
  roots: () => ipcRenderer.invoke('media:roots'),
  pickFolder: () => ipcRenderer.invoke('media:pick'),
  setPrefs: (json) => ipcRenderer.invoke('prefs:set', json),
  info: () => ipcRenderer.invoke('app:info'),
  onMenu: (cb) => ipcRenderer.on('app:menu', (_e, what) => cb(what))
});
