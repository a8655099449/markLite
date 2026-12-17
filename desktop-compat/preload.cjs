const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('__MARKLITE_ENGINE__', {
  engine: 'compat-electron',
});
