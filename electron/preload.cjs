const { contextBridge, ipcRenderer, webUtils } = require('electron');

const names = ['pickMedia', 'registerPaths', 'locate', 'saveProject', 'openProject', 'newProject', 'autosave', 'restore',
  'setDirty', 'confirm', 'readSubtitles', 'exportOpen', 'exportWrite', 'exportClose', 'revealExport', 'saveFrame', 'storeFrame',
  'speechOpen', 'speechHear', 'speechFinish', 'speechCancel', 'speechModels',
  'recordOpen', 'recordWrite', 'recordClose'];

const api = Object.fromEntries(names.map(name => [name, (...args) => ipcRenderer.invoke(name, ...args)]));
api.pathForFile = file => webUtils.getPathForFile(file);
api.onSpeechProgress = fn => { ipcRenderer.removeAllListeners('speech-progress'); ipcRenderer.on('speech-progress', (event, progress) => fn(progress)); };
contextBridge.exposeInMainWorld('desktop', api);
