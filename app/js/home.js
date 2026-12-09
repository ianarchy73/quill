// Home dashboard: recent work, books, documents, imports, folders, search, trash.
window.P = window.P || {};
(function (P) {
  const Q = window.quill;
  const collapsed = new Set(JSON.parse(localStorage.getItem('quill-collapsed') || '[]'));
  let query = '';
  let searchHits = null;

  const sortRecent = (a, b) => Math.max(b.updatedAt, b.openedAt || 0) - Math.max(a.updatedAt, a.openedAt || 0);

  function bookPct(m) { return m.goal ? Math.min(100, Math.round((m.words || 0) / m.goal * 100)) : 0; }

  function card(m, opts = {}) {
    const wrap = P.h(`<div class="card-wrap" data-key="${m.id}" draggable="${m.deletedAt ? 'false' : 'true'}"></div>`);
    let inner;
    const edited = `Edited ${P.timeAgo(m.updatedAt)}`;
    if (m.type === 'book') {
      const pct = bookPct(m);
      inner = P.h(`<button class="card book sq" style="--tc:${m.color || P.COLORS[0][1]}"><div class="kind">${P.icon('book')}Book</div><div class="name">${P.esc(m.title)}</div><div class="pct" data-pct>${pct}%</div><div class="meta">${P.fmt(m.words)} of ${P.fmt(m.goal || 0)} words</div><div class="bar"><i style="width:${pct}%"></i></div></button>`);
    } else {
      const kind = m.type === 'pdf' ? ['pdf', 'PDF'] : m.source === 'imported' ? ['import', 'Imported' + (m.importedFrom ? ' · ' + m.importedFrom.split('.').pop().toUpperCase() : '')] : m.source === 'converted' ? ['edit', 'From PDF'] : ['doc', 'Document'];
      const snippet = opts.snippet ? `<div class="snippet">${highlight(opts.snippet)}</div>` : `<div class="preview">${P.esc(m.preview || (m.type === 'pdf' ? 'PDF document' : 'Empty document'))}</div>`;
      inner = P.h(`<button class="card sq ${m.deletedAt ? 'deleted' : ''}"><div class="kind">${P.icon(kind[0])}${P.esc(kind[1])}</div><div class="name">${P.esc(m.title)}</div>${snippet}<div class="meta">${m.deletedAt ? 'Deleted ' + P.timeAgo(m.deletedAt) : edited + (m.type !== 'pdf' ? ` · ${P.fmt(m.words)} words` : '')}</div></button>`);
    }
    inner.setAttribute('aria-label', `${m.title}, ${m.type === 'book' ? 'book' : 'document'}`);
    inner.onclick = () => { if (m.deletedAt) return itemMenu(more, m); P.open(m.id); };
    inner.oncontextmenu = (e) => { e.preventDefault(); itemMenu(more, m, { x: e.clientX, y: e.clientY }); };
    const more = P.h(`<button class="icon-btn small card-more" aria-label="More actions for ${P.esc(m.title)}" aria-haspopup="menu" aria-expanded="false">${P.icon('more')}</button>`);
    more.onclick = (e) => { e.stopPropagation(); itemMenu(more, m); };
    wrap.append(inner, more);
    wrap.ondragstart = (e) => { e.dataTransfer.setData('quill/item', m.id); e.dataTransfer.effectAllowed = 'move'; wrap.classList.add('dragging'); };
    wrap.ondragend = () => wrap.classList.remove('dragging');
    return wrap;
  }
  function highlight(snippet) {
    const s = P.esc(snippet);
    if (!query) return s;
    const q = P.esc(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return s.replace(new RegExp(q, 'ig'), (x) => `<mark>${x}</mark>`);
  }

  async function itemMenu(anchor, m, at) {
    if (m.deletedAt) {
      return P.menu(anchor, [
        { label: 'Restore', icon: 'restore', onClick: async () => { await Q.lib.restore(m.id); await P.refresh(); P.rerender(); P.toast(`Restored “${m.title}”`); } },
        { label: 'Delete permanently', icon: 'trash', danger: true, onClick: async () => {
          if (!(await P.confirm({ title: 'Delete permanently?', lede: `“${m.title}” will be erased from your Mac. This can’t be undone.`, okLabel: 'Delete', danger: true }))) return;
          await Q.lib.destroy(m.id); await P.refresh(); P.rerender();
        } },
      ], { align: 'right', at });
    }
    const moveItems = [{ header: 'Move to folder' }, { label: 'No folder', checked: !m.folderId, onClick: () => move(m, null) }, ...P.state.folders.map(f => ({ label: f.name, checked: m.folderId === f.id, onClick: () => move(m, f.id) }))];
    const items = [
      { label: 'Open', icon: 'doc', onClick: () => P.open(m.id) },
      { label: 'Rename…', icon: 'pencil', onClick: () => rename(m) },
      { label: 'Duplicate', icon: 'copy', onClick: async () => { const d = await Q.lib.duplicate(m.id); await P.refresh(); P.rerender(); P.toast(`Duplicated as “${d.title}”`); } },
    ];
    if (m.type === 'book') {
      const sw = P.h('<div class="swatches" style="padding:6px 10px 8px;gap:8px"></div>');
      for (const [name, c] of P.COLORS) {
        const b = P.h(`<button class="swatch" style="--c:${c};width:22px;height:22px" aria-label="${name}" aria-pressed="${m.color === c}"></button>`);
        b.onclick = async () => { await Q.lib.update(m.id, { color: c }); await P.refresh(); P.closeMenu(); P.rerender(); };
        sw.appendChild(b);
      }
      items.push({ sep: true }, { header: 'Colour' }, { el: sw });
    }
    items.push({ sep: true }, ...moveItems, { sep: true }, { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(m) });
    P.menu(anchor, items, { align: 'right', at });
  }
  async function move(m, folderId) {
    const prev = m.folderId || null;
    await Q.lib.update(m.id, { folderId }); await P.refresh(); P.rerender();
    const f = P.state.folders.find(x => x.id === folderId);
    P.toast(f ? `Moved to ${f.name}` : 'Removed from folder', { action: 'Undo', onAction: async () => { await Q.lib.update(m.id, { folderId: prev }); await P.refresh(); P.rerender(); } });
  }
  async function rename(m) {
    const v = await P.prompt({ title: 'Rename', label: 'Title', value: m.title, okLabel: 'Rename' });
    if (!v) return;
    await Q.lib.update(m.id, { title: v }); await P.refresh(); P.rerender();
  }
  async function remove(m) {
    const el = document.querySelector(`.card-wrap[data-key="${m.id}"]`);
    const doIt = async () => { await Q.lib.trash(m.id); await P.refresh(); const c = el && el.closest('.cards'); c ? P.flip(c, P.rerender) : P.rerender(); };
    if (el && !P.reduced()) { el.classList.add('leaving'); setTimeout(doIt, 180); } else await doIt();
    P.toast(`Moved “${m.title}” to Recently deleted`, { action: 'Undo', onAction: async () => { await Q.lib.restore(m.id); await P.refresh(); P.rerender(); } });
  }

  function section(key, title, items, opts = {}) {
    const isCollapsed = collapsed.has(key);
    const s = P.h(`<section class="section"><div class="sec-head"><button class="chev" aria-expanded="${!isCollapsed}" aria-label="${isCollapsed ? 'Expand' : 'Collapse'} ${P.esc(title)}">${P.icon('chevDown')}</button><h2>${P.esc(title)}</h2><span class="count">${items.length}</span></div><div class="cards"></div></section>`);
    if (opts.action) { const b = P.h(`<button class="btn small">${P.esc(opts.action[0])}</button>`); b.onclick = opts.action[1]; s.querySelector('.sec-head').appendChild(b); }
    const grid = s.querySelector('.cards');
    const cols = () => grid.isConnected ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 4;
    const fill = () => {
      grid.innerHTML = '';
      const shown = collapsed.has(key) ? items.slice(0, cols()) : items;
      for (const m of shown) grid.appendChild(card(m, { snippet: opts.snippets && opts.snippets[m.id] }));
      s.querySelector('.hidden-more')?.remove();
      if (shown.length < items.length) s.appendChild(P.h(`<div class="hidden-more">${items.length - shown.length} more hidden</div>`));
    };
    const chev = s.querySelector('.chev');
    chev.onclick = () => {
      collapsed.has(key) ? collapsed.delete(key) : collapsed.add(key);
      localStorage.setItem('quill-collapsed', JSON.stringify([...collapsed]));
      chev.setAttribute('aria-expanded', String(!collapsed.has(key)));
      P.flip(grid, fill);
    };
    if (!items.length) grid.replaceWith(P.h(`<div class="empty sq sq-line"><b>${P.esc(opts.emptyTitle || 'Nothing here yet')}</b><span>${P.esc(opts.empty || '')}</span></div>`));
    else { fill(); if (isCollapsed) requestAnimationFrame(fill); }
    return s;
  }

  P.renderHome = () => {
    const main = document.getElementById('main');
    const f = P.view.filter || 'home';
    const live = P.live();
    let title = 'Home';
    if (f === 'docs') title = 'Documents';
    if (f === 'books') title = 'Books';
    if (f === 'imported') title = 'Imported';
    if (f === 'trash') title = 'Recently deleted';
    if (f.startsWith('folder:')) title = (P.state.folders.find(x => 'folder:' + x.id === f) || {}).name || 'Folder';

    const el = P.h(`<div class="screen home"><div class="drag-strip drag"></div><div class="page"><div class="page-head drag"><h1>${P.esc(title)}</h1></div><div class="body"></div></div></div>`);
    const head = el.querySelector('.page-head');
    const search = P.h(`<label class="search no-drag">${P.icon('search')}<input type="search" placeholder="Search documents" aria-label="Search documents" value="${P.esc(query)}"></label>`);
    const sInput = search.querySelector('input');
    let t;
    sInput.oninput = () => { clearTimeout(t); t = setTimeout(async () => { query = sInput.value.trim(); searchHits = query ? await Q.lib.search(query) : null; renderBody(); }, 160); };
    sInput.onkeydown = (e) => { if (e.key === 'Escape') { sInput.value = ''; sInput.oninput(); } };
    const openB = P.h(`<button class="btn">${P.icon('import')}Open file</button>`); openB.onclick = P.openFileDialog;
    const bookB = P.h(`<button class="btn fill">${P.icon('plus')}New book</button>`); bookB.onclick = P.newBook;
    const docB = P.h(`<button class="btn primary">${P.icon('plus')}New document</button>`);
    docB.onclick = () => P.newDocument(f.startsWith('folder:') ? f.slice(7) : null);
    if (document.getElementById('app').classList.contains('no-sidebar')) {
      const sb = P.h(`<button class="icon-btn" aria-label="Show sidebar" style="margin-left:-8px">${P.icon('sidebar')}</button>`); sb.onclick = () => { P.toggleSidebar(true); };
      head.prepend(sb); head.style.paddingLeft = '64px';
    }
    head.append(search, openB, P.themeButton(), bookB, docB);
    const body = el.querySelector('.body');

    function renderBody() {
      body.innerHTML = '';
      if (searchHits) {
        const snippets = Object.fromEntries(searchHits.map(h => [h.id, h.snippet]));
        const items = searchHits.map(h => P.item(h.id)).filter(Boolean);
        body.appendChild(section('search', `Results for “${query}”`, items, { snippets, emptyTitle: 'No matches', empty: 'Try a different word, or check the spelling.' }));
        return;
      }
      if (f === 'home') {
        const tw = P.todayWords(), goal = P.state.settings.dailyGoal || 500;
        const totalWords = live.filter(i => i.type !== 'pdf').reduce((a, i) => a + (i.words || 0), 0);
        const stats = P.h(`<div class="stats"><button class="stat sq" style="border:0;text-align:left" aria-label="Words written today, set daily goal"><div class="num"><span data-n="tw">0</span> <small>/ ${P.fmt(goal)}</small></div><div class="cap">Words written today</div><div class="bar"><i style="width:0"></i></div></button><div class="stat sq"><div class="num" data-n="docs">0</div><div class="cap">Documents</div></div><div class="stat sq"><div class="num" data-n="words">0</div><div class="cap">Words across your library</div></div></div>`);
        stats.querySelector('button').onclick = P.editDailyGoal;
        body.appendChild(stats);
        requestAnimationFrame(() => {
          P.countUp(stats.querySelector('[data-n=tw]'), tw);
          P.countUp(stats.querySelector('[data-n=docs]'), live.filter(i => i.type !== 'book').length);
          P.countUp(stats.querySelector('[data-n=words]'), totalWords);
          stats.querySelector('.bar i').style.width = Math.min(100, tw / goal * 100) + '%';
        });
        const lastEdit = live.reduce((a, i) => Math.max(a, i.updatedAt), 0);
        head.querySelector('h1').insertAdjacentHTML('afterend', '');
        const recent = [...live].sort(sortRecent).slice(0, 8);
        if (!live.length) {
          const e = P.h('<div class="empty sq sq-line"><b>Welcome to Quill</b><span>Start a document, plan a book, or open a Word, PDF, RTF or text file. Everything saves automatically.</span><div class="row" style="justify-content:center;margin-top:14px"><button class="btn fill" data-a="open">Open file</button><button class="btn fill" data-a="book">New book</button><button class="btn primary" data-a="doc">New document</button></div></div>');
          e.querySelector('[data-a=open]').onclick = P.openFileDialog; e.querySelector('[data-a=book]').onclick = P.newBook; e.querySelector('[data-a=doc]').onclick = () => P.newDocument();
          body.appendChild(e);
          return;
        }
        body.appendChild(P.h(`<p class="muted" style="margin:-24px 0 28px;font-size:13px">Autosave is on · ${lastEdit ? 'last change saved ' + P.timeAgo(lastEdit) : 'nothing edited yet'}</p>`));
        body.appendChild(section('recent', 'Recent', recent));
        body.appendChild(section('books', 'My books', live.filter(i => i.type === 'book').sort(sortRecent), { emptyTitle: 'No books yet', empty: 'Plan a novel or long project as chapters and parts.', action: ['New book', P.newBook] }));
        body.appendChild(section('docs', 'Documents', live.filter(i => i.type === 'doc' && i.source === 'created').sort(sortRecent), { emptyTitle: 'No documents yet', empty: 'Press N to start writing.' }));
        body.appendChild(section('imported', 'Imported', live.filter(i => i.source !== 'created' || i.type === 'pdf').sort(sortRecent), { emptyTitle: 'Nothing imported', empty: 'Drop a DOCX, PDF, RTF or TXT file anywhere in this window.' }));
        return;
      }
      let items, opts = {};
      if (f === 'docs') { items = live.filter(i => i.type !== 'book'); opts = { emptyTitle: 'No documents yet', empty: 'Press N to start writing.' }; }
      else if (f === 'books') { items = live.filter(i => i.type === 'book'); opts = { emptyTitle: 'No books yet', empty: 'Plan a novel or long project as chapters and parts.' }; }
      else if (f === 'imported') { items = live.filter(i => i.source !== 'created'); opts = { emptyTitle: 'Nothing imported', empty: 'Drop a DOCX, PDF, RTF or TXT file anywhere in this window.' }; }
      else if (f === 'trash') { items = P.state.items.filter(i => i.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt); opts = { emptyTitle: 'Nothing deleted', empty: 'Deleted documents stay here for 30 days.' }; }
      else { const id = f.slice(7); items = live.filter(i => i.folderId === id); opts = { emptyTitle: 'This folder is empty', empty: 'Drag documents onto the folder in the sidebar, or use Move to folder.' }; }
      items = items.sort(sortRecent);
      body.appendChild(section('list-' + f, f === 'trash' ? 'Kept for 30 days' : 'All', items, opts));
    }
    renderBody();
    main.innerHTML = '';
    main.appendChild(el);
    if (query) { sInput.focus(); sInput.setSelectionRange(sInput.value.length, sInput.value.length); }
  };
})(window.P);
