'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  pickVideo: call('pickVideo'),
  probe: call('probe'),
  convert: call('convert'),
  join: call('join'),
  archiveRecovery: call('archiveRecovery'),
  openProject: call('openProject'),
  saveProject: call('saveProject'),
  saveRecovery: call('saveRecovery'),
  loadRecovery: call('loadRecovery'),
  clearRecovery: call('clearRecovery'),
  saveText: call('saveText'),
  openText: call('openText'),
  pickExport: call('pickExport'),
  exportClips: call('exportClips'),
  cancelJob: call('cancelJob'),
  fullscreenReady: call('fullscreenReady'),
  reveal: call('reveal'),
  askSave: call('askSave'),
  startupFile: call('startupFile'),
  setState: (s) => ipcRenderer.send('state', s),
  closeNow: () => ipcRenderer.send('closeNow'),
  stay: () => ipcRenderer.send('stay'),
  pathForFile: (f) => webUtils.getPathForFile(f),
  onMenu: (fn) => ipcRenderer.on('menu', (_e, cmd) => fn(cmd)),
  onProgress: (fn) => ipcRenderer.on('progress', (_e, p) => fn(p)),
});
