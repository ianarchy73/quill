// File importers. Each returns { title, html, page } where html is fed to the editor.
const fs = require('fs');
const path = require('path');
const mammoth = require('mammoth');
const JSZip = require('jszip');

const PAGE_SIZES = { letter: [8.5, 11], a4: [8.27, 11.69], a5: [5.83, 8.27], trade: [6, 9], legal: [8.5, 14] };

function defaultPage() {
  return {
    size: 'letter', width: 8.5, height: 11,
    margins: { top: 1, right: 1, bottom: 1, left: 1 },
    header: '', footer: '', pageNumbers: 'footer-center', numberFormat: 'n',
    font: 'Georgia', fontSize: 12, lineHeight: 1.5, paraAfter: 8, firstLineIndent: 0,
  };
}

function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function titleFromFile(file) { return path.basename(file).replace(/\.[^.]+$/, ''); }

// ---------- DOCX ----------
function xmlText(xml) {
  const parts = [];
  xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, p => {
    const t = []; p.replace(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g, (_, s) => t.push(s));
    parts.push(t.join(''));
  });
  return parts.join(' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}
function hasPageField(xml) { return /instrText[^>]*>\s*PAGE\b/.test(xml) || /w:instr="\s*PAGE\b/.test(xml); }
function fieldAlign(xml) {
  const m = xml.match(/<w:jc w:val="(\w+)"/);
  return m ? (m[1] === 'right' || m[1] === 'end' ? 'right' : m[1] === 'center' ? 'center' : 'left') : 'center';
}

async function docxPageSetup(buf) {
  const page = defaultPage();
  const zip = await JSZip.loadAsync(buf);
  const doc = await zip.file('word/document.xml')?.async('string');
  if (!doc) return page;
  const sects = doc.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/g) || [];
  const sect = sects[sects.length - 1] || '';
  const pgSz = sect.match(/<w:pgSz([^>]*)\/>/);
  if (pgSz) {
    const w = +(pgSz[1].match(/w:w="(\d+)"/) || [])[1] / 1440, h = +(pgSz[1].match(/w:h="(\d+)"/) || [])[1] / 1440;
    if (w && h) {
      page.width = +w.toFixed(2); page.height = +h.toFixed(2);
      page.size = 'custom';
      for (const [k, [sw, sh]] of Object.entries(PAGE_SIZES)) if (Math.abs(sw - w) < 0.05 && Math.abs(sh - h) < 0.05) page.size = k;
    }
  }
  const pgMar = sect.match(/<w:pgMar([^>]*)\/>/);
  if (pgMar) for (const side of ['top', 'right', 'bottom', 'left']) {
    const v = pgMar[1].match(new RegExp(`w:${side}="(-?\\d+)"`));
    if (v) page.margins[side] = Math.max(0.25, Math.min(3, Math.abs(+v[1]) / 1440));
  }
  // default font + size
  const styles = await zip.file('word/styles.xml')?.async('string');
  if (styles) {
    const defaults = (styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/) || [''])[0];
    const font = defaults.match(/w:ascii="([^"]+)"/); if (font) page.font = font[1];
    const sz = defaults.match(/<w:sz w:val="(\d+)"/); if (sz) page.fontSize = +sz[1] / 2;
    const normal = (styles.match(/<w:style [^>]*w:styleId="Normal"[\s\S]*?<\/w:style>/) || [''])[0];
    const nfont = normal.match(/w:ascii="([^"]+)"/); if (nfont) page.font = nfont[1];
    const nsz = normal.match(/<w:sz w:val="(\d+)"/); if (nsz) page.fontSize = +nsz[1] / 2;
    const spacing = (normal.match(/<w:spacing[^>]*>/) || defaults.match(/<w:spacing[^>]*>/) || [''])[0];
    const line = spacing.match(/w:line="(\d+)"/), rule = spacing.match(/w:lineRule="(\w+)"/);
    if (line && (!rule || rule[1] === 'auto')) page.lineHeight = Math.round((+line[1] / 240) * 100) / 100;
    const after = spacing.match(/w:after="(\d+)"/); if (after) page.paraAfter = +after[1] / 20;
  }
  // headers / footers
  const rels = await zip.file('word/_rels/document.xml.rels')?.async('string') || '';
  page.pageNumbers = 'none';
  for (const kind of ['header', 'footer']) {
    const ref = sect.match(new RegExp(`<w:${kind}Reference[^>]*w:type="default"[^>]*r:id="([^"]+)"|<w:${kind}Reference[^>]*r:id="([^"]+)"[^>]*w:type="default"`));
    const rid = ref && (ref[1] || ref[2]);
    if (!rid) continue;
    const target = (rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`)) || [])[1];
    if (!target) continue;
    const xml = await zip.file('word/' + target.replace(/^\/?word\//, ''))?.async('string');
    if (!xml) continue;
    let text = xmlText(xml).replace(/\bPAGE\b/g, '').trim();
    if (hasPageField(xml)) {
      page.pageNumbers = `${kind}-${fieldAlign(xml)}`;
      if (page.pageNumbers === 'header-center' || page.pageNumbers === 'header-left') page.pageNumbers = 'header-right';
      if (page.pageNumbers === 'footer-left') page.pageNumbers = 'footer-center';
      text = text.replace(/^\d+\s*/, '').replace(/\s*\d+$/, '').replace(/^Page\s*(of)?\s*$/i, '').trim();
      if (/NUMPAGES/.test(xml)) page.numberFormat = 'page-n-of-N';
    }
    page[kind] = text;
  }
  return page;
}

async function importDocx(file) {
  const buf = fs.readFileSync(file);
  const page = await docxPageSetup(buf);
  // Pass 1: collect paragraph alignment/indent and run font/size combinations so they can be
  // turned into style-map entries (mammoth drops these by default).
  const paraCombos = new Map(), runCombos = new Map();
  const headingTag = (name) => {
    if (!name) return 'p';
    const m = name.match(/^heading\s*(\d)/i); if (m) return 'h' + Math.min(6, +m[1]);
    if (/^title$/i.test(name)) return 'h1';
    if (/^subtitle$/i.test(name)) return 'h2';
    if (/quote/i.test(name)) return 'blockquote';
    return 'p';
  };
  const transform = mammoth.transforms.paragraph(p => {
    if (p.numbering) return p;
    const align = p.alignment && p.alignment !== 'left' && p.alignment !== 'start' ? (p.alignment === 'both' ? 'justify' : p.alignment === 'end' ? 'right' : p.alignment) : '';
    const first = p.indent && p.indent.firstLine ? Math.round(+p.indent.firstLine / 1440 * 100) / 100 : 0;
    const left = p.indent && p.indent.start ? Math.round(+p.indent.start / 1440 * 100) / 100 : 0;
    const tag = headingTag(p.styleName);
    if (!align && !first && !(left && tag === 'p')) return p;
    const key = `QP|${tag}|${align}|${first}|${tag === 'p' ? left : 0}`;
    if (!paraCombos.has(key)) paraCombos.set(key, { cls: 'qp' + paraCombos.size, tag, align, first, left: tag === 'p' ? left : 0 });
    return { ...p, styleId: null, styleName: key };
  });
  const runTransform = (el) => {
    if (el.type === 'run' && (el.font || el.fontSize)) {
      const key = `QR|${el.font || ''}|${el.fontSize || ''}`;
      if (!runCombos.has(key)) runCombos.set(key, { cls: 'qr' + runCombos.size, font: el.font, size: el.fontSize });
      return { ...el, styleId: null, styleName: key };
    }
    if (el.children) return { ...el, children: el.children.map(runTransform) };
    return el;
  };
  const fullTransform = (docEl) => runTransform(transform(docEl));
  await mammoth.convertToHtml({ buffer: buf }, { transformDocument: fullTransform });

  const styleMap = [
    "br[type='page'] => hr.q-page-break",
    'u => u', 'strike => s', 'highlight => mark',
    "p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh",
    "p[style-name='Quote'] => blockquote > p:fresh", "p[style-name='Intense Quote'] => blockquote > p:fresh",
  ];
  for (const [key, c] of paraCombos) {
    const target = c.tag === 'blockquote' ? `blockquote > p.${c.cls}:fresh` : `${c.tag}.${c.cls}:fresh`;
    styleMap.push(`p[style-name='${key.replace(/'/g, '')}'] => ${target}`);
  }
  for (const [key, c] of runCombos) styleMap.push(`r[style-name='${key.replace(/'/g, '')}'] => span.${c.cls}`);
  // Style names containing quotes would break the map; strip them in the transform output too
  const safe = (docEl) => {
    const walk = (el) => {
      if (el.styleName && /^Q[PR]\|/.test(el.styleName)) el = { ...el, styleName: el.styleName.replace(/'/g, '') };
      if (el.children) el = { ...el, children: el.children.map(walk) };
      return el;
    };
    return walk(fullTransform(docEl));
  };
  const result = await mammoth.convertToHtml({ buffer: buf }, { transformDocument: safe, styleMap, ignoreEmptyParagraphs: false });
  let html = result.value;
  for (const c of paraCombos.values()) {
    const style = [c.align && `text-align:${c.align}`, c.first && `text-indent:${c.first}in`, c.left && `margin-left:${c.left}in`].filter(Boolean).join(';');
    html = html.replace(new RegExp(`class="${c.cls}"`, 'g'), `style="${style}" data-align="${c.align}" data-first="${c.first}" data-indent="${c.left}"`);
  }
  for (const c of runCombos.values()) {
    const style = [c.font && `font-family:${c.font.replace(/"/g, '')}`, c.size && `font-size:${c.size}pt`].filter(Boolean).join(';');
    html = html.replace(new RegExp(`class="${c.cls}"`, 'g'), `style="${style}"`);
  }
  const warnings = result.messages.filter(m => m.type === 'warning').map(m => m.message);
  return { title: titleFromFile(file), html, page, warnings };
}

// ---------- RTF ----------
const CP1252 = new TextDecoder('windows-1252');
const SKIP_DEST = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'fldinst', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'mmathpr', 'pgdsctbl', 'footnote', 'annotation', 'object', 'nonshppict', 'filetbl', 'revtbl', 'expandedcolortbl', 'listtext', 'pntext', 'bkmkstart', 'bkmkend', 'shpinst', 'falt', 'panose']);

