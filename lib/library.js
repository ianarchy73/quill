// Quill document library: everything lives in one folder on disk.
//   <root>/index.json            list of items, folders, stats, settings
//   <root>/items/<id>.json       full document / book content
//   <root>/files/<id>.pdf        original PDF for PDF items
//   <root>/recovery/<id>.json    unsaved-change journal (crash recovery)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TRASH_DAYS = 30;

function uid() { return crypto.randomBytes(8).toString('hex'); }
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function writeAtomic(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// Plain text of a TipTap JSON document (used for search + previews)
function nodeText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content || []).map(nodeText);
  if (node.type === 'paragraph' || node.type === 'heading') return inner.join('');
  const block = ['listItem', 'blockquote', 'tableRow', 'tableCell', 'tableHeader', 'bulletList', 'orderedList', 'table', 'doc'];
  return block.includes(node.type) ? inner.join(node.type === 'tableRow' ? '\t' : '\n') : inner.join('');
}
function itemText(data) {
  if (!data) return '';
  if (data.type === 'book') return (data.items || []).map(c => c.title + '\n' + nodeText(c.content)).join('\n');
  if (data.type === 'pdf') return data.extractedText || '';
  return nodeText(data.content);
}

class Library {
  constructor(root) {
    this.root = root;
    for (const d of ['', 'items', 'files', 'recovery', 'backups']) fs.mkdirSync(path.join(root, d), { recursive: true });
    this.indexFile = path.join(root, 'index.json');
    this.index = readJSON(this.indexFile, null) || { version: 1, items: [], folders: [], stats: { daily: {} }, settings: { dailyGoal: 500 } };
    this.index.stats = this.index.stats || { daily: {} };
    this.index.settings = this.index.settings || { dailyGoal: 500 };
    this.textCache = new Map();
    this.purgeTrash();
    this.flushIndex();
  }

  flushIndex() { writeAtomic(this.indexFile, JSON.stringify(this.index, null, 1)); }
  itemFile(id) { return path.join(this.root, 'items', id + '.json'); }
  pdfFile(id) { return path.join(this.root, 'files', id + '.pdf'); }
  recoveryFile(id) { return path.join(this.root, 'recovery', id + '.json'); }
  meta(id) { return this.index.items.find(i => i.id === id); }

  purgeTrash() {
    const cutoff = Date.now() - TRASH_DAYS * 864e5;
    const gone = this.index.items.filter(i => i.deletedAt && i.deletedAt < cutoff);
    for (const g of gone) this.removeFiles(g.id);
    this.index.items = this.index.items.filter(i => !gone.includes(i));
  }
  removeFiles(id) {
    for (const f of [this.itemFile(id), this.pdfFile(id), this.recoveryFile(id)]) { try { fs.unlinkSync(f); } catch {} }
  }

  state() {
    return { items: this.index.items, folders: this.index.folders, stats: this.index.stats, settings: this.index.settings, root: this.root };
  }

  create(data, extra = {}) {
    const id = uid();
    const now = Date.now();
    data.id = id;
    const meta = {
      id, type: data.type, title: data.title || 'Untitled', folderId: extra.folderId || null,
      createdAt: now, updatedAt: now, openedAt: now, words: extra.words || 0,
      source: extra.source || 'created', importedFrom: extra.importedFrom || null,
      color: data.color || null, preview: '', goal: data.goal ? data.goal.total : null,
    };
    if (extra.pdfBuffer) fs.writeFileSync(this.pdfFile(id), extra.pdfBuffer);
    writeAtomic(this.itemFile(id), JSON.stringify(data));
    meta.preview = itemText(data).replace(/\s+/g, ' ').trim().slice(0, 240);
    this.index.items.unshift(meta);
    this.flushIndex();
    return meta;
  }

  get(id) {
    const meta = this.meta(id);
    if (!meta) return null;
    const data = readJSON(this.itemFile(id), null);
    if (!data) return null;
    meta.openedAt = Date.now();
    this.flushIndex();
    let recovery = null;
    const rec = readJSON(this.recoveryFile(id), null);
    if (rec && rec.savedAt > meta.updatedAt) recovery = rec;
    return { meta, data, recovery };
  }

  // Full save of an item. countWords: add the positive delta to today's writing stats.
  save(id, data, info = {}) {
    const meta = this.meta(id);
    if (!meta) throw new Error('Unknown document');
    data.id = id;
    writeAtomic(this.itemFile(id), JSON.stringify(data));
    const prevWords = meta.words || 0;
    const words = typeof info.words === 'number' ? info.words : prevWords;
    if (info.countWords !== false && words !== prevWords) {
      const d = today();
      this.index.stats.daily[d] = (this.index.stats.daily[d] || 0) + (words - prevWords);
    }
    Object.assign(meta, {
      title: data.title || 'Untitled', words, updatedAt: Date.now(),
      color: data.color || meta.color,
      goal: data.goal ? data.goal.total : meta.goal,
      preview: itemText(data).replace(/\s+/g, ' ').trim().slice(0, 240),
    });
    this.textCache.delete(id);
    this.clearRecovery(id);
    this.flushIndex();
    return meta;
  }

