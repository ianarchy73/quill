// Exporters: TipTap JSON (+ page settings) -> DOCX / RTF / TXT buffers.
const D = require('docx');

// ---------- helpers ----------
function hexColor(c) {
  if (!c) return null;
  c = String(c).trim();
  let m = c.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split('').map(x => x + x).join('').toUpperCase();
  m = c.match(/^#([0-9a-f]{6})/i);
  if (m) return m[1].toUpperCase();
  m = c.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  if (m) return [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('').toUpperCase();
  return null;
}
function pt(v) { // "14pt" | "18px" | 14 -> points
  if (v == null || v === '') return null;
  const n = parseFloat(v);
  if (isNaN(n)) return null;
  return /px$/.test(String(v)) ? n * 0.75 : n;
}
function cleanFont(f) { return f ? String(f).split(',')[0].replace(/["']/g, '').trim() : null; }

function decodeDataUri(src) {
  const m = /^data:image\/([\w.+-]+);base64,(.*)$/s.exec(src || '');
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  let type = m[1].toLowerCase();
  if (type === 'jpeg') type = 'jpg';
  return { type, buf, size: imageSize(buf, type) };
}
function imageSize(b, type) {
  try {
    if (type === 'png') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (type === 'gif') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
    if (type === 'bmp') return { w: b.readInt32LE(18), h: Math.abs(b.readInt32LE(22)) };
    if (type === 'jpg') {
      let i = 2;
      while (i < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const marker = b[i + 1];
        const len = b.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
        i += 2 + len;
      }
    }
  } catch {}
  return { w: 400, h: 300 };
}
function contentWidthPx(page) { return (page.width - page.margins.left - page.margins.right) * 96; }
function imageDisplaySize(node, img, page) {
  const maxW = contentWidthPx(page);
  let w = parseFloat(node.attrs.width) || img.size.w;
  let h = img.size.h * (w / img.size.w);
  if (w > maxW) { h *= maxW / w; w = maxW; }
  return { w: Math.round(w), h: Math.round(h) };
}

function splitSections(json) {
  const sections = [[]];
  for (const n of json.content || []) {
    if (n.type === 'sectionBreak') sections.push([]);
    else sections[sections.length - 1].push(n);
  }
  return sections;
}

// ---------- DOCX ----------
const ALIGN = { left: D.AlignmentType.LEFT, center: D.AlignmentType.CENTER, right: D.AlignmentType.RIGHT, justify: D.AlignmentType.JUSTIFIED };
const HEADINGS = [null, D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3, D.HeadingLevel.HEADING_4, D.HeadingLevel.HEADING_5, D.HeadingLevel.HEADING_6];

function docxRuns(nodes, page) {
  const out = [];
  for (const n of nodes || []) {
    if (n.type === 'hardBreak') { out.push(new D.TextRun({ break: 1 })); continue; }
    if (n.type === 'image') { const r = docxImage(n, page); if (r) out.push(r); continue; }
    if (n.type !== 'text') continue;
    const o = { text: n.text };
    let link = null;
    for (const m of n.marks || []) {
      if (m.type === 'bold') o.bold = true;
      else if (m.type === 'italic') o.italics = true;
      else if (m.type === 'underline') o.underline = {};
      else if (m.type === 'strike') o.strike = true;
      else if (m.type === 'textStyle') {
        const c = hexColor(m.attrs.color); if (c) o.color = c;
        const f = cleanFont(m.attrs.fontFamily); if (f) o.font = f;
        const s = pt(m.attrs.fontSize); if (s) o.size = Math.round(s * 2);
      } else if (m.type === 'highlight') {
        o.shading = { type: D.ShadingType.CLEAR, color: 'auto', fill: hexColor(m.attrs && m.attrs.color) || 'FFF3A3' };
      } else if (m.type === 'link') link = m.attrs.href;
    }
    if (link) { o.style = 'Hyperlink'; out.push(new D.ExternalHyperlink({ link, children: [new D.TextRun(o)] })); }
    else out.push(new D.TextRun(o));
  }
  return out;
}
function docxImage(n, page) {
  const img = decodeDataUri(n.attrs.src);
  if (!img || !['png', 'jpg', 'gif', 'bmp'].includes(img.type)) return null;
  const { w, h } = imageDisplaySize(n, img, page);
  return new D.ImageRun({ type: img.type, data: img.buf, transformation: { width: w, height: h }, altText: n.attrs.alt ? { title: n.attrs.alt, description: n.attrs.alt, name: n.attrs.alt } : undefined });
}
function paraOpts(attrs = {}) {
  const o = {};
  if (attrs.textAlign && ALIGN[attrs.textAlign]) o.alignment = ALIGN[attrs.textAlign];
  const spacing = {};
  if (attrs.lineHeight) { spacing.line = Math.round(parseFloat(attrs.lineHeight) * 240); spacing.lineRule = D.LineRuleType.AUTO; }
  if (attrs.spaceBefore != null && attrs.spaceBefore !== '') spacing.before = Math.round(+attrs.spaceBefore * 20);
  if (attrs.spaceAfter != null && attrs.spaceAfter !== '') spacing.after = Math.round(+attrs.spaceAfter * 20);
  if (Object.keys(spacing).length) o.spacing = spacing;
  const indent = {};
  if (+attrs.indent) indent.left = Math.round(+attrs.indent * 1440);
  if (+attrs.firstLine) indent.firstLine = Math.round(+attrs.firstLine * 1440);
  if (Object.keys(indent).length) o.indent = indent;
  return o;
}

function docxBlocks(nodes, ctx, extra = {}) {
  const out = [];
  for (const n of nodes || []) {
    switch (n.type) {
      case 'paragraph':
        out.push(new D.Paragraph({ ...paraOpts(n.attrs), ...extra, children: docxRuns(n.content, ctx.page) }));
        break;
      case 'heading':
        out.push(new D.Paragraph({ ...paraOpts(n.attrs), ...extra, heading: HEADINGS[n.attrs.level] || HEADINGS[1], children: docxRuns(n.content, ctx.page) }));
        break;
      case 'blockquote':
        out.push(...docxBlocks(n.content, ctx, { ...extra, style: 'QuillQuote' }));
        break;
      case 'bulletList':
      case 'orderedList': {
        const level = (extra.numbering ? extra.numbering.level + 1 : 0);
        const reference = n.type === 'bulletList' ? 'q-bullets' : 'q-numbers';
        const instance = n.type === 'orderedList' ? ++ctx.listInstance : 0;
        for (const li of n.content || []) {
          let first = true;
          for (const child of li.content || []) {
            if (child.type === 'paragraph' || child.type === 'heading') {
              out.push(new D.Paragraph({
                ...paraOpts(child.attrs),
                ...(first ? { numbering: { reference, level: Math.min(level, 8), instance } } : { indent: { left: 720 * (level + 1) } }),
                children: docxRuns(child.content, ctx.page),
              }));
              first = false;
            } else {
              out.push(...docxBlocks([child], ctx, { numbering: { reference, level } }));
            }
          }
        }
        break;
      }
      case 'table': {
        const rows = (n.content || []).map(r => new D.TableRow({
          tableHeader: (r.content || []).every(c => c.type === 'tableHeader'),
          children: (r.content || []).map(c => new D.TableCell({
            columnSpan: c.attrs.colspan > 1 ? c.attrs.colspan : undefined,
            rowSpan: c.attrs.rowspan > 1 ? c.attrs.rowspan : undefined,
            shading: c.type === 'tableHeader' ? { type: D.ShadingType.CLEAR, color: 'auto', fill: 'F2F2F2' } : undefined,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            children: (() => { const b = docxBlocks(c.content, ctx); return b.length ? b : [new D.Paragraph('')]; })(),
          })),
        }));
        if (rows.length) out.push(new D.Table({ rows, width: { size: 100, type: D.WidthType.PERCENTAGE } }));
        break;
      }
      case 'image': {
        const r = docxImage(n, ctx.page);
        if (r) out.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [r] }));
        break;
      }
      case 'horizontalRule':
        out.push(new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } }, children: [] }));
        break;
      case 'pageBreak':
        out.push(new D.Paragraph({ children: [new D.PageBreak()] }));
        break;
      default:
        if (n.content) out.push(...docxBlocks(n.content, ctx, extra));
    }
  }
  return out;
}

