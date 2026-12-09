// PDF viewer: read, select text, annotate (notes + highlights), export annotated copy,
// or convert the text into an editable Quill document.
window.P = window.P || {};
(function (P) {
  const Q = window.quill;
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

  P.pdfToJSON = async (pdf) => {
    const content = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const tc = await page.getTextContent();
      const items = tc.items.filter(i => i.str !== undefined).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], h: Math.abs(i.transform[3]) || i.height || 10, w: i.width, eol: i.hasEOL }));
      // group into lines
      items.sort((a, b) => (Math.abs(b.y - a.y) > Math.min(a.h, b.h) * 0.4 ? b.y - a.y : a.x - b.x));
      const lines = [];
      for (const it of items) {
        const L = lines[lines.length - 1];
        if (L && Math.abs(L.y - it.y) <= Math.max(2, it.h * 0.4)) {
          const gap = it.x - (L.end || it.x);
          L.text += (gap > it.h * 0.15 && !/\s$/.test(L.text) && !/^\s/.test(it.s) ? ' ' : '') + it.s;
          L.end = it.x + (it.w || 0); L.h = Math.max(L.h, it.h);
        } else lines.push({ y: it.y, h: it.h, x: it.x, text: it.s, end: it.x + (it.w || 0) });
      }
      const real = lines.filter(l => l.text.trim());
      if (!real.length) { if (n < pdf.numPages) content.push({ type: 'pageBreak' }); continue; }
      const hs = real.map(l => l.h).sort((a, b) => a - b);
      const body = hs[Math.floor(hs.length / 2)] || 10;
      const gaps = [];
      for (let k = 1; k < real.length; k++) gaps.push(real[k - 1].y - real[k].y);
      const sorted = [...gaps].filter(g => g > 0).sort((a, b) => a - b);
      const lineGap = sorted[Math.floor(sorted.length / 3)] || body * 1.2;
      let para = null;
      const flush = () => { if (para && para.text.trim()) content.push(para.level ? { type: 'heading', attrs: { level: para.level }, content: [{ type: 'text', text: para.text.trim() }] } : { type: 'paragraph', content: [{ type: 'text', text: para.text.trim() }] }); para = null; };
      real.forEach((l, k) => {
        const level = l.h >= body * 1.8 ? 1 : l.h >= body * 1.3 ? 2 : 0;
        const gap = k ? real[k - 1].y - l.y : 0;
        const newPara = !para || level !== para.level || gap > lineGap * 1.45 || level > 0 && gap > lineGap * 1.1;
        if (newPara) { flush(); para = { level, text: l.text }; }
        else {
          const next = l.text.trim();
          if (/[a-z]-$/.test(para.text) && /^[a-z]/.test(next)) para.text = para.text.slice(0, -1) + next;
          else para.text = para.text.replace(/\s+$/, '') + ' ' + next;
        }
      });
      flush();
      if (n < pdf.numPages) content.push({ type: 'pageBreak' });
    }
    if (!content.length) content.push({ type: 'paragraph' });
    return { type: 'doc', content };
  };

  P.openPdf = async (res) => {
    const meta = res.meta, data = res.data;
    data.annotations = data.annotations || [];
    let tool = 'select', zoom = parseFloat(localStorage.getItem('quill-pdf-zoom') || '1.1');
    const root = P.h(`<div class="screen pdfv">
      <div class="topbar drag">
        <button class="back" aria-label="Back to library">${P.icon('chevLeft')}<span>Library</span></button>
        <input class="title-input" aria-label="Document title" value="${P.esc(data.title)}">
        <span class="save-state"><span class="d"></span><span class="t">Saved</span></span>
        <span class="spacer"></span>
        <span data-slot="tools"></span>
        <button class="icon-btn" data-a="out" aria-label="Zoom out">${P.icon('zoomOut')}</button><span class="pdf-zoom"></span><button class="icon-btn" data-a="in" aria-label="Zoom in">${P.icon('zoomIn')}</button>
        <span data-slot="theme"></span>
        <button class="btn fill" data-a="convert">${P.icon('edit')}Convert to editable</button>
        <button class="btn primary" data-a="export">${P.icon('share')}Export PDF</button>
      </div>
      <div class="pdf-info"><div class="banner sq">${P.icon('pdf')}<span class="grow"><b>PDF mode.</b> You can read, select and copy text, and add notes and highlights on top. PDF text can’t be rewritten in place. To edit the wording, convert it to an editable document (the text comes across; the exact layout does not).</span></div></div>
      <div class="pdf-canvas" tabindex="-1"><div class="pages"></div></div>
    </div>`);
    root.querySelector('[data-slot=theme]').replaceWith(P.themeButton());
    const toolSeg = P.seg([['select', 'Select'], ['note', 'Note'], ['highlight', 'Highlight']], tool, (v) => { tool = v; root.classList.remove('tool-note', 'tool-highlight'); if (v !== 'select') root.classList.add('tool-' + v); });
    root.querySelector('[data-slot=tools]').replaceWith(toolSeg);
    const pagesEl = root.querySelector('.pages');
    const scroller = root.querySelector('.pdf-canvas');
    const saveState = root.querySelector('.save-state');
    const titleInput = root.querySelector('.title-input');
    document.getElementById('main').appendChild(root);

    let pdf;
    try {
      const bytes = await Q.files.pdfData(meta.id);
      pdf = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    } catch (e) {
      pagesEl.appendChild(P.h(`<div class="empty sq sq-line" style="max-width:520px;margin:40px auto"><b>This PDF couldn’t be opened</b><span>${P.esc(e.message || 'It may be damaged or password-protected.')}</span></div>`));
      return { flush: async () => {}, flushSync() {}, destroy() {} };
    }

    // ---------- saving ----------
    let dirty = false, timer = 0;
    const setStatus = (t) => { saveState.classList.toggle('dirty', t !== 'Saved'); saveState.querySelector('.t').textContent = t; };
    const changed = () => { dirty = true; setStatus('Edited'); clearTimeout(timer); timer = setTimeout(save, 700); };
    async function save() { if (!dirty) return; dirty = false; data.title = titleInput.value.trim() || 'Untitled PDF'; await Q.lib.save(meta.id, data, { words: 0, countWords: false }); setStatus('Saved'); }
    titleInput.oninput = changed;
    titleInput.onkeydown = (e) => { if (e.key === 'Enter') titleInput.blur(); };

    // ---------- rendering ----------
    const pageViews = [];
    const renderToken = { v: 0 };
    async function build() {
      renderToken.v++;
      const token = renderToken.v;
      pagesEl.innerHTML = '';
      pageViews.length = 0;
      root.querySelector('.pdf-zoom').textContent = Math.round(zoom * 100) + '%';
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        if (token !== renderToken.v) return;
        const vp = page.getViewport({ scale: zoom * 96 / 72 });
        const el = P.h(`<div class="pdf-page" data-page="${n - 1}" style="width:${vp.width}px;height:${vp.height}px"><canvas></canvas><div class="textLayer"></div><div class="annots"></div></div>`);
        pagesEl.appendChild(el);
        pageViews.push({ n, page, vp, el, rendered: false });
        bindAnnots(el, n - 1, vp);
        paintAnnots(n - 1);
      }
      io.disconnect();
      pageViews.forEach(pv => io.observe(pv.el));
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { const pv = pageViews.find(p => p.el === e.target); if (pv && !pv.rendered) renderPage(pv); }
    }, { root: scroller, rootMargin: '600px 0px' });
    async function renderPage(pv) {
      pv.rendered = true;
      const dpr = window.devicePixelRatio || 1;
      const canvas = pv.el.querySelector('canvas');
      canvas.width = Math.floor(pv.vp.width * dpr); canvas.height = Math.floor(pv.vp.height * dpr);
      const ctx = canvas.getContext('2d');
      await pv.page.render({ canvasContext: ctx, viewport: pv.vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
      const tl = pv.el.querySelector('.textLayer');
      tl.style.setProperty('--scale-factor', pv.vp.scale);
      try { await pdfjsLib.renderTextLayer({ textContentSource: pv.page.streamTextContent(), container: tl, viewport: pv.vp, textDivs: [] }).promise; } catch (e) { console.warn(e); }
    }

    // ---------- annotations ----------
    let selected = null;
    const noteEls = new Map();
    function paintAnnots(pi) {
      const pv = pageViews[pi]; if (!pv) return;
      const layer = pv.el.querySelector('.annots');
      layer.innerHTML = '';
      const scale = pv.vp.scale;
      for (const a of data.annotations.filter(x => x.page === pi)) {
        if (a.kind === 'highlight') {
          const d = P.h(`<div class="annot-hl ${selected === a.id ? 'sel' : ''}" style="left:${a.x * 100}%;top:${a.y * 100}%;width:${a.w * 100}%;height:${a.h * 100}%" title="Highlight · click to select, Delete to remove"></div>`);
          d.onmousedown = (e) => { e.stopPropagation(); selected = a.id; paintAnnots(pi); };
          d.oncontextmenu = (e) => { e.preventDefault(); P.menu(d, [{ label: 'Remove highlight', icon: 'trash', danger: true, onClick: () => removeAnnot(a) }], { at: { x: e.clientX, y: e.clientY } }); };
          layer.appendChild(d);
        } else {
          const d = P.h(`<div class="annot-note" style="left:${a.x * 100}%;top:${a.y * 100}%;font-size:${11 * scale}px"><div class="t" contenteditable="true" spellcheck="true"></div><button class="x" aria-label="Delete note">${P.icon('x')}</button></div>`);
          const t = d.querySelector('.t');
          t.textContent = a.text || '';
          t.oninput = () => { a.text = t.innerText.replace(/\n$/, ''); changed(); };
          t.onblur = () => { if (!a.text || !a.text.trim()) removeAnnot(a, true); };
          d.onmousedown = (e) => e.stopPropagation();
          d.querySelector('.x').onclick = () => removeAnnot(a);
          layer.appendChild(d);
          noteEls.set(a.id, t);
        }
      }
    }
    function removeAnnot(a, silent) {
      const i = data.annotations.indexOf(a); if (i < 0) return;
      data.annotations.splice(i, 1); changed(); paintAnnots(a.page);
      if (!silent) P.toast(a.kind === 'note' ? 'Note deleted' : 'Highlight removed', { action: 'Undo', onAction: () => { data.annotations.splice(i, 0, a); changed(); paintAnnots(a.page); } });
    }
    function bindAnnots(el, pi) {
      const layer = el.querySelector('.annots');
      layer.onmousedown = (e) => {
        const r = layer.getBoundingClientRect();
        const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
        if (tool === 'note') {
          e.preventDefault();
          const a = { id: P.uid(), page: pi, kind: 'note', x: fx, y: fy, text: '' };
          data.annotations.push(a); paintAnnots(pi);
          const el = noteEls.get(a.id); if (el) el.focus();
          toolSeg.set('select'); tool = 'select'; root.classList.remove('tool-note');
        } else if (tool === 'highlight') {
          e.preventDefault();
          const a = { id: P.uid(), page: pi, kind: 'highlight', x: fx, y: fy, w: 0, h: 0 };
          const box = P.h('<div class="annot-hl"></div>'); layer.appendChild(box);
          const move = (ev) => {
            const cx = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), cy = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
            a.x = Math.min(fx, cx); a.y = Math.min(fy, cy); a.w = Math.abs(cx - fx); a.h = Math.abs(cy - fy);
            Object.assign(box.style, { left: a.x * 100 + '%', top: a.y * 100 + '%', width: a.w * 100 + '%', height: a.h * 100 + '%' });
          };
          const up = () => {
            document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
            if (a.w > 0.005 && a.h > 0.003) { data.annotations.push(a); changed(); }
            paintAnnots(pi);
          };
          document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
        }
      };
    }
    const onKey = (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !/INPUT|TEXTAREA/.test(e.target.tagName) && !e.target.isContentEditable) {
        const a = data.annotations.find(x => x.id === selected); selected = null; if (a) removeAnnot(a);
      }
    };
    document.addEventListener('keydown', onKey);
    scroller.addEventListener('mousedown', () => { if (selected) { const a = data.annotations.find(x => x.id === selected); selected = null; if (a) paintAnnots(a.page); } });

    // ---------- actions ----------
    const setZoom = (z) => { zoom = Math.max(0.5, Math.min(3, Math.round(z * 10) / 10)); localStorage.setItem('quill-pdf-zoom', zoom); const ratio = scroller.scrollTop / (scroller.scrollHeight || 1); build().then(() => { scroller.scrollTop = ratio * scroller.scrollHeight; }); };
    root.querySelector('[data-a=in]').onclick = () => setZoom(zoom + 0.1);
    root.querySelector('[data-a=out]').onclick = () => setZoom(zoom - 0.1);
    root.querySelector('.back').onclick = () => P.go({ screen: 'home', filter: P.view.from || 'home' });
    const convert = async () => {
      const btn = root.querySelector('[data-a=convert]');
      btn.disabled = true; btn.lastChild.textContent = 'Converting…';
      try {
        const json = await P.pdfToJSON(pdf);
        const words = P.jsonWords(json);
        if (!words) { P.toast('No selectable text found. This PDF is probably a scanned image, so there is no text to convert.', { duration: 8000 }); return; }
        const m = await Q.lib.create({ type: 'doc', title: (data.title || 'PDF') + ' (editable)', content: json, page: P.defaultPage() }, { source: 'converted', importedFrom: meta.importedFrom, words, folderId: meta.folderId });
        await P.refresh();
        P.open(m.id);
        P.toast('Converted. Check headings and paragraph breaks; the original layout isn’t kept.', { duration: 7000 });
      } finally { btn.disabled = false; btn.lastChild.textContent = 'Convert to editable'; }
    };
    root.querySelector('[data-a=convert]').onclick = convert;
    root.querySelector('[data-a=export]').onclick = () => {
      const body = P.h(`<div><label class="field"><span class="field-label">File name</span><input class="input" value="${P.esc(data.title)}"></label><p class="note">${data.annotations.length ? `Your ${data.annotations.length} ${data.annotations.length === 1 ? 'annotation is' : 'annotations are'} drawn onto a copy of the original pages. The original file is not changed.` : 'There are no annotations yet, so this saves a copy of the original PDF.'}</p></div>`);
      const name = body.querySelector('input');
      P.dialog({ title: 'Export PDF', body, actions: [{ label: 'Cancel' }, { label: 'Export…', kind: 'primary', default: true, onClick: async () => {
        await save();
        const r = await Q.exporter.annotatedPdf({ id: meta.id, annotations: data.annotations, filename: name.value.trim() || data.title });
        if (r) P.toast(`Exported ${r.path.split('/').pop()}`, { action: 'Show in Finder', onAction: () => Q.files.reveal(r.path) });
      } }] });
    };

    await build();
    // index the text for library search (once)
    if (!data.extractedText) {
      P.pdfToJSON(pdf).then(json => { data.extractedText = P.jsonToHTML(json).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200000); dirty = true; save(); }).catch(() => {});
    }
    return {
      flush: async () => { clearTimeout(timer); await save(); },
      flushSync: () => { if (dirty) { data.title = titleInput.value.trim() || data.title; Q.lib.saveSync(meta.id, data, { words: 0, countWords: false }); dirty = false; } },
      destroy: () => { io.disconnect(); document.removeEventListener('keydown', onKey); pdf.destroy(); },
      onMenu: (cmd) => { if (cmd === 'export') { root.querySelector('[data-a=export]').click(); return true; } if (cmd === 'undo' || cmd === 'redo') { document.execCommand(cmd); return true; } return false; },
    };
  };
})(window.P);
