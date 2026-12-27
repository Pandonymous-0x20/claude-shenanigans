'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('app', {
  call: (action, ...args) => ipcRenderer.invoke('ui', action, ...args),
  onState: (fn) => ipcRenderer.on('state', (_e, state) => fn(state)),
});
