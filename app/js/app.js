// App shell: state, sidebar, routing, menus, file opening.
window.P = window.P || {};
(function (P) {
  const Q = window.quill;
  P.state = { items: [], folders: [], stats: { daily: {} }, settings: {} };
  P.view = { screen: 'home', filter: 'home' };
  P.current = null; // active screen controller: { flush(), flushSync(), destroy(), onMenu(cmd) }

  P.refresh = async () => { P.state = await Q.lib.state(); return P.state; };
  P.item = (id) => P.state.items.find(i => i.id === id);
  P.live = () => P.state.items.filter(i => !i.deletedAt);
  P.todayWords = () => Math.max(0, P.state.stats.daily[P.today()] || 0);

  // ---------- theme ----------
  P.setTheme = (mode) => {
    const apply = () => {
      document.documentElement.setAttribute('data-mode', mode);
      document.documentElement.style.colorScheme = mode;
      try { localStorage.setItem('quill-theme', mode); } catch {}
      document.querySelectorAll('[data-theme-btn]').forEach(b => { b.innerHTML = P.icon(mode === 'dark' ? 'sun' : 'moon'); b.setAttribute('aria-label', mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); });
    };
    P.transition(apply);
    Q.app.theme(mode);
  };
  P.toggleTheme = () => P.setTheme(document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark');
  P.themeButton = () => {
    const dark = document.documentElement.dataset.mode === 'dark';
    const b = P.h(`<button class="icon-btn" data-theme-btn aria-label="${dark ? 'Switch to light mode' : 'Switch to dark mode'}">${P.icon(dark ? 'sun' : 'moon')}</button>`);
    b.onclick = P.toggleTheme;
    return b;
  };

  // ---------- sidebar ----------
  const sidebar = () => document.getElementById('sidebar');
  P.toggleSidebar = (force) => {
    const app = document.getElementById('app');
    const off = force !== undefined ? !force : !app.classList.contains('no-sidebar');
    app.classList.toggle('no-sidebar', off);
    try { localStorage.setItem('quill-sidebar', off ? '0' : '1'); } catch {}
  };

  P.renderSidebar = () => {
    const ae = document.activeElement;
    if (ae && ae.classList.contains('rename') && sidebar().contains(ae)) return; // don't interrupt an inline rename
    if (P.bookSidebar) return P.bookSidebar();
    const sb = sidebar();
    const live = P.live();
    const count = (fn) => live.filter(fn).length;
    const f = P.view.screen === 'home' ? P.view.filter : (P.view.from || 'home');
    const nav = [
      ['home', 'home', 'Home', ''],
      ['docs', 'doc', 'Documents', count(i => i.type !== 'book')],
      ['books', 'book', 'Books', count(i => i.type === 'book')],
      ['imported', 'import', 'Imported', count(i => i.source !== 'created')],
      ['trash', 'trash', 'Recently deleted', count(() => false) || P.state.items.filter(i => i.deletedAt).length || ''],
    ];
    const goal = P.state.settings.dailyGoal || 500;
    const tw = P.todayWords();
    sb.innerHTML = '';
    sb.appendChild(P.h(`<div class="sb-top drag"><button class="icon-btn small" data-act="collapse" aria-label="Hide sidebar">${P.icon('sidebar', 's16')}</button></div>`));
    const sc = P.h('<div class="sb-scroll"></div>');
    for (const [key, icon, label, cnt] of nav) {
      const b = P.h(`<button class="sb-item ${f === key ? 'active' : ''}">${P.icon(icon)}<span class="lbl">${label}</span><span class="cnt">${cnt || ''}</span></button>`);
      b.onclick = () => P.go({ screen: 'home', filter: key });
      sc.appendChild(b);
    }
    const fh = P.h(`<div class="sb-h"><span>Folders</span><button class="icon-btn" aria-label="New folder">${P.icon('plus')}</button></div>`);
    fh.querySelector('button').onclick = async () => {
      const name = await P.prompt({ title: 'New folder', label: 'Folder name', placeholder: 'e.g. Short stories', okLabel: 'Create' });
      if (!name) return;
      const folder = await Q.folders.create(name);
      await P.refresh(); P.go({ screen: 'home', filter: 'folder:' + folder.id });
    };
    sc.appendChild(fh);
    if (!P.state.folders.length) sc.appendChild(P.h('<div class="sb-item" style="color:var(--label-3);pointer-events:none;font-size:13px">No folders yet</div>'));
    for (const fo of P.state.folders) {
      const key = 'folder:' + fo.id;
      const b = P.h(`<button class="sb-item ${f === key ? 'active' : ''}" data-folder="${fo.id}">${P.icon('folder')}<span class="lbl">${P.esc(fo.name)}</span><span class="cnt">${count(i => i.folderId === fo.id) || ''}</span></button>`);
      b.onclick = () => P.go({ screen: 'home', filter: key });
      b.ondblclick = () => renameFolderInline(b, fo);
      b.oncontextmenu = (e) => { e.preventDefault(); folderMenu(b, fo, { x: e.clientX, y: e.clientY }); };
      // drop documents onto a folder
      b.ondragover = (e) => { if (e.dataTransfer.types.includes('quill/item')) { e.preventDefault(); b.classList.add('drop-target'); } };
      b.ondragleave = () => b.classList.remove('drop-target');
      b.ondrop = async (e) => {
        e.preventDefault(); b.classList.remove('drop-target');
        const id = e.dataTransfer.getData('quill/item'); if (!id) return;
        const prev = P.item(id)?.folderId ?? null;
        await Q.lib.update(id, { folderId: fo.id }); await P.refresh(); P.rerender();
        P.toast(`Moved to ${fo.name}`, { action: 'Undo', onAction: async () => { await Q.lib.update(id, { folderId: prev }); await P.refresh(); P.rerender(); } });
      };
      sc.appendChild(b);
    }
    const g = P.h(`<div class="sb-goal sq" role="button" tabindex="0" aria-label="Daily word goal"><div class="t"><span>Today</span><span>${Math.min(100, Math.round(tw / goal * 100))}%</span></div><div class="n">${P.fmt(tw)} <span class="muted" style="font-weight:400;font-size:13px">of ${P.fmt(goal)} words</span></div><div class="bar"><i style="width:${Math.min(100, tw / goal * 100)}%"></i></div></div>`);
    g.onclick = P.editDailyGoal;
    sc.appendChild(g);
    sb.appendChild(sc);
    sb.querySelector('[data-act=collapse]').onclick = () => P.toggleSidebar(false);
  };

  function renameFolderInline(btn, fo) {
    const lbl = btn.querySelector('.lbl');
    const input = P.h(`<input class="rename" value="${P.esc(fo.name)}">`);
    lbl.replaceWith(input); input.select();
    let finished = false;
    const done = async (save) => {
      if (finished) return; finished = true;
      input.blur();
      if (save && input.value.trim() && input.value.trim() !== fo.name) { await Q.folders.rename(fo.id, input.value.trim()); await P.refresh(); }
      P.rerender();
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); e.stopPropagation(); };
    input.onblur = () => done(true);
    input.onclick = (e) => e.stopPropagation();
  }
  function folderMenu(btn, fo, at) {
    P.menu(btn, [
      { label: 'Rename', icon: 'pencil', onClick: () => renameFolderInline(btn, fo) },
      { label: 'Delete folder', icon: 'trash', danger: true, onClick: async () => {
        const r = await Q.folders.remove(fo.id); await P.refresh();
        if (P.view.filter === 'folder:' + fo.id) P.go({ screen: 'home', filter: 'home' }); else P.rerender();
        P.toast(`Deleted “${fo.name}”. Its documents are still in your library.`, { action: 'Undo', onAction: async () => { await Q.folders.restore(r.folder, r.moved); await P.refresh(); P.rerender(); } });
      } },
    ], { at });
  }

  P.editDailyGoal = async () => {
    const v = await P.prompt({ title: 'Daily word goal', lede: 'How many words do you want to write each day? Progress counts across all documents and books.', label: 'Words per day', value: String(P.state.settings.dailyGoal || 500), okLabel: 'Set goal' });
    const n = parseInt(String(v || '').replace(/[^\d]/g, ''), 10);
    if (!n) return;
    await Q.lib.settings({ dailyGoal: n }); await P.refresh(); P.rerender();
  };

  // ---------- routing ----------
  P.rerender = () => { P.renderSidebar(); if (P.view.screen === 'home') P.renderHome(); };
  P.go = async (view) => {
    if (P.current) {
      try { await P.current.flush(); } catch (e) { console.error(e); }
      P.current.destroy && P.current.destroy();
      P.current = null;
    }
    P.closeMenu();
    if (view.screen !== 'home') view.from = P.view.screen === 'home' ? P.view.filter : P.view.from;
    P.view = view;
    await P.refresh();
    const main = document.getElementById('main');
    const show = async () => {
      main.innerHTML = '';
      if (view.screen === 'home') { P.renderSidebar(); P.renderHome(); }
      else {
        const res = await Q.lib.get(view.id);
        if (!res) { P.toast('That document couldn’t be opened.'); return P.go({ screen: 'home', filter: 'home' }); }
        if (res.meta.type === 'pdf') P.current = await P.openPdf(res);
        else P.current = await P.openEditor(res, view);
        P.renderSidebar();
      }
      const s = main.firstElementChild; if (s) { s.classList.add('enter'); setTimeout(() => s.classList.remove('enter'), 400); }
    };
    await show();
  };
  P.open = (id, extra = {}) => {
    const m = P.item(id);
    P.go({ screen: m && m.type === 'book' ? 'book' : m && m.type === 'pdf' ? 'pdf' : 'doc', id, ...extra });
  };

  // ---------- creation ----------
  P.newDocument = async (folderId) => {
    const meta = await Q.lib.create({ type: 'doc', title: 'Untitled document', content: { type: 'doc', content: [{ type: 'paragraph' }] }, page: P.defaultPage() }, { folderId: folderId || null });
    await P.refresh(); P.open(meta.id, { focusTitle: true });
  };
  P.newBook = () => {
    let color = P.COLORS[0][1];
    const body = P.h(`<div><label class="field"><span class="field-label">Title</span><input class="input" placeholder="e.g. The Lighthouse Keeper"></label><label class="field"><span class="field-label">Author</span><input class="input" placeholder="Your name"></label><div class="grid2"><label class="field"><span class="field-label">Manuscript goal (words)</span><input class="input" value="80000" inputmode="numeric"></label><label class="field"><span class="field-label">Daily goal (words)</span><input class="input" value="${P.state.settings.dailyGoal || 500}" inputmode="numeric"></label></div><span class="field-label">Colour</span><div class="swatches"></div></div>`);
    const sw = body.querySelector('.swatches');
    for (const [name, c] of P.COLORS) {
      const b = P.h(`<button class="swatch" style="--c:${c}" aria-label="${name}" aria-pressed="${c === color}"></button>`);
      b.onclick = () => { color = c; sw.querySelectorAll('.swatch').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
      sw.appendChild(b);
    }
    const [title, author, total, daily] = body.querySelectorAll('input');
    P.dialog({
      title: 'New book', lede: 'A book keeps chapters and parts together as one manuscript.', body,
      actions: [{ label: 'Cancel' }, { label: 'Create book', kind: 'primary', default: true, onClick: async () => {
        if (!title.value.trim()) { title.classList.remove('shake'); void title.offsetWidth; title.classList.add('shake'); title.focus(); return false; }
        const ch = { id: P.uid(), kind: 'chapter', title: 'Chapter 1', content: { type: 'doc', content: [{ type: 'paragraph' }] }, words: 0 };
        const data = { type: 'book', title: title.value.trim(), author: author.value.trim(), color, goal: { total: parseInt(total.value.replace(/\D/g, ''), 10) || 80000, daily: parseInt(daily.value.replace(/\D/g, ''), 10) || 500 }, items: [ch], current: ch.id, history: {}, page: Object.assign(P.defaultPage(), { size: 'trade', width: 6, height: 9, margins: { top: 0.75, right: 0.75, bottom: 0.75, left: 0.75 }, firstLineIndent: 0.3, paraAfter: 0, header: title.value.trim(), pageNumbers: 'footer-center' }) };
        const folderId = P.view.screen === 'home' && P.view.filter.startsWith('folder:') ? P.view.filter.slice(7) : null;
        const meta = await Q.lib.create(data, { folderId });
        await P.refresh(); P.open(meta.id);
      } }],
    });
  };

  // ---------- import ----------
  P.importPaths = async (paths) => {
    let last = null;
    for (const p of paths) {
      try {
        const r = await Q.files.import(p);
        if (r.kind === 'pdf') { last = r.meta.id; continue; }
        const json = P.htmlToJSON(r.html);
        const meta = await Q.lib.create({ type: 'doc', title: r.title, content: json, page: P.normalizePage(r.page) }, { source: 'imported', importedFrom: r.importedFrom, words: P.jsonWords(json) });
        last = meta.id;
      } catch (e) {
        P.toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { duration: 7000 });
      }
    }
    await P.refresh();
    if (last) P.open(last); else P.rerender();
    if (paths.length > 1 && last) P.toast(`Imported ${paths.length} files`);
  };
  P.openFileDialog = async () => { const paths = await Q.files.pick('doc'); if (paths.length) P.importPaths(paths); };

  // ---------- boot ----------
  async function boot() {
    try { if (localStorage.getItem('quill-sidebar') === '0') document.getElementById('app').classList.add('no-sidebar'); } catch {}
    await P.refresh();
    const mode = document.documentElement.dataset.mode;
    if (P.state.settings.theme && P.state.settings.theme !== mode) P.setTheme(P.state.settings.theme);
    P.go({ screen: 'home', filter: 'home' });

    Q.app.on('menu', (cmd) => {
      if (P.current && P.current.onMenu && P.current.onMenu(cmd)) return;
      switch (cmd) {
        case 'new-doc': P.newDocument(P.view.screen === 'home' && P.view.filter.startsWith('folder:') ? P.view.filter.slice(7) : null); break;
        case 'new-book': P.newBook(); break;
        case 'open': P.openFileDialog(); break;
        case 'home': P.go({ screen: 'home', filter: 'home' }); break;
        case 'theme': P.toggleTheme(); break;
        case 'undo': case 'redo': document.execCommand(cmd); break;
        case 'focus': case 'inspector': case 'page-break': case 'section-break': case 'table': case 'image': case 'divider': P.toast('Open a document first.'); break;
        case 'sidebar': P.toggleSidebar(); break;
        case 'export': case 'page-setup': case 'find': P.toast('Open a document first.'); break;
      }
    });
    Q.app.on('open-file', (p) => P.importPaths([p]));
    Q.app.on('app:flush', () => { try { P.current && P.current.flushSync(); } catch (e) { console.error(e); } Q.app.flushed(); });
    Q.app.on('win:fullscreen', (on) => { if (!on && document.getElementById('app').classList.contains('focus') && P.current && P.current.exitFocus) P.current.exitFocus(true); });
    window.addEventListener('beforeunload', () => { try { P.current && P.current.flushSync(); } catch {} });

    // drag & drop files from Finder
    const hint = P.h('<div class="drop-hint">Drop to open in Quill</div>');
    document.body.appendChild(hint);
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    document.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; depth++; hint.classList.add('on'); });
    document.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) hint.classList.remove('on'); });
    document.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    document.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      depth = 0; hint.classList.remove('on');
      const files = [...e.dataTransfer.files];
      const docs = files.filter(f => /\.(docx|pdf|rtf|txt|md|markdown)$/i.test(f.name));
      // images dropped into the editor are handled by the editor itself
      if (!docs.length) return;
      e.preventDefault(); e.stopPropagation();
      P.importPaths(docs.map(f => Q.files.pathFor(f)));
    }, true);

    document.addEventListener('keydown', (e) => {
      const t = e.target;
      const typing = t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName);
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'n' || e.key === 'N') && P.view.screen === 'home') { e.preventDefault(); P.newDocument(); }
      if (e.key === 'Escape' && !document.querySelector('.scrim, .pop-wrap')) { if (P.current && P.current.onEscape) P.current.onEscape(); }
    });

    // crash recovery notice
    const pending = await Q.lib.pendingRecoveries();
    if (pending.length) {
      const one = pending[0];
      P.toast(pending.length === 1 ? `Quill kept unsaved changes to “${one.title}”.` : `Quill kept unsaved changes to ${pending.length} documents.`, { action: 'Open', onAction: () => P.open(one.id), duration: 9000 });
    }
    Q.app.ready();
  }
  document.addEventListener('DOMContentLoaded', boot);
})(window.P);