function hfParagraphs(text, numbers, kind, format) {
  const paras = [];
  const showNum = numbers && numbers.startsWith(kind);
  const align = showNum ? (numbers.endsWith('right') ? D.AlignmentType.RIGHT : D.AlignmentType.CENTER) : D.AlignmentType.CENTER;
  if (text) paras.push(new D.Paragraph({ alignment: showNum ? D.AlignmentType.CENTER : align, children: [new D.TextRun({ text, size: 18, color: '666666' })] }));
  if (showNum) {
    const children = [];
    if (format === 'page-n' || format === 'page-n-of-N') children.push(new D.TextRun({ text: 'Page ', size: 18, color: '666666' }));
    children.push(new D.TextRun({ children: [D.PageNumber.CURRENT], size: 18, color: '666666' }));
    if (format === 'page-n-of-N') children.push(new D.TextRun({ text: ' of ', size: 18, color: '666666' }), new D.TextRun({ children: [D.PageNumber.TOTAL_PAGES], size: 18, color: '666666' }));
    paras.push(new D.Paragraph({ alignment: align, children }));
  }
  return paras;
}

async function toDocx(json, page, title) {
  const ctx = { page, listInstance: 0 };
  const font = cleanFont(page.font) || 'Georgia';
  const base = page.fontSize || 12;
  const header = hfParagraphs(page.header, page.pageNumbers, 'header', page.numberFormat);
  const footer = hfParagraphs(page.footer, page.pageNumbers, 'footer', page.numberFormat);
  const sectionProps = {
    page: {
      size: { width: Math.round(page.width * 1440), height: Math.round(page.height * 1440) },
      margin: {
        top: Math.round(page.margins.top * 1440), right: Math.round(page.margins.right * 1440),
        bottom: Math.round(page.margins.bottom * 1440), left: Math.round(page.margins.left * 1440),
        header: Math.round(page.margins.top * 1440 / 2), footer: Math.round(page.margins.bottom * 1440 / 2),
      },
    },
  };
  const sections = splitSections(json).map((nodes, i) => ({
    properties: { ...sectionProps, ...(i > 0 ? { type: D.SectionType.NEXT_PAGE } : {}) },
    headers: header.length ? { default: new D.Header({ children: header }) } : undefined,
    footers: footer.length ? { default: new D.Footer({ children: footer }) } : undefined,
    children: (() => { const b = docxBlocks(nodes, ctx); return b.length ? b : [new D.Paragraph('')]; })(),
  }));
  const headingStyle = (size, before) => ({ run: { font, size: Math.round(size * 2), bold: false, color: '1D1D1F' }, paragraph: { spacing: { before: before * 20, after: 6 * 20 }, keepNext: true } });
  const doc = new D.Document({
    title: title || 'Untitled', creator: 'Quill',
    styles: {
      default: {
        document: { run: { font, size: Math.round(base * 2) }, paragraph: { spacing: { line: Math.round((page.lineHeight || 1.5) * 240), lineRule: D.LineRuleType.AUTO, after: Math.round((page.paraAfter ?? 8) * 20) }, ...(page.firstLineIndent ? { indent: { firstLine: Math.round(page.firstLineIndent * 1440) } } : {}) } },
        heading1: headingStyle(base * 2, 24), heading2: headingStyle(base * 1.5, 18), heading3: headingStyle(base * 1.25, 14),
        heading4: headingStyle(base * 1.1, 12), heading5: headingStyle(base, 10), heading6: headingStyle(base, 10),
      },
      paragraphStyles: [{ id: 'QuillQuote', name: 'Quote', basedOn: 'Normal', next: 'Normal', run: { italics: true, color: '555555' }, paragraph: { indent: { left: 720, right: 360 }, border: { left: { style: D.BorderStyle.SINGLE, size: 12, color: 'CCCCCC', space: 12 } } } }],
    },
    numbering: {
      config: [
        { reference: 'q-bullets', levels: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(l => ({ level: l, format: D.LevelFormat.BULLET, text: ['\u2022', '\u25e6', '\u25aa'][l % 3], alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })) },
        { reference: 'q-numbers', levels: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(l => ({ level: l, format: [D.LevelFormat.DECIMAL, D.LevelFormat.LOWER_LETTER, D.LevelFormat.LOWER_ROMAN][l % 3], text: `%${l + 1}.`, alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })) },
      ],
    },
    sections,
  });
  return D.Packer.toBuffer(doc);
}

