const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  on: (channel, handler) => {
    const allowed = ['start-record', 'stop-record', 'overlay-state'];
    if (allowed.includes(channel)) {
      ipcRenderer.on(channel, (_e, ...args) => handler(...args));
    }
  },
  send: (channel, ...args) => {
    const allowed = ['audio-captured', 'record-started', 'record-error'];
    if (allowed.includes(channel)) {
      ipcRenderer.send(channel, ...args);
    }
  },
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
});
