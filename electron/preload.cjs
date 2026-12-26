const { contextBridge, ipcRenderer, webUtils } = require('electron');

const names = ['pickMedia', 'registerPaths', 'locate', 'saveProject', 'openProject', 'newProject', 'autosave', 'restore',
  'setDirty', 'confirm', 'readSubtitles', 'exportOpen', 'exportWrite', 'exportClose', 'revealExport', 'saveFrame', 'storeFrame'];

const api = Object.fromEntries(names.map(name => [name, (...args) => ipcRenderer.invoke(name, ...args)]));
api.pathForFile = file => webUtils.getPathForFile(file);
contextBridge.exposeInMainWorld('desktop', api);