// ---------- RTF ----------
function rtfEsc(s) {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (ch === '\n') out += '\\line ';
    else if (ch === '\t') out += '\\tab ';
    else if (c > 127) {
      if (c > 0xffff) { const s2 = String.fromCodePoint(c); for (let k = 0; k < 2; k++) { let u = s2.charCodeAt(k); if (u > 32767) u -= 65536; out += `\\u${u}?`; } }
      else out += `\\u${c > 32767 ? c - 65536 : c}?`;
    } else out += ch;
  }
  return out;
}

function toRtf(json, page) {
  const fonts = [cleanFont(page.font) || 'Georgia'];
  const colors = [];
  const fontIdx = (f) => { f = cleanFont(f); if (!f) return 0; let i = fonts.indexOf(f); if (i < 0) { fonts.push(f); i = fonts.length - 1; } return i; };
  const colorIdx = (c) => { const h = hexColor(c); if (!h) return 0; let i = colors.indexOf(h); if (i < 0) { colors.push(h); i = colors.length - 1; } return i + 1; };
  const base = Math.round((page.fontSize || 12) * 2);
  const runs = (nodes, extra = '') => (nodes || []).map(n => {
    if (n.type === 'hardBreak') return '\\line ';
    if (n.type === 'image') return rtfImage(n);
    if (n.type !== 'text') return '';
    let pre = extra;
    for (const m of n.marks || []) {
      if (m.type === 'bold') pre += '\\b';
      else if (m.type === 'italic') pre += '\\i';
      else if (m.type === 'underline') pre += '\\ul';
      else if (m.type === 'strike') pre += '\\strike';
      else if (m.type === 'highlight') pre += `\\highlight${colorIdx(m.attrs && m.attrs.color || '#FFF3A3')}`;
      else if (m.type === 'textStyle') {
        if (m.attrs.color) pre += `\\cf${colorIdx(m.attrs.color)}`;
        if (m.attrs.fontFamily) pre += `\\f${fontIdx(m.attrs.fontFamily)}`;
        const s = pt(m.attrs.fontSize); if (s) pre += `\\fs${Math.round(s * 2)}`;
      }
    }
    return pre ? `{${pre} ${rtfEsc(n.text)}}` : rtfEsc(n.text);
  }).join('');
  const rtfImage = (n) => {
    const img = decodeDataUri(n.attrs.src);
    if (!img || !['png', 'jpg'].includes(img.type)) return '';
    const { w, h } = imageDisplaySize(n, img, page);
    return `{\\pict\\${img.type === 'png' ? 'pngblip' : 'jpegblip'}\\picw${img.size.w}\\pich${img.size.h}\\picwgoal${w * 15}\\pichgoal${h * 15} ${img.buf.toString('hex')}}`;
  };
  const pfmt = (a = {}) => {
    let s = '';
    s += { center: '\\qc', right: '\\qr', justify: '\\qj' }[a.textAlign] || '\\ql';
    const lh = a.lineHeight || page.lineHeight || 1.5;
    s += `\\sl${Math.round(lh * 240)}\\slmult1`;
    const after = a.spaceAfter != null && a.spaceAfter !== '' ? +a.spaceAfter : (page.paraAfter ?? 8);
    s += `\\sa${Math.round(after * 20)}`;
    if (a.spaceBefore) s += `\\sb${Math.round(+a.spaceBefore * 20)}`;
    if (+a.indent) s += `\\li${Math.round(+a.indent * 1440)}`;
    const fi = +a.firstLine || page.firstLineIndent || 0;
    if (fi) s += `\\fi${Math.round(fi * 1440)}`;
    return s;
  };
  const blocks = (nodes, ctx = {}) => (nodes || []).map(n => {
    switch (n.type) {
      case 'paragraph': return `\\pard\\plain${ctx.intbl ? '\\intbl' : ''}${pfmt(n.attrs)}${ctx.li ? `\\li${ctx.li}` : ''}\\f0\\fs${base} ${runs(n.content, ctx.quote ? '\\i' : '')}${ctx.intbl ? '' : '\\par'}\n`;
      case 'heading': {
        const size = Math.round(base * [0, 2, 1.5, 1.25, 1.1, 1, 1][n.attrs.level]);
        return `\\pard\\plain\\outlinelevel${n.attrs.level - 1}${pfmt({ ...n.attrs, spaceBefore: n.attrs.spaceBefore || 12 })}\\keepn\\f0\\fs${size}\\b ${runs(n.content)}\\par\n`;
      }
      case 'blockquote': return blocks(n.content, { ...ctx, li: 720, quote: true });
      case 'bulletList': case 'orderedList': {
        const lvl = (ctx.level || 0);
        let num = n.attrs && n.attrs.start || 1;
        return (n.content || []).map(li => (li.content || []).map((c, k) => {
          if (c.type === 'paragraph' && k === 0) {
            const marker = n.type === 'bulletList' ? '\\u8226?' : `${num++}.`;
            return `\\pard\\plain${pfmt(c.attrs)}\\li${720 * (lvl + 1)}\\fi-360\\f0\\fs${base} {${marker}\\tab}${runs(c.content)}\\par\n`;
          }
          return blocks([c], { ...ctx, level: lvl + 1, li: 720 * (lvl + 1) });
        }).join('')).join('');
      }
      case 'table': {
        const rows = n.content || [];
        const cols = Math.max(1, ...rows.map(r => (r.content || []).reduce((a, c) => a + (c.attrs.colspan || 1), 0)));
        const cw = Math.round(((page.width - page.margins.left - page.margins.right) * 1440) / cols);
        return rows.map(r => {
          let x = 0;
          const defs = (r.content || []).map(c => { x += cw * (c.attrs.colspan || 1); return `\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx${x}`; }).join('');
          const cells = (r.content || []).map(c => blocks(c.content, { intbl: true }).replace(/\n$/, '') + '\\cell ').join('');
          return `\\trowd\\trgaph108${defs}\n${cells}\\row\n`;
        }).join('') + '\\pard\n';
      }
      case 'image': return `\\pard\\qc ${rtfImage(n)}\\par\n`;
      case 'horizontalRule': return '\\pard\\brdrb\\brdrs\\brdrw10\\brsp20 \\par\n';
      case 'pageBreak': return '\\page\n';
      case 'sectionBreak': return '\\sect\\sectd\n';
      default: return n.content ? blocks(n.content, ctx) : '';
    }
  }).join('');
  const body = blocks(json.content);
  const hf = (kind) => {
    const text = page[kind];
    const num = page.pageNumbers && page.pageNumbers.startsWith(kind);
    if (!text && !num) return '';
    const align = num && page.pageNumbers.endsWith('right') ? '\\qr' : '\\qc';
    let numStr = '';
    if (num) {
      const field = (inst) => `{\\field{\\*\\fldinst ${inst}}{\\fldrslt 1}}`;
      numStr = page.numberFormat === 'page-n-of-N' ? `Page ${field('PAGE')} of ${field('NUMPAGES')}` : page.numberFormat === 'page-n' ? `Page ${field('PAGE')}` : field('PAGE');
    }
    return `{\\${kind}\\pard\\plain\\qc\\fs18 ${rtfEsc(text || '')}${text && num ? '\\par\\pard' + align + '\\fs18 ' : ''}${numStr}\\par}\n`;
  };
  const head = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1\n{\\fonttbl${fonts.map((f, i) => `{\\f${i} ${f};}`).join('')}}\n{\\colortbl;${colors.map(h => `\\red${parseInt(h.slice(0, 2), 16)}\\green${parseInt(h.slice(2, 4), 16)}\\blue${parseInt(h.slice(4, 6), 16)};`).join('')}}\n`;
  const geo = `\\paperw${Math.round(page.width * 1440)}\\paperh${Math.round(page.height * 1440)}\\margl${Math.round(page.margins.left * 1440)}\\margr${Math.round(page.margins.right * 1440)}\\margt${Math.round(page.margins.top * 1440)}\\margb${Math.round(page.margins.bottom * 1440)}\n`;
  return Buffer.from(head + geo + hf('header') + hf('footer') + body + '}', 'latin1');
}

// ---------- TXT ----------
function toText(json) {
  const inline = (nodes) => (nodes || []).map(n => n.type === 'text' ? n.text : n.type === 'hardBreak' ? '\n' : n.type === 'image' ? (n.attrs.alt ? `[Image: ${n.attrs.alt}]` : '[Image]') : '').join('');
  const blocks = (nodes, indent = '') => {
    const out = [];
    for (const n of nodes || []) {
      switch (n.type) {
        case 'paragraph': out.push(indent + inline(n.content)); break;
        case 'heading': out.push(inline(n.content)); break;
        case 'blockquote': out.push(blocks(n.content, indent + '    ')); break;
        case 'bulletList': case 'orderedList': {
          let k = n.attrs && n.attrs.start || 1;
          out.push((n.content || []).map(li => {
            const [first, ...rest] = li.content || [];
            const marker = n.type === 'bulletList' ? '\u2022 ' : `${k++}. `;
            const head = indent + marker + (first ? inline(first.content) : '');
            const tail = rest.length ? '\n' + blocks(rest, indent + '   ') : '';
            return head + tail;
          }).join('\n'));
          break;
        }
        case 'table': out.push((n.content || []).map(r => (r.content || []).map(c => blocks(c.content).replace(/\n+/g, ' ')).join('\t')).join('\n')); break;
        case 'image': out.push(inline([n])); break;
        case 'horizontalRule': out.push('* * *'); break;
        case 'pageBreak': case 'sectionBreak': out.push('\f'); break;
        default: if (n.content) out.push(blocks(n.content, indent));
      }
    }
    return out.join('\n\n');
  };
  return Buffer.from(blocks(json.content).replace(/\n\n\f\n\n/g, '\n\n\f') + '\n', 'utf8');
}

module.exports = { toDocx, toRtf, toText, hexColor };
