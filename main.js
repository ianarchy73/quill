const { app, BrowserWindow, ipcMain, dialog, Menu, shell, nativeTheme, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { Library } = require('./lib/library');
const { importFile, defaultPage } = require('./lib/importers');
const { toDocx, toRtf, toText } = require('./lib/exporters');

app.setName('Quill');
const LIB_ROOT = process.env.QUILL_LIBRARY || path.join(app.getPath('userData'), 'Library');
let lib;
let win = null;
const pendingOpen = []; // files opened via Finder before the window was ready
let rendererReady = false;

if (!process.env.QUILL_TEST && !app.requestSingleInstanceLock()) app.quit();

function send(channel, ...args) { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args); }

function createWindow() {
  const settings = lib.index.settings;
  const dark = settings.theme ? settings.theme === 'dark' : nativeTheme.shouldUseDarkColors;
  nativeTheme.themeSource = dark ? 'dark' : 'light';
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 640,
    title: 'Quill',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: dark ? '#1C1C1E' : '#F5F5F7',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: true,
    },
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'), { query: { theme: dark ? 'dark' : 'light' } });
  win.once('ready-to-show', () => win.show());
  win.on('enter-full-screen', () => send('win:fullscreen', true));
  win.on('leave-full-screen', () => send('win:fullscreen', false));

  // Make links open in the browser, never inside the app
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });

  // Spellcheck + edit context menu
  win.webContents.on('context-menu', (_e, p) => {
    const items = [];
    if (p.misspelledWord) {
      for (const s of p.dictionarySuggestions.slice(0, 6)) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
      if (!p.dictionarySuggestions.length) items.push({ label: 'No suggestions', enabled: false });
      items.push({ label: 'Learn spelling', click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
      items.push({ type: 'separator' });
    }
    if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { type: 'separator' }, { role: 'selectAll' });
    else if (p.selectionText) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });

  // Flush pending saves before the window closes
  let closing = false;
  win.on('close', (e) => {
    if (closing) return;
    e.preventDefault();
    closing = true;
    send('app:flush');
    const t = setTimeout(() => win.destroy(), 1500);
    ipcMain.once('app:flushed', () => { clearTimeout(t); win.destroy(); });
  });
  win.on('closed', () => { win = null; rendererReady = false; });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const m = (cmd) => () => send('menu', cmd);
  const template = [
    ...(isMac ? [{ label: 'Quill', submenu: [{ role: 'about' }, { type: 'separator' }, { label: 'Show library in Finder', click: () => shell.openPath(LIB_ROOT) }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [
      { label: 'New document', accelerator: 'CmdOrCtrl+N', click: m('new-doc') },
      { label: 'New book', accelerator: 'CmdOrCtrl+Shift+N', click: m('new-book') },
      { label: 'Open file…', accelerator: 'CmdOrCtrl+O', click: m('open') },
      { type: 'separator' },
      { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: m('export') },
      { label: 'Page setup…', accelerator: 'CmdOrCtrl+Shift+P', click: m('page-setup') },
      { type: 'separator' },
      { label: 'Go to library', accelerator: 'CmdOrCtrl+Shift+L', click: m('home') },
      ...(isMac ? [{ role: 'close' }] : [{ role: 'quit' }]),
    ] },
    { label: 'Edit', submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: m('undo') },
      { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', click: m('redo') },
      { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'selectAll' },
      { type: 'separator' },
      { label: 'Find and replace…', accelerator: 'CmdOrCtrl+F', click: m('find') },
      { label: 'Find next', accelerator: 'CmdOrCtrl+G', click: m('find-next') },
      { label: 'Find previous', accelerator: 'CmdOrCtrl+Shift+G', click: m('find-prev') },
    ] },
    { label: 'Insert', submenu: [
      { label: 'Page break', accelerator: 'CmdOrCtrl+Enter', click: m('page-break') },
      { label: 'Section break', click: m('section-break') },
      { label: 'Table', click: m('table') },
      { label: 'Image…', click: m('image') },
      { label: 'Divider', click: m('divider') },
    ] },
    { label: 'View', submenu: [
      { label: 'Toggle dark mode', accelerator: 'CmdOrCtrl+Shift+D', click: m('theme') },
      { label: 'Focus mode', accelerator: 'CmdOrCtrl+Shift+F', click: m('focus') },
      { label: 'Toggle sidebar', accelerator: 'CmdOrCtrl+\\', click: m('sidebar') },
      { label: 'Toggle outline and stats', accelerator: 'CmdOrCtrl+Alt+\\', click: m('inspector') },
      { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' }, { role: 'togglefullscreen' },
      ...(process.env.QUILL_DEV ? [{ role: 'toggleDevTools' }, { role: 'reload' }] : []),
    ] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- IPC: library ----------
const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => fn(...a));
h('lib:state', () => lib.state());
h('lib:get', (id) => lib.get(id));
h('lib:create', (data, extra) => lib.create(data, extra));
h('lib:save', (id, data, info) => lib.save(id, data, info));
ipcMain.on('lib:saveSync', (e, id, data, info) => { try { lib.save(id, data, info); e.returnValue = true; } catch { e.returnValue = false; } });
h('lib:recovery', (id, data) => lib.writeRecovery(id, data));
h('lib:clearRecovery', (id) => lib.clearRecovery(id));
h('lib:pendingRecoveries', () => lib.pendingRecoveries());
h('lib:update', (id, patch) => lib.update(id, patch));
h('lib:duplicate', (id) => lib.duplicate(id));
h('lib:trash', (id) => lib.trash(id));
h('lib:restore', (id) => lib.restore(id));
h('lib:destroy', (id) => lib.destroy(id));
h('lib:search', (q) => lib.search(q));
h('lib:settings', (patch) => lib.setSettings(patch));
h('folder:create', (name) => lib.createFolder(name));
h('folder:rename', (id, name) => lib.renameFolder(id, name));
h('folder:delete', (id) => lib.deleteFolder(id));
h('folder:restore', (folder, moved) => lib.restoreFolder(folder, moved));
h('lib:defaultPage', () => defaultPage());
h('lib:reveal', () => shell.openPath(LIB_ROOT));

// ---------- IPC: files ----------
h('file:pick', async (kind) => {
  const filters = kind === 'image'
    ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif'] }]
    : [{ name: 'Documents', extensions: ['docx', 'pdf', 'rtf', 'txt', 'md', 'markdown'] }];
  const r = await dialog.showOpenDialog(win, { properties: kind === 'image' ? ['openFile'] : ['openFile', 'multiSelections'], filters });
  return r.canceled ? [] : r.filePaths;
});
h('file:readImage', (p) => {
  const ext = path.extname(p).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return `data:image/${ext};base64,${fs.readFileSync(p).toString('base64')}`;
});
h('file:import', async (p) => {
  const r = await importFile(p);
  if (r.kind === 'pdf') {
    const meta = lib.create({ type: 'pdf', title: r.title, annotations: [] }, { source: 'imported', importedFrom: path.basename(p), pdfBuffer: r.buffer });
    return { kind: 'pdf', meta };
  }
  return { ...r, importedFrom: path.basename(p) };
});
h('pdf:data', (id) => new Uint8Array(fs.readFileSync(lib.pdfFile(id))));
h('shell:reveal', (p) => shell.showItemInFolder(p));
h('win:fullscreen', (on) => { if (win) win.setFullScreen(!!on); });
h('app:theme', (mode) => { nativeTheme.themeSource = mode; lib.setSettings({ theme: mode }); if (win) win.setBackgroundColor(mode === 'dark' ? '#1C1C1E' : '#F5F5F7'); });
ipcMain.on('app:ready', () => { rendererReady = true; while (pendingOpen.length) send('open-file', pendingOpen.shift()); });

function safeName(s) { return (s || 'Untitled').replace(/[\\/:*?"<>|#&'%]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled'; }

h('export:save', async (opts) => {
  const ext = { docx: 'docx', pdf: 'pdf', txt: 'txt', rtf: 'rtf' }[opts.format];
  let target = opts.path;
  if (!target) {
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), `${safeName(opts.filename)}.${ext}`),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  let buf;
  if (opts.format === 'docx') buf = await toDocx(opts.json, opts.page, opts.title);
  else if (opts.format === 'rtf') buf = toRtf(opts.json, opts.page);
  else if (opts.format === 'txt') buf = toText(opts.json);
  else if (opts.format === 'pdf') buf = await renderPdf(opts.html, opts.page, opts.title);
  fs.writeFileSync(target, buf);
  return { path: target, bytes: buf.length };
});

h('export:annotatedPdf', async ({ id, annotations, filename, path: given }) => {
  const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
  let target = given;
  if (!target) {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), `${safeName(filename)}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  const pdf = await PDFDocument.load(fs.readFileSync(lib.pdfFile(id)), { ignoreEncryption: true });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  const hex = (c) => { const n = parseInt(c.replace('#', ''), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
  for (const a of annotations || []) {
    const pg = pages[a.page];
    if (!pg) continue;
    const { width, height } = pg.getSize();
    // annotation coordinates are stored as fractions of the page (top-left origin)
    const x = a.x * width, yTop = a.y * height;
    if (a.kind === 'highlight') {
      pg.drawRectangle({ x, y: height - yTop - a.h * height, width: a.w * width, height: a.h * height, color: hex(a.color || '#FFE066'), opacity: 0.35 });
    } else if (a.kind === 'note') {
      const size = a.size || 11;
      const safe = (t) => t.split('').map(ch => font.encodeText ? ch : ch).join('').replace(/[^\x20-\x7E -ÿ\n]/g, '?');
      const lines = safe(a.text || '').split('\n');
      const w = Math.max(...lines.map(l => font.widthOfTextAtSize(l, size))) + 12;
      const hgt = lines.length * size * 1.25 + 8;
      pg.drawRectangle({ x, y: height - yTop - hgt, width: w, height: hgt, color: rgb(1, 0.98, 0.85), borderColor: rgb(0.85, 0.75, 0.3), borderWidth: 0.75 });
      lines.forEach((l, k) => pg.drawText(l, { x: x + 6, y: height - yTop - 4 - size - k * size * 1.25 + 2, size, font, color: rgb(0.15, 0.15, 0.15) }));
    }
  }
  const buf = Buffer.from(await pdf.save());
  fs.writeFileSync(target, buf);
  return { path: target, bytes: buf.length };
});

async function renderPdf(html, page, title) {
  const pw = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { contextIsolation: true, sandbox: true, javascript: true } });
  try {
    await pw.loadFile(path.join(__dirname, 'app', 'print.html'));
    await pw.webContents.executeJavaScript(`window.renderDoc(${JSON.stringify({ html, page, title })})`);
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const font = `font-family:${esc(page.font || 'Georgia')}, Georgia, serif`;
    const pad = `padding:0 ${page.margins.right}in 0 ${page.margins.left}in`;
    const num = page.numberFormat === 'page-n-of-N' ? 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>'
      : page.numberFormat === 'page-n' ? 'Page <span class="pageNumber"></span>' : '<span class="pageNumber"></span>';
    const band = (kind) => {
      const text = page[kind];
      const showNum = (page.pageNumbers || '').startsWith(kind);
      const right = showNum && page.pageNumbers.endsWith('right');
      if (!text && !showNum) return '<span></span>';
      const inner = right
        ? `<span style="flex:1;text-align:left">${esc(text)}</span><span style="text-align:right">${num}</span>`
        :`<span style="flex:1;text-align:center">${esc(text)}${text && showNum ? ' &nbsp;·&nbsp; ' : ''}${showNum ? num : ''}</span>`;
      return `<div style="-webkit-print-color-adjust:exact;width:100%;display:flex;font-size:9pt;color:#666;${font};${pad}">${inner}</div>`;
    };
    const hasHF = page.header || page.footer || (page.pageNumbers && page.pageNumbers !== 'none');
    return await pw.webContents.printToPDF({
      pageSize: { width: page.width, height: page.height },
      margins: { marginType: 'custom', top: page.margins.top, bottom: page.margins.bottom, left: page.margins.left, right: page.margins.right },
      printBackground: true,
      displayHeaderFooter: !!hasHF,
      headerTemplate: band('header'),
      footerTemplate: band('footer'),
      generateDocumentOutline: true,
      generateTaggedPDF: true,
    });
  } finally { pw.destroy(); }
}

// ---------- app lifecycle ----------
app.on('open-file', (e, p) => {
  e.preventDefault();
  if (rendererReady) send('open-file', p); else pendingOpen.push(p);
});
app.on('second-instance', (_e, argv) => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  for (const a of argv.slice(1)) if (/\.(docx|pdf|rtf|txt|md)$/i.test(a)) send('open-file', a);
});

app.whenReady().then(() => {
  lib = new Library(LIB_ROOT);
  session.defaultSession.setSpellCheckerEnabled(true);
  if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages(['en-US']);
  buildMenu();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || process.env.QUILL_TEST) app.quit(); });

// test hook: lets the automated test suite drive export without native dialogs
if (process.env.QUILL_TEST) global.__quill = { get lib() { return lib; }, renderPdf, toDocx, toRtf, toText, importFile };
