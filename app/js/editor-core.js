// Editor engine: TipTap extensions, on-screen pagination, find & replace, statistics.
window.P = window.P || {};
(function (P) {
  const { Extension, Node, mergeAttributes, Plugin, PluginKey, Decoration, DecorationSet } = TT;

  P.PAGE_SIZES = { letter: ['US Letter', 8.5, 11], a4: ['A4', 8.27, 11.69], a5: ['A5', 5.83, 8.27], trade: ['Trade paperback (6 × 9 in)', 6, 9], legal: ['US Legal', 8.5, 14] };
  P.FONTS = ['Georgia', 'Charter', 'Iowan Old Style', 'Palatino', 'Baskerville', 'Times New Roman', 'Hoefler Text', 'Garamond', 'Book Antiqua', 'Cochin', 'Helvetica Neue', 'Avenir Next', 'Gill Sans', 'Optima', 'Arial', 'Verdana'];
  P.SIZES = [8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
  P.defaultPage = () => ({
    size: 'letter', width: 8.5, height: 11, margins: { top: 1, right: 1, bottom: 1, left: 1 },
    header: '', footer: '', pageNumbers: 'footer-center', numberFormat: 'n',
    font: 'Georgia', fontSize: 12, lineHeight: 1.5, paraAfter: 8, firstLineIndent: 0,
  });
  P.normalizePage = (p) => {
    const d = P.defaultPage();
    p = Object.assign(d, p || {});
    p.margins = Object.assign(P.defaultPage().margins, p.margins || {});
    if (P.PAGE_SIZES[p.size]) { p.width = P.PAGE_SIZES[p.size][1]; p.height = P.PAGE_SIZES[p.size][2]; }
    return p;
  };

  const len = (v) => { // css length -> inches
    if (v == null || v === '') return null;
    const n = parseFloat(v); if (isNaN(n)) return null;
    if (/in$/.test(v)) return n; if (/pt$/.test(v)) return n / 72; if (/cm$/.test(v)) return n / 2.54; if (/mm$/.test(v)) return n / 25.4; if (/px$/.test(v)) return n / 96; if (/em$/.test(v)) return n / 6;
    return n;
  };

  // Paragraph-level formatting: line spacing, spacing before/after, indents
  const ParagraphFormat = Extension.create({
    name: 'paragraphFormat',
    addGlobalAttributes() {
      return [{
        types: ['paragraph', 'heading'],
        attributes: {
          lineHeight: { default: null, parseHTML: el => el.style.lineHeight || null, renderHTML: a => a.lineHeight ? { style: `line-height:${a.lineHeight}` } : {} },
          spaceBefore: { default: null, parseHTML: el => el.dataset.before ? +el.dataset.before : null, renderHTML: a => a.spaceBefore != null ? { style: `padding-top:${a.spaceBefore}pt`, 'data-before': a.spaceBefore } : {} },
          spaceAfter: { default: null, parseHTML: el => el.dataset.after ? +el.dataset.after : null, renderHTML: a => a.spaceAfter != null ? { style: `margin-bottom:${a.spaceAfter}pt`, 'data-after': a.spaceAfter } : {} },
          indent: { default: 0, parseHTML: el => +(el.dataset.indent || len(el.style.marginLeft) || 0) || 0, renderHTML: a => a.indent ? { style: `margin-left:${a.indent}in`, 'data-indent': a.indent } : {} },
          firstLine: { default: null, parseHTML: el => { const v = el.dataset.first || el.style.textIndent; const n = len(v); return n || n === 0 && v ? n : null; }, renderHTML: a => a.firstLine != null ? { style: `text-indent:${a.firstLine}in`, 'data-first': a.firstLine } : {} },
        },
      }];
    },
    addCommands() {
      return {
        setParagraphFormat: (attrs) => ({ tr, state, dispatch }) => {
          const { from, to } = state.selection;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === 'paragraph' || node.type.name === 'heading') tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
          });
          if (dispatch) dispatch(tr);
          return true;
        },
        changeIndent: (delta) => ({ tr, state, dispatch }) => {
          const { from, to } = state.selection;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === 'paragraph' || node.type.name === 'heading') {
              const v = Math.max(0, Math.min(4, Math.round(((node.attrs.indent || 0) + delta) * 100) / 100));
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: v });
            }
          });
          if (dispatch) dispatch(tr);
          return true;
        },
      };
    },
  });

  const breakNode = (name, label, cls) => Node.create({
    name, group: 'block', atom: true, selectable: true, draggable: false,
    parseHTML() { return [{ tag: `div[data-type="${name === 'pageBreak' ? 'page-break' : 'section-break'}"]` }, { tag: `hr.${cls}`, priority: 60 }]; },
    renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-type': name === 'pageBreak' ? 'page-break' : 'section-break', class: cls, contenteditable: 'false' }), ['span', {}, label]]; },
    addCommands() {
      return { [`insert${name[0].toUpperCase()}${name.slice(1)}`]: () => ({ chain, state }) => chain().insertContent({ type: name }).command(({ tr }) => {
        // leave the cursor in a paragraph after the break, never with the break itself selected
        const sel = tr.selection;
        if (sel.node || !sel.$from.parent.isTextblock) {
          const p = sel.to;
          const $p = tr.doc.resolve(p);
          if (!$p.nodeAfter || !$p.nodeAfter.isTextblock) tr.insert(p, state.schema.nodes.paragraph.create());
          tr.setSelection(TT.TextSelection.near(tr.doc.resolve(p + 1)));
        }
        return true;
      }).run() };
    },
  });
  const PageBreak = breakNode('pageBreak', 'Page break', 'q-page-break').extend({
    addKeyboardShortcuts() { return { 'Mod-Enter': () => this.editor.commands.insertPageBreak() }; },
  });
  const SectionBreak = breakNode('sectionBreak', 'Section break', 'q-section-break');

  const QImage = TT.Image.extend({
    addAttributes() {
      return { ...this.parent(), width: { default: null, parseHTML: el => el.getAttribute('width') || (el.style.width && parseFloat(el.style.width)) || null, renderHTML: a => a.width ? { width: a.width } : {} } };
    },
  }).configure({ inline: true, allowBase64: true });

  // ---------- Find & replace ----------
  const findKey = new PluginKey('find');
  function findMatches(doc, query, caseSensitive) {
    const out = [];
    if (!query) return out;
    const q = caseSensitive ? query : query.toLowerCase();
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return true;
      let text = '', map = [];
      node.forEach((child, offset) => {
        if (child.isText) { for (let i = 0; i < child.text.length; i++) map.push(pos + 1 + offset + i); text += child.text; }
        else { text += '\u0000'; map.push(pos + 1 + offset); }
      });
      const hay = caseSensitive ? text : text.toLowerCase();
      let i = hay.indexOf(q);
      while (i >= 0) { out.push({ from: map[i], to: map[i + q.length - 1] + 1 }); i = hay.indexOf(q, i + Math.max(1, q.length)); }
      return false;
    });
    return out;
  }
  const FindReplace = Extension.create({
    name: 'findReplace',
    addStorage() { return { query: '', caseSensitive: false, matches: [], current: -1 }; },
    addProseMirrorPlugins() {
      const storage = this.storage;
      return [new Plugin({
        key: findKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old, _o, state) {
            const meta = tr.getMeta(findKey);
            if (!meta && !tr.docChanged) return old.map(tr.mapping, tr.doc);
            storage.matches = findMatches(state.doc, storage.query, storage.caseSensitive);
            if (storage.current >= storage.matches.length) storage.current = storage.matches.length ? 0 : -1;
            if (storage.current < 0 && storage.matches.length) storage.current = 0;
            return DecorationSet.create(state.doc, storage.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: 'find-hl' + (i === storage.current ? ' current' : '') })));
          },
        },
        props: { decorations(state) { return findKey.getState(state); } },
      })];
    },
    addCommands() {
      const refresh = (tr, dispatch) => { tr.setMeta(findKey, true); if (dispatch) dispatch(tr); return true; };
      const storage = () => this.storage;
      const reveal = (editor) => {
        const s = storage();
        const m = s.matches[s.current];
        if (!m) return;
        const dom = editor.view.domAtPos(m.from);
        const el = dom.node.nodeType === 1 ? dom.node : dom.node.parentElement;
        el && el.scrollIntoView({ block: 'center', behavior: P.reduced() ? 'auto' : 'smooth' });
      };
      return {
        setFind: (query, caseSensitive) => ({ tr, dispatch }) => { const s = storage(); s.query = query; s.caseSensitive = !!caseSensitive; s.current = -1; return refresh(tr, dispatch); },
        findStep: (dir) => ({ tr, dispatch, editor }) => {
          const s = storage(); if (!s.matches.length) return false;
          s.current = (s.current + dir + s.matches.length) % s.matches.length;
          refresh(tr, dispatch); setTimeout(() => reveal(editor)); return true;
        },
        replaceCurrent: (text) => ({ tr, dispatch, editor }) => {
          const s = storage(); const m = s.matches[s.current]; if (!m) return false;
          if (text) tr.insertText(text, m.from, m.to); else tr.delete(m.from, m.to);
          refresh(tr, dispatch); setTimeout(() => reveal(editor)); return true;
        },
        replaceAll: (text) => ({ tr, dispatch }) => {
          const s = storage(); const list = [...s.matches].reverse();
          for (const m of list) { if (text) tr.insertText(text, m.from, m.to); else tr.delete(m.from, m.to); }
          s.lastReplaced = list.length;
          return refresh(tr, dispatch);
        },
      };
    },
  });

  // ---------- On-screen pagination ----------
  // Blocks never split across pages on screen; the PDF export flows text line-by-line.
  const pageKey = new PluginKey('pagination');
  const GAP = 28;
  P.pageDims = (page) => ({ w: Math.round(page.width * 96), h: Math.round(page.height * 96), mt: Math.round(page.margins.top * 96), mb: Math.round(page.margins.bottom * 96), ml: Math.round(page.margins.left * 96), mr: Math.round(page.margins.right * 96) });
  P.pageNumberText = (page, n, total) => {
    if (page.numberFormat === 'page-n-of-N') return `Page ${n} of ${total}`;
    if (page.numberFormat === 'page-n') return `Page ${n}`;
    return String(n);
  };
  P.hfHTML = (page, kind, n, total) => {
    const showNum = (page.pageNumbers || '').startsWith(kind);
    const text = page[kind] || '';
    if (!text && !showNum) return '';
    const num = showNum ? P.esc(P.pageNumberText(page, n, total)) : '';
    if (showNum && page.pageNumbers.endsWith('right')) return `<span class="l">${P.esc(text)}</span><span class="r">${num}</span>`;
    return `<span class="c">${P.esc(text)}${text && num ? ' &nbsp;·&nbsp; ' : ''}${num}</span>`;
  };

  const Pagination = Extension.create({
    name: 'pagination',
    addOptions() { return { getPage: () => P.defaultPage(), onLayout: () => {} }; },
    addProseMirrorPlugins() {
      const ext = this;
      let raf = 0, last = '';
      return [new Plugin({
        key: pageKey,
        state: {
          init: () => ({ breaks: [], total: 1 }),
          apply(tr, val) { const m = tr.getMeta(pageKey); return m || val; },
        },
        props: {
          decorations(state) {
            const { breaks, total } = pageKey.getState(state);
            const page = ext.options.getPage();
            const decos = breaks.map(b => Decoration.widget(b.pos, () => {
              const g = document.createElement('div');
              g.className = 'q-gap';
              g.contentEditable = 'false';
              g.style.height = b.height + 'px';
              const d = P.pageDims(page);
              const foot = P.hfHTML(page, 'footer', b.page, total), head = P.hfHTML(page, 'header', b.page + 1, total);
              g.innerHTML = `${foot ? `<div class="hf" style="top:${b.footTop}px">${foot}</div>` : ''}<div class="band" style="top:${b.bandTop}px;height:${GAP}px;left:${-d.ml - 40}px;width:${d.w + 80}px"></div>${head ? `<div class="hf" style="top:${b.headTop}px">${head}</div>` : ''}`;
              return g;
            }, { side: -1, ignoreSelection: true, key: `gap-${b.pos}-${b.height}-${b.page}-${total}-${page.header}|${page.footer}|${page.pageNumbers}|${page.numberFormat}` }));
            return DecorationSet.create(state.doc, decos);
          },
        },
        view(view) {
          const measure = () => {
            raf = 0;
            if (!view.dom.isConnected) return;
            const page = ext.options.getPage();
            const d = P.pageDims(page);
            const H = d.h - d.mt - d.mb;
            const pitch = d.h + GAP;
            const kids = [...view.dom.children];
            const nodes = [];
            view.state.doc.forEach((node, offset) => nodes.push({ node, pos: offset }));
            const blocks = kids.filter(k => !k.classList.contains('q-gap') && !k.classList.contains('ProseMirror-gapcursor') && !k.matches('img.ProseMirror-separator, br.ProseMirror-trailingBreak'));
            if (blocks.length !== nodes.length) return;
            let removed = 0, bi = 0;
            const info = [];
            for (const k of kids) {
              if (k.classList.contains('q-gap')) { removed += k.offsetHeight; continue; }
              if (bi >= nodes.length) break;
              if (k !== blocks[bi]) continue;
              const cs = getComputedStyle(k);
              info.push({ top: k.offsetTop - removed, height: k.offsetHeight, mb: parseFloat(cs.marginBottom) || 0, ...nodes[bi] });
              bi++;
            }
            const breaks = [];
            let pageIdx = 0, shift = 0;
            const addBreak = (pos, visTop) => {
              const nextTop = (pageIdx + 1) * pitch;
              const height = Math.max(0, nextTop - visTop);
              const pageBottom = pageIdx * pitch + H;
              breaks.push({ pos, height, page: pageIdx + 1, footTop: pageBottom + (d.mb - 16) / 2 - visTop, bandTop: pageBottom + d.mb - visTop, headTop: nextTop - d.mt + (d.mt - 16) / 2 - visTop });
              shift += height; pageIdx++;
            };
            for (let i = 0; i < info.length; i++) {
              const b = info[i];
              let visTop = b.top + shift;
              const pageTop = pageIdx * pitch;
              if (visTop + b.height > pageTop + H && visTop > pageTop + 1) { addBreak(b.pos, visTop); visTop = b.top + shift; }
              const visBottom = visTop + b.height;
              // oversized block: continue counting from where it ends
              while (visBottom > pageIdx * pitch + H + d.mb + GAP) pageIdx++;
              if (b.node.type.name === 'pageBreak' || b.node.type.name === 'sectionBreak') {
                const next = info[i + 1];
                const pos = next ? next.pos : view.state.doc.content.size;
                const nextVis = next ? next.top + shift : visBottom + b.mb;
                addBreak(pos, nextVis);
              }
            }
            const total = pageIdx + 1;
            const minH = pageIdx * pitch + H;
            view.dom.style.minHeight = minH + 'px';
            const sig = JSON.stringify([breaks, total]);
            ext.options.onLayout({ total, dims: d, gap: GAP });
            if (sig !== last) {
              last = sig;
              view.dispatch(view.state.tr.setMeta(pageKey, { breaks, total }).setMeta('addToHistory', false).setMeta('pagination', true));
            }
          };
          const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
          const ro = new ResizeObserver(schedule);
          ro.observe(view.dom);
          view.dom.addEventListener('load', schedule, true);
          ext.storage.relayout = () => { last = ''; schedule(); };
          schedule();
          return { update: schedule, destroy() { ro.disconnect(); if (raf) cancelAnimationFrame(raf); } };
        },
      })];
    },
    addStorage() { return { relayout: () => {} }; },
  });

  P.baseExtensions = () => [
    TT.StarterKit.configure({ code: false, codeBlock: false, heading: { levels: [1, 2, 3, 4] }, link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer' } } }),
    TT.TextStyle, TT.Color, TT.FontFamily, TT.FontSize,
    TT.Highlight.configure({ multicolor: true }),
    TT.TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TT.Table.configure({ resizable: true }), TT.TableRow, TT.TableHeader, TT.TableCell,
    QImage, PageBreak, SectionBreak, ParagraphFormat,
  ];

  // Normalise imported HTML so TipTap picks up our markers
  P.prepareHTML = (html) => html
    .replace(/<p>\s*<hr class="q-page-break"\s*\/?>\s*<\/p>/g, '<hr class="q-page-break">')
    .replace(/<a id="[^"]*"><\/a>/g, '');

  function insertImageFiles(view, fileList, pos) {
    const files = [...(fileList || [])].filter(f => /^image\/(png|jpe?g|gif)$/.test(f.type));
    if (!files.length) return false;
    for (const f of files) {
      const r = new FileReader();
      r.onload = () => {
        const node = view.state.schema.nodes.image.create({ src: r.result });
        const tr = pos != null ? view.state.tr.insert(pos, node) : view.state.tr.replaceSelectionWith(node);
        view.dispatch(tr);
      };
      r.readAsDataURL(f);
    }
    return true;
  }

  P.createEditor = ({ element, content, page, onUpdate, onSelection, onLayout, placeholder }) => {
    let currentPage = page;
    const editor = new TT.Editor({
      element,
      extensions: [
        ...P.baseExtensions(),
        TT.Placeholder.configure({ placeholder: placeholder || 'Start writing…' }),
        FindReplace,
        Pagination.configure({ getPage: () => currentPage, onLayout: onLayout || (() => {}) }),
      ],
      content: content || '',
      editorProps: {
        attributes: { class: 'doc', spellcheck: 'true' },
        handlePaste: (view, event) => insertImageFiles(view, event.clipboardData && event.clipboardData.files, null),
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          const ok = insertImageFiles(view, event.dataTransfer && event.dataTransfer.files, at ? at.pos : null);
          if (ok) event.preventDefault();
          return ok;
        },
      },
      onUpdate: ({ transaction }) => { if (!transaction.getMeta('pagination')) onUpdate && onUpdate(); },
      onSelectionUpdate: () => onSelection && onSelection(),
      onTransaction: ({ transaction }) => { if (!transaction.docChanged && !transaction.getMeta('pagination')) onSelection && onSelection(); },
    });
    editor.setPage = (p) => { currentPage = p; editor.storage.pagination.relayout(); editor.view.dispatch(editor.state.tr.setMeta('pagination', true)); };
    return editor;
  };

  // Headless conversions (HTML <-> JSON) using the same schema
  P.htmlToJSON = (html) => {
    const ed = new TT.Editor({ extensions: P.baseExtensions(), content: P.prepareHTML(html) });
    const json = ed.getJSON(); ed.destroy(); return json;
  };
  P.jsonToHTML = (json) => {
    const ed = new TT.Editor({ extensions: P.baseExtensions(), content: json });
    const html = ed.getHTML(); ed.destroy(); return html;
  };

  // Statistics from a ProseMirror doc
  P.docText = (doc) => doc.textBetween(0, doc.content.size, '\n', ' ');
  P.statsFor = (doc) => {
    const text = P.docText(doc);
    const words = P.countWords(text);
    let paragraphs = 0;
    doc.descendants(n => { if (n.isTextblock && n.textContent.trim()) paragraphs++; });
    return { words, chars: text.replace(/\n/g, '').length, charsNoSpaces: text.replace(/\s/g, '').length, paragraphs, readMin: Math.max(words ? 1 : 0, Math.round(words / 238)) };
  };
  P.jsonWords = (json) => {
    const parts = [];
    const walk = (n) => { if (n.type === 'text') parts.push(n.text); (n.content || []).forEach(walk); if (n.type === 'paragraph' || n.type === 'heading') parts.push(' '); };
    if (json) walk(json);
    return P.countWords(parts.join(''));
  };
  P.outlineFor = (doc) => {
    const out = [];
    doc.descendants((n, pos) => { if (n.type.name === 'heading') { out.push({ level: n.attrs.level, text: n.textContent || 'Untitled heading', pos }); return false; } return n.type.name !== 'paragraph'; });
    return out;
  };
})(window.P);
