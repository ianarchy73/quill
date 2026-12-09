// Document + book editor screen.
window.P = window.P || {};
(function (P) {
  const Q = window.quill;

  P.openEditor = async (res, view) => {
    const meta = res.meta;
    let data = res.data;
    let savedVersion = null;
    if (res.recovery) { savedVersion = JSON.parse(JSON.stringify(data)); data = res.recovery.data; }
    const isBook = data.type === 'book';
    data.page = P.normalizePage(data.page);
    if (isBook) {
      data.items = data.items && data.items.length ? data.items : [{ id: P.uid(), kind: 'chapter', title: 'Chapter 1', content: { type: 'doc', content: [{ type: 'paragraph' }] }, words: 0 }];
      data.goal = data.goal || { total: 80000, daily: 500 };
      data.history = data.history || {};
      const want = view.chapter || data.current;
      if (!data.items.find(i => i.id === want && i.kind === 'chapter')) data.current = data.items.find(i => i.kind === 'chapter').id;
      else data.current = want;
    }
    let lastSavedTotal = meta.words || 0;
    const tc = data.color || P.COLORS[0][1];

    // ---------- DOM ----------
    const root = P.h(`<div class="screen ed" style="--tc:${tc}">
      <div class="topbar drag">
        <button class="back" aria-label="Back to library">${P.icon('chevLeft')}<span>Library</span></button>
        <input class="title-input" aria-label="${isBook ? 'Chapter title' : 'Document title'}" spellcheck="false">
        <span class="save-state" role="status"><span class="d"></span><span class="t">Saved</span></span>
        <span class="spacer"></span>
        <button class="icon-btn" data-a="find" aria-label="Find and replace">${P.icon('search')}</button>
        <button class="icon-btn" data-a="setup" aria-label="Page setup">${P.icon('sliders')}</button>
        <button class="icon-btn" data-a="focus" aria-label="Focus mode">${P.icon('expand')}</button>
        <button class="icon-btn" data-a="inspector" aria-label="Show outline and statistics" aria-pressed="true">${P.icon('inspector')}</button>
        <span data-slot="theme"></span>
        <button class="btn primary" data-a="export">${P.icon('share')}Export</button>
      </div>
      <div class="toolbar" role="toolbar" aria-label="Formatting"></div>
      <div class="ed-body">
        <div class="canvas"><div class="sheet"><div class="hf first-head"></div><div class="host"></div><div class="hf last-foot"></div></div></div>
        <aside class="inspector" aria-label="Outline and statistics"></aside>
      </div>
      <div class="focus-hud"><span class="pill" data-hud></span><button class="btn small fill" data-a="exit-focus">Exit focus</button></div>
    </div>`);
    root.querySelector('[data-slot=theme]').replaceWith(P.themeButton());
    const titleInput = root.querySelector('.title-input');
    const saveState = root.querySelector('.save-state');
    const canvas = root.querySelector('.canvas');
    const sheet = root.querySelector('.sheet');
    const host = root.querySelector('.host');
    const inspector = root.querySelector('.inspector');
    const body = root.querySelector('.ed-body');
    const toolbarEl = root.querySelector('.toolbar');
    const appEl = document.getElementById('app');
    if (appEl.classList.contains('no-sidebar')) {
      const sb = P.h(`<button class="icon-btn" aria-label="Show sidebar">${P.icon('sidebar')}</button>`);
      sb.onclick = () => P.toggleSidebar(true);
      root.querySelector('.back').before(sb);
    }
    let showInspector = localStorage.getItem('quill-inspector') !== '0';
    body.classList.toggle('no-inspector', !showInspector);
    root.querySelector('[data-a=inspector]').setAttribute('aria-pressed', String(showInspector));
    document.getElementById('main').appendChild(root);

    // ---------- page geometry ----------
    let totalPages = 1;
    function applyPage() {
      const p = data.page, d = P.pageDims(p);
      sheet.style.width = d.w + 'px';
      sheet.style.padding = `${d.mt}px ${d.mr}px ${d.mb}px ${d.ml}px`;
      sheet.style.setProperty('--doc-font', `"${p.font}"`);
      sheet.style.setProperty('--doc-size', p.fontSize + 'pt');
      sheet.style.setProperty('--doc-lh', p.lineHeight);
      sheet.style.setProperty('--doc-after', p.paraAfter + 'pt');
      sheet.style.setProperty('--doc-first', (p.firstLineIndent || 0) + 'in');
      paintHF();
    }
    function paintHF() {
      const p = data.page, d = P.pageDims(p);
      const fh = sheet.querySelector('.first-head'), lf = sheet.querySelector('.last-foot');
      fh.style.cssText = `top:${(d.mt - 16) / 2}px;left:${d.ml}px;right:${d.mr}px`;
      lf.style.cssText = `bottom:${(d.mb - 16) / 2}px;left:${d.ml}px;right:${d.mr}px`;
      fh.innerHTML = P.hfHTML(p, 'header', 1, totalPages);
      lf.innerHTML = P.hfHTML(p, 'footer', totalPages, totalPages);
    }
    applyPage();

    // ---------- book helpers ----------
    const cur = () => isBook ? data.items.find(i => i.id === data.current) : null;
    const chapterContent = () => isBook ? cur().content : data.content;

    // ---------- editor ----------
    let editor = null;
    let stats = { words: 0, chars: 0, charsNoSpaces: 0, paragraphs: 0, readMin: 0 };
    function mount(content) {
      if (editor) editor.destroy();
      host.innerHTML = '';
      editor = P.createEditor({
        element: host, content, page: data.page,
        placeholder: isBook ? 'Begin your chapter…' : 'Start writing…',
        onUpdate: () => { changed(); scheduleStats(); },
        onSelection: () => { scheduleToolbar(); scheduleSelStats(); },
        onLayout: ({ total }) => { if (total !== totalPages) { totalPages = total; paintHF(); scheduleStats(); } },
      });
      ctl.editor = editor;
      editor.setPage(data.page);
      computeStats(); renderInspector(); updateToolbar();
      if (findState.open) editor.commands.setFind(findState.q, findState.cs);
    }

    // ---------- saving ----------
    let dirty = false, saving = false, saveTimer = 0, recTimer = 0, savedAt = Date.now();
    function setStatus(kind) {
      saveState.classList.toggle('dirty', kind === 'dirty' || kind === 'saving');
      saveState.classList.toggle('error', kind === 'error');
      const t = saveState.querySelector('.t');
      t.textContent = kind === 'dirty' ? 'Edited' : kind === 'saving' ? 'Saving…' : kind === 'error' ? 'Not saved — retrying' : `Saved ${P.timeAgo(savedAt) === 'just now' ? '' : P.timeAgo(savedAt)}`.trim();
    }
    const statusTick = setInterval(() => { if (!dirty && !saving) setStatus('saved'); }, 30000);
    function snapshot() {
      if (isBook) {
        const ch = cur();
        ch.content = editor.getJSON();
        ch.words = stats.words;
        if (!isBook) data.title = titleInput.value.trim() || 'Untitled';
      } else {
        data.content = editor.getJSON();
        data.title = titleInput.value.trim() || 'Untitled document';
      }
      return data;
    }
    const bookTotal = () => data.items.reduce((a, i) => a + (i.kind === 'chapter' ? (i.words || 0) : 0), 0);
    function totalWords() { return isBook ? bookTotal() : stats.words; }
    function changed() {
      dirty = true; setStatus('dirty');
      clearTimeout(saveTimer); saveTimer = setTimeout(save, 900);
      if (!recTimer) recTimer = setTimeout(() => { recTimer = 0; if (dirty) Q.lib.recovery(meta.id, snapshot()); }, 400);
    }
    function recordHistory(words) {
      if (!isBook) return;
      const d = P.today();
      data.history[d] = (data.history[d] || 0) + (words - lastSavedTotal);
      lastSavedTotal = words;
    }
    async function save() {
      if (!dirty || saving) { if (dirty) saveTimer = setTimeout(save, 400); return; }
      saving = true; dirty = false; setStatus('saving');
      try {
        computeStats();
        snapshot();
        const words = totalWords();
        recordHistory(words);
        const prevWords = meta.words || 0;
        const m = await Q.lib.save(meta.id, data, { words });
        const d = P.today();
        P.state.stats.daily[d] = (P.state.stats.daily[d] || 0) + (m.words - prevWords);
        const pi = P.state.items.findIndex(i => i.id === meta.id); if (pi >= 0) P.state.items[pi] = { ...P.state.items[pi], ...m };
        Object.assign(meta, m);
        savedAt = Date.now();
        setStatus(dirty ? 'dirty' : 'saved');
        P.renderSidebar();
        if (isBook && inspectorTab === 'goals') renderInspector();
      } catch (e) {
        console.error(e); dirty = true; setStatus('error');
        saveTimer = setTimeout(save, 3000);
      } finally { saving = false; }
    }
    function flushSync() {
      if (!dirty || !editor) return;
      computeStats(); snapshot();
      const words = totalWords(); recordHistory(words);
      Q.lib.saveSync(meta.id, data, { words });
      dirty = false;
    }

    // ---------- statistics + inspector ----------
    let statsRaf = 0, selRaf = 0, selWords = 0;
    function computeStats() { if (editor) stats = P.statsFor(editor.state.doc); if (isBook && cur()) cur().words = stats.words; }
    function scheduleStats() { clearTimeout(statsRaf); statsRaf = setTimeout(() => { computeStats(); renderInspector(); hud(); }, 220); }
    function scheduleSelStats() {
      cancelAnimationFrame(selRaf);
      selRaf = requestAnimationFrame(() => {
        const { from, to } = editor.state.selection;
        const w = from === to ? 0 : P.countWords(editor.state.doc.textBetween(from, to, ' ', ' '));
        if (w !== selWords) { selWords = w; if (inspectorTab === 'stats') renderInspector(); }
      });
    }
    let inspectorTab = localStorage.getItem('quill-inspector-tab') || 'outline';
    if (!isBook && inspectorTab === 'goals') inspectorTab = 'outline';
    function renderInspector() {
      if (!editor) return;
      const scrollTop = inspector.scrollTop;
      inspector.innerHTML = '';
      const tabs = [['outline', 'Outline'], ['stats', 'Statistics']];
      if (isBook) tabs.push(['goals', 'Goals']);
      inspector.appendChild(P.seg(tabs, inspectorTab, (v) => { inspectorTab = v; localStorage.setItem('quill-inspector-tab', v); renderInspector(); }));
      if (inspectorTab === 'outline') {
        const out = P.outlineFor(editor.state.doc);
        inspector.appendChild(P.h(`<div class="ins-h">${isBook ? 'In this chapter' : 'Headings'}</div>`));
        if (!out.length) inspector.appendChild(P.h('<div class="ins-empty">Headings you add appear here. Use the style menu in the toolbar to turn a line into a heading.</div>'));
        for (const o of out) {
          const b = P.h(`<button class="outline-item l${Math.min(3, o.level)}">${P.esc(o.text)}</button>`);
          b.onclick = () => {
            editor.chain().focus().setTextSelection(o.pos + 1).run();
            const dom = editor.view.nodeDOM(o.pos);
            if (dom && dom.scrollIntoView) dom.scrollIntoView({ block: 'start', behavior: P.reduced() ? 'auto' : 'smooth' });
          };
          inspector.appendChild(b);
        }
      } else if (inspectorTab === 'stats') {
        const tiles = [[P.fmt(stats.words), 'Words'], [P.fmt(stats.chars), 'Characters'], [P.fmt(stats.charsNoSpaces), 'Without spaces'], [P.fmt(stats.paragraphs), 'Paragraphs'], [`${stats.readMin} min`, 'Reading time'], [P.fmt(totalPages), totalPages === 1 ? 'Page' : 'Pages']];
        inspector.appendChild(P.h(`<div class="ins-h">${isBook ? 'This chapter' : 'This document'}</div>`));
        inspector.appendChild(P.h(`<div class="kv">${tiles.map(([v, k]) => `<div class="tile sq"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('')}${selWords ? `<div class="tile sq wide"><div class="v">${P.fmt(selWords)}</div><div class="k">Words selected</div></div>` : ''}</div>`));
        if (isBook) {
          inspector.appendChild(P.h('<div class="ins-h">Whole manuscript</div>'));
          inspector.appendChild(P.h(`<div class="kv"><div class="tile sq"><div class="v">${P.fmt(bookTotal())}</div><div class="k">Words</div></div><div class="tile sq"><div class="v">${Math.max(1, Math.round(bookTotal() / 238 / 60 * 10) / 10)} h</div><div class="k">Reading time</div></div><div class="tile sq"><div class="v">${data.items.filter(i => i.kind === 'chapter').length}</div><div class="k">Chapters</div></div><div class="tile sq"><div class="v">${data.items.filter(i => i.kind === 'part').length}</div><div class="k">Parts</div></div></div>`));
        }
        inspector.appendChild(P.h('<p class="ins-empty" style="margin-top:12px">Page count is an on-screen estimate; exported PDFs flow text across pages exactly.</p>'));
      } else if (inspectorTab === 'goals') {
        renderGoals();
      }
      inspector.scrollTop = scrollTop;
    }
    function renderGoals() {
      const total = bookTotal();
      const pct = data.goal.total ? Math.min(100, Math.round(total / data.goal.total * 100)) : 0;
      const today = Math.max(0, data.history[P.today()] || 0);
      const dpct = data.goal.daily ? Math.min(100, Math.round(today / data.goal.daily * 100)) : 0;
      const g1 = P.h(`<div class="goal-card sq"><div class="k">Manuscript</div><div class="top"><span class="v">${pct}%</span><span class="k">${P.fmt(total)} / ${P.fmt(data.goal.total)}</span></div><div class="bar"><i style="width:${pct}%"></i></div><div class="row"><input class="input" inputmode="numeric" aria-label="Manuscript word goal" value="${data.goal.total}"><span class="k">word goal</span></div></div>`);
      const g2 = P.h(`<div class="goal-card sq"><div class="k">Today</div><div class="top"><span class="v">${P.fmt(today)}</span><span class="k">of ${P.fmt(data.goal.daily)} words</span></div><div class="bar"><i style="width:${dpct}%"></i></div><div class="row"><input class="input" inputmode="numeric" aria-label="Daily word goal" value="${data.goal.daily}"><span class="k">daily goal</span></div></div>`);
      const bind = (card, key) => {
        const inp = card.querySelector('input');
        inp.onchange = () => { const n = parseInt(inp.value.replace(/\D/g, ''), 10); if (n > 0) { data.goal[key] = n; changed(); renderInspector(); } else inp.value = data.goal[key]; };
        inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); };
      };
      bind(g1, 'total'); bind(g2, 'daily');
      inspector.append(P.h('<div class="ins-h">Progress</div>'), g1, g2);
      // last 14 days
      const days = [];
      for (let k = 13; k >= 0; k--) { const d = new Date(); d.setDate(d.getDate() - k); days.push(d); }
      const vals = days.map(d => Math.max(0, data.history[P.dayKey(d)] || 0));
      const max = Math.max(data.goal.daily || 1, ...vals);
      let streak = 0;
      for (let k = vals.length - 1; k >= 0; k--) { if (vals[k] >= (data.goal.daily || 1)) streak++; else if (k !== vals.length - 1) break; }
      const chart = P.h(`<div class="chart" role="img" aria-label="Words written over the last 14 days">${days.map((d, k) => `<div class="col ${vals[k] ? '' : 'zero'} ${k === 13 ? 'today' : ''}" title="${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}: ${P.fmt(vals[k])} words"><i style="height:${Math.max(2, vals[k] / max * 64)}px"></i><span>${'SMTWTFS'[d.getDay()]}</span></div>`).join('')}</div>`);
      inspector.append(P.h(`<div class="ins-h">Last 14 days${streak ? ` · ${streak}-day streak` : ''}</div>`), chart);
      inspector.append(P.h('<div class="ins-h">Chapters</div>'));
      const maxW = Math.max(1, ...data.items.map(i => i.words || 0));
      const bars = P.h('<div class="chap-bars"></div>');
      for (const it of data.items.filter(i => i.kind === 'chapter')) bars.appendChild(P.h(`<div class="r"><span class="n">${P.esc(it.title || 'Untitled chapter')}</span><span class="c">${P.fmt(it.words || 0)}</span><div class="bar"><i style="width:${(it.words || 0) / maxW * 100}%"></i></div></div>`));
      inspector.append(bars);
    }

    // ---------- toolbar ----------
    let tbRaf = 0;
    const scheduleToolbar = () => { if (!tbRaf) tbRaf = requestAnimationFrame(() => { tbRaf = 0; updateToolbar(); }); };
    const tb = buildToolbar();
    function buildToolbar() {
      const t = toolbarEl;
      t.innerHTML = '';
      const ref = {};
      const chain = () => editor.chain().focus();
      const btn = (key, inner, label, fn, cls = '') => { const b = P.h(`<button class="tb ${cls}" aria-label="${label}" title="${label}" aria-pressed="false">${inner}</button>`); b.onmousedown = (e) => e.preventDefault(); b.onclick = fn; t.appendChild(b); ref[key] = b; return b; };
      const sep = () => t.appendChild(P.h('<span class="tb-sep"></span>'));
      btn('undo', P.icon('undo'), 'Undo', () => chain().undo().run());
      btn('redo', P.icon('redo'), 'Redo', () => chain().redo().run());
      sep();
      const style = P.h(`<select class="tb-select style" aria-label="Paragraph style"><option value="p">Body</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="h4">Heading 4</option><option value="quote">Quotation</option></select>`);
      style.onchange = () => {
        const v = style.value, c = chain();
        if (editor.isActive('blockquote') && v !== 'quote') c.lift('blockquote');
        if (v === 'p') c.setParagraph(); else if (v === 'quote') { c.setParagraph(); if (!editor.isActive('blockquote')) c.setBlockquote(); } else c.setHeading({ level: +v[1] });
        c.run();
      };
      t.appendChild(style); ref.style = style;
      const font = P.h(`<select class="tb-select font" aria-label="Font"><option value="">Document font</option>${P.FONTS.map(f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('')}</select>`);
      font.onchange = () => { font.value ? chain().setFontFamily(font.value).run() : chain().unsetFontFamily().run(); };
      t.appendChild(font); ref.font = font;
      const size = P.h(`<select class="tb-select size" aria-label="Font size"><option value="">${data.page.fontSize}</option>${P.SIZES.map(s => `<option value="${s}">${s}</option>`).join('')}</select>`);
      size.onchange = () => { size.value ? chain().setFontSize(size.value + 'pt').run() : chain().unsetFontSize().run(); };
      t.appendChild(size); ref.size = size;
      sep();
      btn('bold', 'B', 'Bold (⌘B)', () => chain().toggleBold().run(), 'txt b');
      btn('italic', 'I', 'Italic (⌘I)', () => chain().toggleItalic().run(), 'txt it');
      btn('underline', 'U', 'Underline (⌘U)', () => chain().toggleUnderline().run(), 'txt u');
      btn('strike', 'S', 'Strikethrough', () => chain().toggleStrike().run(), 'txt st');
      const colors = ['#26251F', '#6B6960', '#B3261E', '#C25E00', '#A87B00', '#2E7D32', '#00796B', '#1565C0', '#4527A0', '#8E24AA', '#AD1457', '#5D4037'];
      const hls = ['#FFF0A0', '#FFD8A8', '#FFC9C9', '#D3F9D8', '#C5F6FA', '#D0EBFF', '#E5DBFF', '#F3D9FA', '#E9ECEF'];
      const colorB = btn('color', `<span class="tb-color" style="display:inline-grid">${P.icon('textColor')}<span class="bar"></span></span>`, 'Text colour', () => {
        const grid = P.h(`<div class="color-grid"><button class="none" aria-label="Automatic colour"></button>${colors.map(c => `<button style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>`);
        grid.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; b.dataset.c ? chain().setColor(b.dataset.c).run() : chain().unsetColor().run(); P.closeMenu(); };
        P.menu(colorB, [{ header: 'Text colour' }, { el: grid }]);
      });
      const hlB = btn('highlight', P.icon('marker'), 'Highlight', () => {
        const grid = P.h(`<div class="color-grid"><button class="none" aria-label="No highlight"></button>${hls.map(c => `<button style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>`);
        grid.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; b.dataset.c ? chain().setHighlight({ color: b.dataset.c }).run() : chain().unsetHighlight().run(); P.closeMenu(); };
        P.menu(hlB, [{ header: 'Highlight' }, { el: grid }]);
      });
      sep();
      btn('left', P.icon('alignLeft'), 'Align left', () => chain().setTextAlign('left').run());
      btn('center', P.icon('alignCenter'), 'Align centre', () => chain().setTextAlign('center').run());
      btn('right', P.icon('alignRight'), 'Align right', () => chain().setTextAlign('right').run());
      btn('justify', P.icon('alignJustify'), 'Justify', () => chain().setTextAlign('justify').run());
      sep();
      btn('bullets', P.icon('bullets'), 'Bulleted list', () => chain().toggleBulletList().run());
      btn('numbers', P.icon('numbers'), 'Numbered list', () => chain().toggleOrderedList().run());
      btn('outdent', P.icon('outdent'), 'Decrease indent', () => { editor.isActive('listItem') ? chain().liftListItem('listItem').run() : chain().changeIndent(-0.5).run(); });
      btn('indent', P.icon('indent'), 'Increase indent', () => { editor.isActive('listItem') ? chain().sinkListItem('listItem').run() : chain().changeIndent(0.5).run(); });
      const spB = btn('spacing', P.icon('spacing'), 'Line and paragraph spacing', () => {
        const a = editor.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph');
        const opt = (label, cur, val, attr) => ({ label, checked: String(cur ?? '') === String(val ?? ''), onClick: () => chain().setParagraphFormat({ [attr]: val }).run() });
        P.menu(spB, [
          { header: 'Line spacing' },
          opt(`Document default (${data.page.lineHeight})`, a.lineHeight, null, 'lineHeight'),
          opt('Single', a.lineHeight, '1', 'lineHeight'), opt('1.15', a.lineHeight, '1.15', 'lineHeight'), opt('1.5', a.lineHeight, '1.5', 'lineHeight'), opt('Double', a.lineHeight, '2', 'lineHeight'),
          { sep: true }, { header: 'Space after paragraph' },
          opt(`Document default (${data.page.paraAfter} pt)`, a.spaceAfter, null, 'spaceAfter'), opt('None', a.spaceAfter, 0, 'spaceAfter'), opt('6 pt', a.spaceAfter, 6, 'spaceAfter'), opt('12 pt', a.spaceAfter, 12, 'spaceAfter'), opt('18 pt', a.spaceAfter, 18, 'spaceAfter'),
          { sep: true }, { header: 'Space before paragraph' },
          opt('None', a.spaceBefore, null, 'spaceBefore'), opt('12 pt', a.spaceBefore, 12, 'spaceBefore'), opt('24 pt', a.spaceBefore, 24, 'spaceBefore'),
          { sep: true }, { header: 'First-line indent' },
          opt(`Document default (${data.page.firstLineIndent || 0} in)`, a.firstLine, null, 'firstLine'), opt('None', a.firstLine, 0, 'firstLine'), opt('0.25 in', a.firstLine, 0.25, 'firstLine'), opt('0.5 in', a.firstLine, 0.5, 'firstLine'),
        ]);
      });
      sep();
      const insB = btn('insert', `${P.icon('plus')}`, 'Insert', () => insertMenu(insB));
      btn('link', P.icon('link'), 'Link (⌘K)', () => linkDialog());
      const ctx = P.h('<span class="tb-ctx hidden"></span>'); t.appendChild(ctx); ref.ctx = ctx;
      return ref;
    }
    function insertMenu(anchor) {
      const chain = () => editor.chain().focus();
      P.menu(anchor, [
        { label: 'Table', icon: 'table', onClick: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
        { label: 'Image…', icon: 'image', onClick: insertImage },
        { label: 'Link…', icon: 'link', sc: '⌘K', onClick: linkDialog },
        { sep: true },
        { label: 'Page break', icon: 'pageBreak', sc: '⌘↩', onClick: () => chain().insertPageBreak().run() },
        { label: 'Section break', icon: 'pageBreak', onClick: () => chain().insertSectionBreak().run() },
        { label: 'Divider', icon: 'divider', onClick: () => chain().setHorizontalRule().run() },
      ]);
    }
    async function insertImage() {
      const [p] = await Q.files.pick('image');
      if (!p) return;
      const src = await Q.files.readImage(p);
      editor.chain().focus().setImage({ src }).run();
    }
    async function linkDialog() {
      const prev = editor.getAttributes('link').href || '';
      const body = P.h(`<div><label class="field"><span class="field-label">Web address</span><input class="input" placeholder="https://" value="${P.esc(prev)}"></label></div>`);
      const input = body.querySelector('input');
      P.dialog({
        title: prev ? 'Edit link' : 'Add link', body,
        actions: [
          ...(prev ? [{ label: 'Remove link', kind: 'danger', left: true, onClick: () => editor.chain().focus().extendMarkRange('link').unsetLink().run() }] : []),
          { label: 'Cancel' },
          { label: 'Apply', kind: 'primary', default: true, onClick: () => {
            let url = input.value.trim();
            if (!url) { input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); return false; }
            if (!/^[a-z]+:/i.test(url)) url = 'https://' + url;
            const { empty } = editor.state.selection;
            if (empty && !prev) editor.chain().focus().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
            else editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
          } },
        ],
      });
    }
    function updateToolbar() {
      if (!editor) return;
      const e = editor;
      const set = (k, on) => tb[k] && tb[k].setAttribute('aria-pressed', String(!!on));
      set('bold', e.isActive('bold')); set('italic', e.isActive('italic')); set('underline', e.isActive('underline')); set('strike', e.isActive('strike'));
      const align = e.isActive({ textAlign: 'center' }) ? 'center' : e.isActive({ textAlign: 'right' }) ? 'right' : e.isActive({ textAlign: 'justify' }) ? 'justify' : 'left';
      for (const a of ['left', 'center', 'right', 'justify']) set(a, align === a);
      set('bullets', e.isActive('bulletList')); set('numbers', e.isActive('orderedList')); set('link', e.isActive('link'));
      tb.undo.disabled = !e.can().undo(); tb.redo.disabled = !e.can().redo();
      tb.undo.style.opacity = tb.undo.disabled ? .35 : 1; tb.redo.style.opacity = tb.redo.disabled ? .35 : 1;
      let sv = 'p';
      for (const l of [1, 2, 3, 4]) if (e.isActive('heading', { level: l })) sv = 'h' + l;
      if (e.isActive('blockquote')) sv = 'quote';
      tb.style.value = sv;
      const ts = e.getAttributes('textStyle');
      const ff = (ts.fontFamily || '').replace(/["']/g, '').split(',')[0].trim();
      if (ff && !P.FONTS.includes(ff) && !tb.font.querySelector(`option[value="${CSS.escape(ff)}"]`)) tb.font.appendChild(P.h(`<option value="${P.esc(ff)}">${P.esc(ff)}</option>`));
      tb.font.value = ff;
      const fs = ts.fontSize ? String(Math.round(parseFloat(ts.fontSize) * (/px/.test(ts.fontSize) ? 0.75 : 1) * 2) / 2) : '';
      if (fs && !tb.size.querySelector(`option[value="${fs}"]`)) tb.size.appendChild(P.h(`<option value="${fs}">${fs}</option>`));
      tb.size.value = fs;
      tb.size.options[0].textContent = String(data.page.fontSize);
      tb.color.querySelector('.bar').style.background = ts.color || 'var(--label)';
      // contextual tools
      const ctx = tb.ctx;
      const sel = e.state.selection;
      const imgSel = sel.node && sel.node.type.name === 'image';
      const inTable = e.isActive('table');
      const key = imgSel ? 'img' : inTable ? 'table' : '';
      if (ctx.dataset.key !== key) {
        ctx.dataset.key = key; ctx.innerHTML = ''; ctx.classList.toggle('hidden', !key);
        if (imgSel) {
          const cw = P.pageDims(data.page).w - P.pageDims(data.page).ml - P.pageDims(data.page).mr;
          ctx.appendChild(P.h('<span style="font-size:12.5px;color:var(--label-2);padding:0 6px">Image</span>'));
          for (const [lbl, f] of [['S', .25], ['M', .5], ['L', .75], ['Full', 1]]) {
            const b = P.h(`<button class="tb menu" aria-label="Image width ${Math.round(f * 100)}%">${lbl}</button>`);
            b.onmousedown = (ev) => ev.preventDefault();
            b.onclick = () => e.chain().focus().updateAttributes('image', { width: Math.round(cw * f) }).run();
            ctx.appendChild(b);
          }
        }
        if (inTable) {
          const b = P.h(`<button class="tb menu">${P.icon('table')}Table<svg class="i chev" viewBox="0 0 24 24">${'<path d="M6 9l6 6 6-6"/>'}</svg></button>`);
          b.onmousedown = (ev) => ev.preventDefault();
          b.onclick = () => {
            const c = () => editor.chain().focus();
            P.menu(b, [
              { label: 'Insert row above', onClick: () => c().addRowBefore().run() }, { label: 'Insert row below', onClick: () => c().addRowAfter().run() },
              { label: 'Insert column left', onClick: () => c().addColumnBefore().run() }, { label: 'Insert column right', onClick: () => c().addColumnAfter().run() },
              { sep: true },
              { label: 'Header row', checked: editor.isActive('tableHeader'), onClick: () => c().toggleHeaderRow().run() },
              { label: 'Merge or split cells', onClick: () => c().mergeOrSplit().run() },
              { sep: true },
              { label: 'Delete row', onClick: () => c().deleteRow().run() }, { label: 'Delete column', onClick: () => c().deleteColumn().run() },
              { label: 'Delete table', danger: true, onClick: () => c().deleteTable().run() },
            ]);
          };
          ctx.appendChild(b);
        }
      }
    }

    // ---------- find & replace ----------
    const findState = { open: false, q: '', cs: false };
    let findEl = null;
    function openFind() {
      if (findEl) { findEl.querySelector('input').select(); return; }
      findState.open = true;
      const sel = editor.state.selection;
      const pre = sel.empty ? findState.q : editor.state.doc.textBetween(sel.from, sel.to, ' ').slice(0, 80);
      findEl = P.h(`<div class="findbar-wrap"><div class="findbar sq" role="search">
        <div class="row"><input class="input compact" placeholder="Find" aria-label="Find" value="${P.esc(pre)}"><span class="count">No results</span><button class="icon-btn small" data-f="prev" aria-label="Previous match">${P.icon('chevLeft', 's16')}</button><button class="icon-btn small" data-f="next" aria-label="Next match">${P.icon('chevRight', 's16')}</button><button class="icon-btn small" data-f="close" aria-label="Close find">${P.icon('x', 's16')}</button></div>
        <div class="row"><input class="input compact" placeholder="Replace with" aria-label="Replace with"><button class="btn small fill" data-f="one">Replace</button><button class="btn small fill" data-f="all">All</button></div>
        <label class="opt"><input type="checkbox" ${findState.cs ? 'checked' : ''}> Match case</label></div></div>`);
      body.appendChild(findEl);
      const [q, r, cs] = findEl.querySelectorAll('input');
      const count = findEl.querySelector('.count');
      const sync = () => {
        const s = editor.storage.findReplace;
        count.textContent = !findState.q ? '' : s.matches.length ? `${s.current + 1} of ${s.matches.length}` : 'No results';
      };
      const run = () => { findState.q = q.value; findState.cs = cs.checked; editor.commands.setFind(findState.q, findState.cs); sync(); if (editor.storage.findReplace.matches.length) { editor.commands.findStep(0); sync(); } };
      q.oninput = run; cs.onchange = run;
      q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); editor.commands.findStep(e.shiftKey ? -1 : 1); sync(); } if (e.key === 'Escape') closeFind(); };
      r.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); editor.commands.replaceCurrent(r.value); sync(); } if (e.key === 'Escape') closeFind(); };
      findEl.querySelector('[data-f=prev]').onclick = () => { editor.commands.findStep(-1); sync(); };
      findEl.querySelector('[data-f=next]').onclick = () => { editor.commands.findStep(1); sync(); };
      findEl.querySelector('[data-f=close]').onclick = closeFind;
      findEl.querySelector('[data-f=one]').onclick = () => { editor.commands.replaceCurrent(r.value); sync(); };
      findEl.querySelector('[data-f=all]').onclick = () => { const n = editor.storage.findReplace.matches.length; editor.commands.replaceAll(r.value); sync(); if (n) P.toast(`Replaced ${n} ${n === 1 ? 'match' : 'matches'}`, { action: 'Undo', onAction: () => { editor.commands.undo(); sync(); } }); };
      findEl._sync = sync;
      q.focus(); q.select();
      if (pre) run();
    }
    function closeFind() {
      if (!findEl) return;
      findState.open = false;
      findEl.remove(); findEl = null;
      editor.commands.setFind('', false);
      editor.commands.focus();
    }

    // ---------- title ----------
    const setTitleField = () => { titleInput.value = isBook ? (cur().title || '') : (data.title || ''); titleInput.placeholder = isBook ? 'Chapter title' : 'Untitled document'; };
    setTitleField();
    titleInput.oninput = () => {
      if (isBook) { cur().title = titleInput.value; P.renderSidebar(); } else data.title = titleInput.value;
      changed();
    };
    titleInput.onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); editor.commands.focus(); } };

    // ---------- focus mode ----------
    let hudTimer = 0;
    function hud() { const el = root.querySelector('[data-hud]'); if (el) el.textContent = `${P.fmt(isBook ? bookTotal() : stats.words)} words${isBook ? ` · today ${P.fmt(Math.max(0, (data.history[P.today()] || 0) + (bookTotal() - lastSavedTotal)))} / ${P.fmt(data.goal.daily)}` : ''}`; }
    const onMove = (e) => { if (e.clientY < 80) { appEl.classList.add('hud'); clearTimeout(hudTimer); hudTimer = setTimeout(() => appEl.classList.remove('hud'), 1600); } };
    function enterFocus() { appEl.classList.add('focus'); hud(); Q.app.fullscreen(true); document.addEventListener('mousemove', onMove); editor.commands.focus(); P.toast('Focus mode · press Esc to leave', { duration: 2200 }); }
    function exitFocus(fromWindow) { if (!appEl.classList.contains('focus')) return; appEl.classList.remove('focus', 'hud'); document.removeEventListener('mousemove', onMove); if (!fromWindow) Q.app.fullscreen(false); }
    root.querySelector('[data-a=exit-focus]').onclick = () => exitFocus();

    // ---------- top bar actions ----------
    root.querySelector('.back').onclick = () => P.go({ screen: 'home', filter: view.from || 'home' });
    root.querySelector('[data-a=find]').onclick = () => openFind();
    root.querySelector('[data-a=setup]').onclick = () => pageSetup();
    root.querySelector('[data-a=focus]').onclick = () => enterFocus();
    root.querySelector('[data-a=inspector]').onclick = () => toggleInspector();
    root.querySelector('[data-a=export]').onclick = () => doExport();
    function toggleInspector() {
      showInspector = !showInspector;
      localStorage.setItem('quill-inspector', showInspector ? '1' : '0');
      body.classList.toggle('no-inspector', !showInspector);
      root.querySelector('[data-a=inspector]').setAttribute('aria-pressed', String(showInspector));
    }
    function pageSetup() {
      P.pageSetupDialog(data.page, (p) => {
        data.page = p; applyPage(); editor.setPage(p); changed(); updateToolbar();
      });
    }
    function compiledJSON(opts = {}) {
      snapshot();
      if (!isBook) return data.content;
      const content = [];
      if (opts.titlePage) {
        content.push({ type: 'heading', attrs: { level: 1, textAlign: 'center', spaceBefore: 160 }, content: [{ type: 'text', text: data.title || 'Untitled' }] });
        if (data.author) content.push({ type: 'paragraph', attrs: { textAlign: 'center', firstLine: 0 }, content: [{ type: 'text', text: data.author }] });
        content.push({ type: 'pageBreak' });
      }
      data.items.forEach((it, k) => {
        if (it.kind === 'part') {
          if (content.length && content[content.length - 1].type !== 'pageBreak') content.push({ type: 'pageBreak' });
          content.push({ type: 'heading', attrs: { level: 1, textAlign: 'center', spaceBefore: 160 }, content: [{ type: 'text', text: it.title || 'Part' }] });
          content.push({ type: 'pageBreak' });
          return;
        }
        if (opts.newPage !== false && content.length && content[content.length - 1].type !== 'pageBreak') content.push({ type: 'pageBreak' });
        if (it.title) content.push({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: it.title }] });
        const c = (it.content && it.content.content) || [];
        content.push(...c.filter(n => !(n.type === 'paragraph' && !n.content) || c.length > 1));
      });
      return { type: 'doc', content };
    }
    function doExport() {
      P.exportDialog({
        title: isBook ? data.title : (data.title || 'Untitled document'),
        isBook,
        run: async ({ format, filename, titlePage, newPage }) => {
          await save();
          const json = compiledJSON({ titlePage, newPage });
          const payload = { format, filename, json, page: data.page, title: isBook ? data.title : data.title };
          if (format === 'pdf') payload.html = P.jsonToHTML(json);
          return Q.exporter.save(payload);
        },
      });
    }

    // ---------- book structure (sidebar) ----------
    function switchChapter(id) {
      if (id === data.current) return;
      computeStats(); snapshot();
      if (dirty) save();
      data.current = id;
      setTitleField(); mount(cur().content); changed();
      P.renderSidebar();
      canvas.scrollTop = 0;
      editor.commands.focus('start');
    }
    function addItem(kind, afterId) {
      const n = data.items.filter(i => i.kind === kind).length + 1;
      const it = kind === 'part' ? { id: P.uid(), kind: 'part', title: `Part ${n}` } : { id: P.uid(), kind: 'chapter', title: `Chapter ${n}`, content: { type: 'doc', content: [{ type: 'paragraph' }] }, words: 0 };
      const idx = afterId ? data.items.findIndex(i => i.id === afterId) + 1 : data.items.length;
      const list = document.querySelector('.bk-list');
      const apply = () => { data.items.splice(idx, 0, it); P.renderSidebar(); };
      list ? P.flip(list, apply) : apply();
      changed();
      if (kind === 'chapter') switchChapter(it.id);
      setTimeout(() => startRename(it.id), 60);
    }
    function removeItem(it) {
      const chapters = data.items.filter(i => i.kind === 'chapter');
      if (it.kind === 'chapter' && chapters.length === 1) { P.toast('A book needs at least one chapter.'); return; }
      if (it.id === data.current) { snapshot(); }
      const idx = data.items.indexOf(it);
      const list = document.querySelector('.bk-list');
      const row = list && list.querySelector(`[data-key="${it.id}"]`);
      const apply = () => {
        data.items.splice(idx, 1);
        if (it.id === data.current) { data.current = (data.items.slice(idx).find(i => i.kind === 'chapter') || data.items.filter(i => i.kind === 'chapter').pop()).id; setTitleField(); mount(cur().content); }
        P.renderSidebar(); changed();
      };
      if (row && !P.reduced()) { row.classList.add('leaving'); setTimeout(() => P.flip(document.querySelector('.bk-list'), apply), 180); } else apply();
      P.toast(`Deleted “${it.title || 'Untitled'}”`, { action: 'Undo', onAction: () => { data.items.splice(idx, 0, it); P.renderSidebar(); changed(); } });
    }
    function startRename(id) {
      const row = document.querySelector(`.bk-row[data-key="${id}"]`);
      const it = data.items.find(i => i.id === id);
      if (!row || !it) return;
      const lbl = row.querySelector('.lbl');
      const input = P.h(`<input class="rename" value="${P.esc(it.title)}" aria-label="Title">`);
      lbl.replaceWith(input); input.focus(); input.select();
      let finished = false;
      const done = (ok) => {
        if (finished) return; finished = true;
        if (ok) { it.title = input.value.trim() || it.title; if (it.id === data.current) setTitleField(); changed(); }
        input.blur(); P.renderSidebar();
      };
      input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
      input.onblur = () => done(true);
      input.onclick = (e) => e.stopPropagation();
    }
    function renderBookSidebar() {
      const sb = document.getElementById('sidebar');
      const total = bookTotal();
      const pct = data.goal.total ? Math.min(100, Math.round(total / data.goal.total * 100)) : 0;
      sb.innerHTML = '';
      sb.style.setProperty('--tc', data.color || tc);
      sb.appendChild(P.h(`<div class="sb-top drag"><button class="icon-btn small" data-act="collapse" aria-label="Hide sidebar">${P.icon('sidebar', 's16')}</button></div>`));
      sb.querySelector('[data-act=collapse]').onclick = () => P.toggleSidebar(false);
      const sc = P.h('<div class="sb-scroll"></div>');
      const head = P.h(`<div class="bk-head"><div class="bk-title" title="Double-click to rename">${P.esc(data.title)}</div><div class="bk-meta">${P.fmt(total)} of ${P.fmt(data.goal.total)} words · ${pct}%</div><div class="bar"><i style="width:${pct}%"></i></div></div>`);
      head.querySelector('.bk-title').ondblclick = async () => {
        const v = await P.prompt({ title: 'Book details', label: 'Title', value: data.title, okLabel: 'Save' });
        if (v) { data.title = v; changed(); P.renderSidebar(); }
      };
      sc.appendChild(head);
      sc.appendChild(P.h('<div class="sb-h"><span>Manuscript</span></div>'));
      const list = P.h('<ul class="bk-list" role="list"></ul>');
      let inPart = false;
      for (const it of data.items) {
        if (it.kind === 'part') inPart = true;
        const row = P.h(`<li class="bk-row ${it.kind} ${it.kind === 'chapter' && inPart ? 'in-part' : ''} ${it.id === data.current ? 'active' : ''}" data-key="${it.id}" draggable="true" tabindex="0" role="button" aria-label="${P.esc((it.kind === 'part' ? 'Part: ' : '') + (it.title || 'Untitled'))}">
          <span class="grip" aria-hidden="true">${P.icon('grip')}</span><span class="lbl">${P.esc(it.title || 'Untitled')}</span>${it.kind === 'chapter' ? `<span class="cnt">${P.fmt(it.words || 0)}</span>` : ''}<button class="icon-btn more" aria-label="More actions" aria-haspopup="menu">${P.icon('more', 's16')}</button></li>`);
        row.onclick = () => it.kind === 'chapter' ? switchChapter(it.id) : startRename(it.id);
        row.onkeydown = (e) => { if (e.key === 'Enter') row.click(); };
        row.ondblclick = (e) => { e.preventDefault(); startRename(it.id); };
        const more = row.querySelector('.more');
        more.onclick = (e) => {
          e.stopPropagation();
          P.menu(more, [
            { label: 'Rename', icon: 'pencil', onClick: () => startRename(it.id) },
            ...(it.kind === 'chapter' ? [{ label: 'Duplicate', icon: 'copy', onClick: () => { const c = JSON.parse(JSON.stringify(it)); c.id = P.uid(); c.title += ' copy'; data.items.splice(data.items.indexOf(it) + 1, 0, c); changed(); P.renderSidebar(); } }] : []),
            { label: 'Add chapter below', icon: 'plus', onClick: () => addItem('chapter', it.id) },
            { sep: true },
            { label: 'Delete', icon: 'trash', danger: true, onClick: () => removeItem(it) },
          ], { align: 'right' });
        };
        // drag to reorder
        row.ondragstart = (e) => { e.dataTransfer.setData('quill/chapter', it.id); e.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging'); };
        row.ondragend = () => { row.classList.remove('dragging'); list.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); };
        row.ondragover = (e) => {
          if (!e.dataTransfer.types.includes('quill/chapter')) return;
          e.preventDefault();
          const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
          list.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
          row.classList.add(after ? 'drop-after' : 'drop-before');
        };
        row.ondrop = (e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData('quill/chapter');
          const after = row.classList.contains('drop-after');
          row.classList.remove('drop-before', 'drop-after');
          if (!id || id === it.id) return;
          const from = data.items.findIndex(i => i.id === id);
          const moving = data.items[from];
          P.flip(list, () => {
            data.items.splice(from, 1);
            let to = data.items.findIndex(i => i.id === it.id) + (after ? 1 : 0);
            data.items.splice(to, 0, moving);
            renderBookSidebar();
          });
          changed();
        };
        list.appendChild(row);
      }
      sc.appendChild(list);
      const add = P.h(`<div class="bk-add"><button class="btn small">${P.icon('plus')}Chapter</button><button class="btn small">${P.icon('plus')}Part</button></div>`);
      const [ac, ap] = add.querySelectorAll('button');
      ac.onclick = () => addItem('chapter', data.current);
      ap.onclick = () => addItem('part');
      sc.appendChild(add);
      sb.appendChild(sc);
    }
    if (isBook) P.bookSidebar = renderBookSidebar;

    // ---------- controller ----------
    const ctl = {
      editor: null,
      flush: async () => { clearTimeout(saveTimer); if (dirty) { saving = false; await save(); } },
      flushSync,
      exitFocus,
      // used by the automated test-suite: same code path as the Export dialog, minus the save panel
      exportTo: async (format, path, opts = {}) => {
        await save();
        const json = compiledJSON({ titlePage: opts.titlePage, newPage: opts.newPage });
        const payload = { format, path, filename: 'x', json, page: data.page, title: data.title };
        if (format === 'pdf') payload.html = P.jsonToHTML(json);
        return Q.exporter.save(payload);
      },
      get data() { return data; },
      get stats() { return stats; },
      get pages() { return totalPages; },
      switchChapter: (id) => switchChapter(id),
      addItem: (k, after) => addItem(k, after),
      onEscape: () => { if (appEl.classList.contains('focus')) exitFocus(); else if (findEl) closeFind(); },
      destroy: () => {
        clearInterval(statusTick); clearTimeout(saveTimer); clearTimeout(recTimer);
        exitFocus(); if (editor) editor.destroy(); P.bookSidebar = null;
        document.getElementById('sidebar').style.removeProperty('--tc');
      },
      onMenu: (cmd) => {
        const a = document.activeElement;
        const inField = a && /INPUT|TEXTAREA/.test(a.tagName);
        const c = () => editor.chain().focus();
        switch (cmd) {
          case 'undo': inField ? document.execCommand('undo') : c().undo().run(); return true;
          case 'redo': inField ? document.execCommand('redo') : c().redo().run(); return true;
          case 'find': openFind(); return true;
          case 'find-next': if (!findEl) openFind(); else { editor.commands.findStep(1); findEl._sync(); } return true;
          case 'find-prev': if (findEl) { editor.commands.findStep(-1); findEl._sync(); } return true;
          case 'export': doExport(); return true;
          case 'page-setup': pageSetup(); return true;
          case 'page-break': c().insertPageBreak().run(); return true;
          case 'section-break': c().insertSectionBreak().run(); return true;
          case 'table': c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); return true;
          case 'image': insertImage(); return true;
          case 'divider': c().setHorizontalRule().run(); return true;
          case 'focus': appEl.classList.contains('focus') ? exitFocus() : enterFocus(); return true;
          case 'inspector': toggleInspector(); return true;
        }
        return false;
      },
    };
    mount(chapterContent());
    editor.view.dom.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); linkDialog(); } });

    if (res.recovery) {
      dirty = true; changed();
      P.toast(`Recovered unsaved changes from ${P.timeAgo(res.recovery.savedAt)}`, {
        action: 'Use last saved', duration: 8000,
        onAction: () => {
          data = savedVersion; data.page = P.normalizePage(data.page);
          if (isBook && !data.items.find(i => i.id === data.current)) data.current = data.items.find(i => i.kind === 'chapter').id;
          applyPage(); setTitleField(); mount(chapterContent()); Q.lib.clearRecovery(meta.id); dirty = false; setStatus('saved'); P.renderSidebar();
        },
      });
    }
    if (view.focusTitle && !isBook) { titleInput.focus(); titleInput.select(); }
    else editor.commands.focus('start');
    setStatus('saved');
    return ctl;
  };
})(window.P);
