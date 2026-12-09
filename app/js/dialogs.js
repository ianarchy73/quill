// Page setup + export dialogs.
window.P = window.P || {};
(function (P) {
  const Q = window.quill;

  P.pageSetupDialog = (page, onApply) => {
    const p = JSON.parse(JSON.stringify(page));
    const sizeOpts = Object.entries(P.PAGE_SIZES).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('') + (p.size === 'custom' ? `<option value="custom">Custom (${p.width} × ${p.height} in)</option>` : '');
    const fontOpts = [...new Set([p.font, ...P.FONTS])].map(f => `<option value="${P.esc(f)}">${P.esc(f)}</option>`).join('');
    const body = P.h(`<div>
      <div class="grid2">
        <label class="field"><span class="field-label">Paper size</span><select class="input" data-k="size">${sizeOpts}</select></label>
        <label class="field"><span class="field-label">Page numbers</span><select class="input" data-k="pageNumbers"><option value="none">None</option><option value="footer-center">Bottom, centred</option><option value="footer-right">Bottom, right</option><option value="header-right">Top, right</option></select></label>
      </div>
      <span class="field-label">Margins (inches)</span>
      <div class="grid4">
        <label><span class="field-label" style="margin-top:0">Top</span><input class="input" data-m="top" inputmode="decimal"></label>
        <label><span class="field-label" style="margin-top:0">Bottom</span><input class="input" data-m="bottom" inputmode="decimal"></label>
        <label><span class="field-label" style="margin-top:0">Left</span><input class="input" data-m="left" inputmode="decimal"></label>
        <label><span class="field-label" style="margin-top:0">Right</span><input class="input" data-m="right" inputmode="decimal"></label>
      </div>
      <div class="grid2">
        <label class="field"><span class="field-label">Body font</span><select class="input" data-k="font">${fontOpts}</select></label>
        <label class="field"><span class="field-label">Body size (pt)</span><select class="input" data-k="fontSize">${P.SIZES.map(s => `<option value="${s}">${s}</option>`).join('')}</select></label>
        <label class="field"><span class="field-label">Line spacing</span><select class="input" data-k="lineHeight"><option value="1">Single</option><option value="1.15">1.15</option><option value="1.3">1.3</option><option value="1.5">1.5</option><option value="1.75">1.75</option><option value="2">Double</option></select></label>
        <label class="field"><span class="field-label">Space after paragraphs (pt)</span><select class="input" data-k="paraAfter"><option value="0">None</option><option value="4">4</option><option value="6">6</option><option value="8">8</option><option value="10">10</option><option value="12">12</option><option value="18">18</option></select></label>
        <label class="field"><span class="field-label">First-line indent</span><select class="input" data-k="firstLineIndent"><option value="0">None</option><option value="0.25">0.25 in</option><option value="0.3">0.3 in</option><option value="0.5">0.5 in</option></select></label>
        <label class="field"><span class="field-label">Number style</span><select class="input" data-k="numberFormat"><option value="n">1</option><option value="page-n">Page 1</option><option value="page-n-of-N">Page 1 of 10</option></select></label>
      </div>
      <label class="field"><span class="field-label">Header text</span><input class="input" data-k="header" placeholder="Shown at the top of every page"></label>
      <label class="field"><span class="field-label">Footer text</span><input class="input" data-k="footer" placeholder="Shown at the bottom of every page"></label>
      <p class="note">Changes apply immediately so you can see them on the page. Exports use these settings.</p>
    </div>`);
    const fill = () => {
      body.querySelectorAll('[data-k]').forEach(el => { const v = p[el.dataset.k]; if (el.tagName === 'SELECT' && v != null && !el.querySelector(`option[value="${CSS.escape(String(v))}"]`)) el.appendChild(P.h(`<option value="${P.esc(v)}">${P.esc(v)}</option>`)); el.value = v ?? ''; });
      body.querySelectorAll('[data-m]').forEach(el => { el.value = p.margins[el.dataset.m]; });
    };
    fill();
    const live = () => {
      body.querySelectorAll('[data-k]').forEach(el => {
        const k = el.dataset.k; let v = el.value;
        if (['fontSize', 'lineHeight', 'paraAfter', 'firstLineIndent'].includes(k)) v = parseFloat(v);
        p[k] = v;
      });
      body.querySelectorAll('[data-m]').forEach(el => { const n = parseFloat(el.value); if (n >= 0.2 && n <= 3) p.margins[el.dataset.m] = n; });
      if (P.PAGE_SIZES[p.size]) { p.width = P.PAGE_SIZES[p.size][1]; p.height = P.PAGE_SIZES[p.size][2]; }
      onApply(JSON.parse(JSON.stringify(p)));
    };
    body.addEventListener('change', live);
    body.addEventListener('input', (e) => { if (e.target.dataset.k === 'header' || e.target.dataset.k === 'footer') live(); });
    const original = JSON.parse(JSON.stringify(page));
    P.dialog({
      title: 'Page setup', lede: 'Paper, margins, default text style, headers and footers.', body, wide: true,
      actions: [{ label: 'Revert', left: true, onClick: () => { Object.assign(p, JSON.parse(JSON.stringify(original))); fill(); onApply(JSON.parse(JSON.stringify(original))); return false; } }, { label: 'Done', kind: 'primary', default: true, onClick: live }],
    });
  };

  P.exportDialog = ({ title, isBook, run }) => {
    let format = localStorage.getItem('quill-export-format') || 'docx';
    const notes = {
      docx: 'Word document. Keeps headings, fonts, colours, lists, tables, images, page size, margins, headers, footers and page numbers.',
      pdf: 'Print-ready PDF with real page flow, headers, footers and page numbers. Headings become PDF bookmarks.',
      rtf: 'Rich Text Format opens in TextEdit, Pages and Word. Keeps text styling, lists, tables, images and page setup.',
      txt: 'Plain text only. Formatting, images and tables are not kept.',
    };
    const body = P.h(`<div>
      <span class="field-label" style="margin-top:0">Format</span>
      <div data-seg></div>
      <p class="note" data-note></p>
      <label class="field"><span class="field-label">File name</span><input class="input" data-name></label>
      ${isBook ? '<label class="check"><input type="checkbox" data-tp checked> Include a title page</label><label class="check"><input type="checkbox" data-np checked> Start each chapter on a new page</label>' : ''}
    </div>`);
    const note = body.querySelector('[data-note]');
    const name = body.querySelector('[data-name]');
    name.value = (title || 'Untitled').replace(/[\\/:*?"<>|]/g, ' ').trim();
    const seg = P.seg([['docx', 'Word'], ['pdf', 'PDF'], ['rtf', 'RTF'], ['txt', 'Text']], format, (v) => { format = v; note.textContent = notes[v]; localStorage.setItem('quill-export-format', v); }, 'full');
    body.querySelector('[data-seg]').replaceWith(seg);
    note.textContent = notes[format];
    P.dialog({
      title: 'Export', lede: 'Save a copy of this ' + (isBook ? 'manuscript' : 'document') + ' to your Mac.', body,
      actions: [{ label: 'Cancel' }, { label: 'Export…', kind: 'primary', default: true, onClick: async (btn) => {
        const filename = name.value.trim();
        if (!filename) { name.classList.remove('shake'); void name.offsetWidth; name.classList.add('shake'); return false; }
        btn.disabled = true; btn.textContent = 'Exporting…';
        try {
          const r = await run({ format, filename, titlePage: body.querySelector('[data-tp]')?.checked, newPage: body.querySelector('[data-np]')?.checked ?? true });
          if (!r) { btn.disabled = false; btn.textContent = 'Export…'; return false; }
          const file = r.path.split(/[\\/]/).pop();
          P.toast(`Exported ${file}`, { action: 'Show in Finder', onAction: () => Q.files.reveal(r.path), duration: 7000 });
        } catch (e) {
          console.error(e);
          btn.disabled = false; btn.textContent = 'Export…';
          P.toast('Export failed: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { duration: 8000 });
          return false;
        }
      } }],
    });
  };
})(window.P);