  writeRecovery(id, data) {
    writeAtomic(this.recoveryFile(id), JSON.stringify({ savedAt: Date.now(), data }));
  }
  clearRecovery(id) { try { fs.unlinkSync(this.recoveryFile(id)); } catch {} }
  // Items whose journal is newer than their last save (left behind by a crash)
  pendingRecoveries() {
    const out = [];
    for (const f of fs.readdirSync(path.join(this.root, 'recovery'))) {
      const id = f.replace(/\.json$/, '');
      const meta = this.meta(id);
      const rec = readJSON(this.recoveryFile(id), null);
      if (meta && rec && rec.savedAt > meta.updatedAt && !meta.deletedAt) out.push({ id, title: meta.title, savedAt: rec.savedAt });
      else this.clearRecovery(id);
    }
    return out;
  }

  update(id, patch) {
    const meta = this.meta(id);
    if (!meta) return null;
    const allowed = ['title', 'folderId', 'color'];
    for (const k of allowed) if (k in patch) meta[k] = patch[k];
    if ('title' in patch || 'color' in patch) {
      const data = readJSON(this.itemFile(id), null);
      if (data) { if ('title' in patch) data.title = patch.title; if ('color' in patch) data.color = patch.color; writeAtomic(this.itemFile(id), JSON.stringify(data)); }
    }
    this.flushIndex();
    return meta;
  }

  duplicate(id) {
    const src = this.meta(id);
    const data = readJSON(this.itemFile(id), null);
    if (!src || !data) return null;
    data.title = (data.title || 'Untitled') + ' copy';
    const extra = { folderId: src.folderId, words: src.words, source: src.source, importedFrom: src.importedFrom };
    if (src.type === 'pdf') extra.pdfBuffer = fs.readFileSync(this.pdfFile(id));
    return this.create(data, extra);
  }

  trash(id) { const m = this.meta(id); if (m) { m.deletedAt = Date.now(); this.flushIndex(); } return m; }
  restore(id) { const m = this.meta(id); if (m) { delete m.deletedAt; this.flushIndex(); } return m; }
  destroy(id) {
    this.removeFiles(id);
    this.index.items = this.index.items.filter(i => i.id !== id);
    this.flushIndex();
  }

  createFolder(name) {
    const f = { id: uid(), name: name || 'New folder', createdAt: Date.now() };
    this.index.folders.push(f);
    this.flushIndex();
    return f;
  }
  renameFolder(id, name) { const f = this.index.folders.find(x => x.id === id); if (f) { f.name = name; this.flushIndex(); } return f; }
  deleteFolder(id) {
    const f = this.index.folders.find(x => x.id === id);
    if (!f) return null;
    const moved = this.index.items.filter(i => i.folderId === id).map(i => i.id);
    for (const i of this.index.items) if (i.folderId === id) i.folderId = null;
    this.index.folders = this.index.folders.filter(x => x.id !== id);
    this.flushIndex();
    return { folder: f, moved };
  }
  restoreFolder(folder, moved) {
    this.index.folders.push(folder);
    for (const i of this.index.items) if (moved.includes(i.id)) i.folderId = folder.id;
    this.flushIndex();
  }

  setSettings(patch) { Object.assign(this.index.settings, patch); this.flushIndex(); return this.index.settings; }

  search(q) {
    q = (q || '').trim().toLowerCase();
    if (!q) return [];
    const hits = [];
    for (const m of this.index.items) {
      if (m.deletedAt) continue;
      let text = this.textCache.get(m.id);
      if (text === undefined) { text = itemText(readJSON(this.itemFile(m.id), null)); this.textCache.set(m.id, text); }
      const lower = text.toLowerCase();
      const inTitle = m.title.toLowerCase().includes(q);
      const at = lower.indexOf(q);
      if (inTitle || at >= 0) {
        let snippet = '';
        if (at >= 0) {
          const s = Math.max(0, at - 50);
          snippet = (s > 0 ? '…' : '') + text.slice(s, at + q.length + 70).replace(/\s+/g, ' ') + '…';
        }
        hits.push({ id: m.id, snippet, score: inTitle ? 2 : 1 });
      }
    }
    return hits.sort((a, b) => b.score - a.score);
  }
}

module.exports = { Library, nodeText, itemText, today };