function parseRtf(src, info = {}) {
  const fonts = {}, colors = [];
  const deff = +((src.match(/\\deff(\d+)/) || [])[1] || 0);
  const out = [];           // block html strings
  let para = [];            // runs of current paragraph
  let listText = '';
  let table = null, row = null, cell = null;
  const base = () => ({ b: false, i: false, u: false, s: false, fs: 24, f: null, cf: 0, uc: 1, dest: null, skip: false });
  let st = base();
  const stack = [];
  let pp = { align: '', intbl: false, li: 0, fi: 0, outline: -1, ls: 0 };
  let skipChars = 0;
  let fontBuf = '', curFont = null, colorCur = { r: 0, g: 0, b: 0 }, colorHas = false;
  let pict = null;

  const runHtml = (r) => {
    let t = esc(r.text).replace(/\t/g, '\u2003').replace(/\n/g, '<br>');
    const css = [];
    if (r.f != null && r.f !== deff && fonts[r.f]) css.push(`font-family:${fonts[r.f]}`);
    if (r.fs && r.fs !== 24) css.push(`font-size:${r.fs / 2}pt`);
    if (r.cf && colors[r.cf]) css.push(`color:${colors[r.cf]}`);
    if (css.length) t = `<span style="${css.join(';')}">${t}</span>`;
    if (r.b) t = `<strong>${t}</strong>`; if (r.i) t = `<em>${t}</em>`;
    if (r.u) t = `<u>${t}</u>`; if (r.s) t = `<s>${t}</s>`;
    return t;
  };
  const addText = (text) => {
    if (st.skip) return;
    if (st.dest === 'fonttbl') { fontBuf += text; return; }
    if (st.dest === 'listtext') { listText += text; return; }
    if (st.dest) return;
    const last = para[para.length - 1];
    const fmt = { b: st.b, i: st.i, u: st.u, s: st.s, fs: st.fs, f: st.f, cf: st.cf };
    if (last && !last.img && ['b', 'i', 'u', 's', 'fs', 'f', 'cf'].every(k => last[k] === fmt[k])) last.text += text;
    else para.push({ ...fmt, text });
  };
  const paraHtml = () => {
    const inner = para.map(r => r.img ? r.img : runHtml(r)).join('');
    const css = [];
    if (pp.align) css.push(`text-align:${pp.align}`);
    if (pp.li > 0 && !pp.ls) css.push(`margin-left:${(pp.li / 1440).toFixed(2)}in`);
    if (pp.fi > 0) css.push(`text-indent:${(pp.fi / 1440).toFixed(2)}in`);
    const style = css.length ? ` style="${css.join(';')}"` : '';
    const tag = pp.outline >= 0 && pp.outline < 6 ? 'h' + (pp.outline + 1) : 'p';
    return `<${tag}${style}>${inner || ''}</${tag}>`;
  };
  let listOpen = null;
  const closeList = () => { if (listOpen) { out.push(`</${listOpen}>`); listOpen = null; } };
  const closeTable = () => {
    if (!table) return;
    out.push('<table><tbody>' + table.map(r => '<tr>' + r.map(c => `<td>${c.join('') || '<p></p>'}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
    table = null; row = null; cell = null;
  };
  const flushPara = () => {
    if (pp.intbl) {
      closeList();
      if (!table) table = []; if (!row) row = []; if (!cell) cell = [];
      cell.push(paraHtml());
    } else {
      closeTable();
      if (pp.ls) {
        const kind = /^\s*[\d\w]+[.)]/.test(listText) && !/^[\u2022\u25cf\u25e6\u25aa\u2013\-\*o\u00b7]/.test(listText.trim()) ? 'ol' : 'ul';
        if (listOpen !== kind) { closeList(); out.push(`<${kind}>`); listOpen = kind; }
        out.push(`<li>${paraHtml()}</li>`);
      } else { closeList(); out.push(paraHtml()); }
    }
    para = []; listText = '';
  };

  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === '{') { stack.push({ ...st }); st = { ...st }; if (st.dest === 'fonttbl') { fontBuf = ''; curFont = null; } i++; continue; }
    if (ch === '}') {
      if (st.dest === 'fonttbl' && curFont != null && fontBuf.trim()) { fonts[curFont] = fontBuf.replace(/;\s*$/, '').trim(); fontBuf = ''; curFont = null; }
      if (pict && st.dest === 'pict') {
        const hex = pict.hex.replace(/[^0-9a-fA-F]/g, '');
        if (pict.type && hex.length > 16) {
          const b64 = Buffer.from(hex, 'hex').toString('base64');
          const w = pict.w ? ` width="${Math.round(pict.w / 15)}"` : '';
          para.push({ img: `<img src="data:image/${pict.type};base64,${b64}"${w}>` });
        }
        pict = null;
      }
      st = stack.pop() || base(); i++; continue;
    }
    if (ch === '\\') {
      const next = src[i + 1];
      if (next === '\\' || next === '{' || next === '}') { if (skipChars > 0) skipChars--; else addText(next); i += 2; continue; }
      if (next === '~') { addText('\u00a0'); i += 2; continue; }
      if (next === '-' || next === '_') { i += 2; continue; }
      if (next === '*') { st.skip = true; i += 2; continue; }
      if (next === "'") {
        const code = parseInt(src.substr(i + 2, 2), 16);
        if (skipChars > 0) skipChars--; else addText(CP1252.decode(Uint8Array.of(code)));
        i += 4; continue;
      }
      if (next === '\n' || next === '\r') { if (!st.dest && !st.skip) flushPara(); i += 2; continue; }
      const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i + 1, i + 40));
      if (!m) { i++; continue; }
      i += 1 + m[0].length;
      const word = m[1], arg = m[2] !== undefined ? +m[2] : null;
      if (SKIP_DEST.has(word)) {
        if (word === 'fonttbl' || word === 'colortbl' || word === 'listtext' || word === 'pntext') st.dest = word === 'pntext' ? 'listtext' : word;
        else st.skip = true;
        if (word === 'listtext' || word === 'pntext') { listText = ''; st.skip = false; }
        continue;
      }
      if (st.skip) { if (word === 'bin' && arg) i += arg; continue; }
      switch (word) {
        case 'pict': st.dest = 'pict'; pict = { hex: '', type: null, w: 0 }; break;
        case 'pngblip': if (pict) pict.type = 'png'; break;
        case 'jpegblip': if (pict) pict.type = 'jpeg'; break;
        case 'picwgoal': if (pict) pict.w = arg; break;
        case 'f': if (st.dest === 'fonttbl') { curFont = arg; fontBuf = ''; } else st.f = arg; break;
        case 'red': if (st.dest === 'colortbl') { colorCur.r = arg; colorHas = true; } break;
        case 'green': if (st.dest === 'colortbl') { colorCur.g = arg; colorHas = true; } break;
        case 'blue': if (st.dest === 'colortbl') { colorCur.b = arg; colorHas = true; } break;
        case 'b': st.b = arg !== 0; break;
        case 'i': st.i = arg !== 0; break;
        case 'ul': st.u = arg !== 0; break;
        case 'ulnone': st.u = false; break;
        case 'strike': st.s = arg !== 0; break;
        case 'fs': st.fs = arg || 24; break;
        case 'cf': st.cf = arg || 0; break;
        case 'plain': Object.assign(st, { b: false, i: false, u: false, s: false, fs: 24, cf: 0 }); break;
        case 'uc': st.uc = arg || 0; break;
        case 'u': { let c = arg < 0 ? arg + 65536 : arg; addText(String.fromCharCode(c)); skipChars = st.uc; break; }
        case 'par': if (!st.dest) flushPara(); break;
        case 'line': addText('\n'); break;
        case 'tab': addText('\t'); break;
        case 'emdash': addText('\u2014'); break;
        case 'endash': addText('\u2013'); break;
        case 'bullet': addText('\u2022'); break;
        case 'lquote': addText('\u2018'); break;
        case 'rquote': addText('\u2019'); break;
        case 'ldblquote': addText('\u201c'); break;
        case 'rdblquote': addText('\u201d'); break;
        case 'page': flushPara(); closeList(); closeTable(); out.push('<hr class="q-page-break">'); break;
        case 'pard': pp = { align: '', intbl: false, li: 0, fi: 0, outline: -1, ls: 0 }; break;
        case 'ql': pp.align = ''; break;
        case 'qc': pp.align = 'center'; break;
        case 'qr': pp.align = 'right'; break;
        case 'qj': pp.align = 'justify'; break;
        case 'li': pp.li = arg || 0; break;
        case 'fi': pp.fi = arg || 0; break;
        case 'outlinelevel': pp.outline = arg; break;
        case 'ls': pp.ls = arg || 0; break;
        case 'intbl': pp.intbl = true; break;
        case 'cell': pp.intbl = true; flushPara(); row.push(cell || []); cell = null; break;
        case 'nestcell': if (row) row.push(cell || []); cell = null; break;
        case 'row': if (row) { table.push(row); row = null; } break;
        case 'sect': flushPara(); break;
      }
      continue;
    }
    if (ch === '\r' || ch === '\n') { i++; continue; }
    if (st.dest === 'pict' && pict) { pict.hex += ch; i++; continue; }
    if (st.dest === 'colortbl' && ch === ';') {
      colors.push(colorHas ? `rgb(${colorCur.r},${colorCur.g},${colorCur.b})` : null);
      colorCur = { r: 0, g: 0, b: 0 }; colorHas = false; i++; continue;
    }
    // plain text run: grab until next control char
    let j = i;
    while (j < n && !'\\{}\r\n'.includes(src[j])) j++;
    let text = src.slice(i, j);
    if (skipChars > 0) { const k = Math.min(skipChars, text.length); text = text.slice(k); skipChars -= k; }
    if (text) addText(text);
    i = j;
  }
  if (para.length) flushPara();
  closeList(); closeTable();
  info.defaultFont = fonts[deff] || null;
  return out.join('\n');
}

function importRtf(file) {
  const src = fs.readFileSync(file, 'latin1');
  const page = defaultPage();
  const pw = src.match(/\\paperw(\d+)/), ph = src.match(/\\paperh(\d+)/);
  if (pw && ph) { page.width = +(+pw[1] / 1440).toFixed(2); page.height = +(+ph[1] / 1440).toFixed(2); page.size = 'custom'; for (const [k, [w, h]] of Object.entries(PAGE_SIZES)) if (Math.abs(w - page.width) < 0.05 && Math.abs(h - page.height) < 0.05) page.size = k; }
  for (const [k, side] of [['margl', 'left'], ['margr', 'right'], ['margt', 'top'], ['margb', 'bottom']]) {
    const m = src.match(new RegExp('\\\\' + k + '(\\d+)')); if (m) page.margins[side] = Math.max(0.25, Math.min(3, +m[1] / 1440));
  }
  const info = {};
  const html = parseRtf(src, info);
  if (info.defaultFont) page.font = info.defaultFont;
  return { title: titleFromFile(file), html, page, warnings: [] };
}

// ---------- TXT / Markdown ----------
function importText(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const isMd = /\.(md|markdown)$/i.test(file);
  const inline = (s) => {
    let t = esc(s);
    if (isMd) t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>');
    return t;
  };
  const blocks = /\n\s*\n/.test(raw) ? raw.split(/\n\s*\n/) : raw.split('\n');
  const html = [];
  for (const b of blocks) {
    if (!b.trim()) continue;
    const lines = b.replace(/\n+$/, '').split('\n');
    if (isMd && /^#{1,6}\s/.test(b)) { const lvl = Math.min(3, b.match(/^#+/)[0].length); html.push(`<h${lvl}>${inline(b.replace(/^#+\s*/, ''))}</h${lvl}>`); continue; }
    if (isMd && lines.every(l => /^\s*[-*]\s+/.test(l))) { html.push('<ul>' + lines.map(l => `<li><p>${inline(l.replace(/^\s*[-*]\s+/, ''))}</p></li>`).join('') + '</ul>'); continue; }
    if (isMd && lines.every(l => /^\s*\d+[.)]\s+/.test(l))) { html.push('<ol>' + lines.map(l => `<li><p>${inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</p></li>`).join('') + '</ol>'); continue; }
    if (isMd && lines.every(l => /^>\s?/.test(l))) { html.push(`<blockquote><p>${lines.map(l => inline(l.replace(/^>\s?/, ''))).join('<br>')}</p></blockquote>`); continue; }
    if (b === '\f') { html.push('<hr class="q-page-break">'); continue; }
    html.push(`<p>${lines.map(inline).join('<br>')}</p>`);
  }
  return { title: titleFromFile(file), html: html.join('\n'), page: defaultPage(), warnings: [] };
}

async function importFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.docx') return { kind: 'doc', ...(await importDocx(file)) };
  if (ext === '.rtf') return { kind: 'doc', ...importRtf(file) };
  if (['.txt', '.md', '.markdown', '.text'].includes(ext)) return { kind: 'doc', ...importText(file) };
  if (ext === '.pdf') return { kind: 'pdf', title: titleFromFile(file), buffer: fs.readFileSync(file) };
  if (ext === '.doc') throw new Error('Old Word .doc files aren\u2019t supported. Open it in Word or Pages and save it as .docx first.');
  throw new Error(`Quill can\u2019t open ${ext || 'this kind of'} files. Supported: DOCX, PDF, RTF, TXT, Markdown.`);
}

module.exports = { importFile, parseRtf, defaultPage, PAGE_SIZES };
