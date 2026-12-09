const { contextBridge, ipcRenderer, webUtils } = require('electron');

const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('quill', {
  platform: process.platform,
  lib: {
    state: inv('lib:state'), get: inv('lib:get'), create: inv('lib:create'), save: inv('lib:save'),
    saveSync: (id, data, info) => ipcRenderer.sendSync('lib:saveSync', id, data, info),
    recovery: inv('lib:recovery'), clearRecovery: inv('lib:clearRecovery'), pendingRecoveries: inv('lib:pendingRecoveries'),
    update: inv('lib:update'), duplicate: inv('lib:duplicate'), trash: inv('lib:trash'), restore: inv('lib:restore'),
    destroy: inv('lib:destroy'), search: inv('lib:search'), settings: inv('lib:settings'), defaultPage: inv('lib:defaultPage'),
    reveal: inv('lib:reveal'),
  },
  folders: { create: inv('folder:create'), rename: inv('folder:rename'), remove: inv('folder:delete'), restore: inv('folder:restore') },
  files: {
    pick: inv('file:pick'), readImage: inv('file:readImage'), import: inv('file:import'), pdfData: inv('pdf:data'),
    reveal: inv('shell:reveal'), pathFor: (file) => webUtils.getPathForFile(file),
  },
  exporter: { save: inv('export:save'), annotatedPdf: inv('export:annotatedPdf') },
  app: {
    theme: inv('app:theme'), fullscreen: inv('win:fullscreen'),
    ready: () => ipcRenderer.send('app:ready'), flushed: () => ipcRenderer.send('app:flushed'),
    on: (ch, fn) => { const ok = ['menu', 'open-file', 'app:flush', 'win:fullscreen']; if (ok.includes(ch)) ipcRenderer.on(ch, (_e, ...a) => fn(...a)); },
  },
});
