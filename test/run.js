// End-to-end tests: drives the real Electron app (headless under Xvfb) and checks the files on disk.
const { _electron: electron } = require('playwright');
const path = require('path'); const fs = require('fs');
const mammoth = require('mammoth'); const JSZip = require('jszip');
const { PDFDocument } = require('pdf-lib');
const { parseRtf } = require('../lib/importers');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const OUT = '/tmp/quill-test-out';
const LIB = '/tmp/quill-test-lib';
const SHOTS = '/tmp/qshots';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
fs.rmSync(LIB, { recursive: true, force: true }); fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
let failures = 0;
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log('PASS', name); }
  catch (e) { failures++; results.push(['FAIL', name, e.message]); console.log('FAIL', name, '\n   ', e.message.split('\n')[0]); }
}
const assert = (c, msg) => { if (!c) throw new Error(msg || 'assertion failed'); };
const libItem = (id) => JSON.parse(fs.readFileSync(path.join(LIB, 'items', id + '.json'), 'utf8'));
const libIndex = () => JSON.parse(fs.readFileSync(path.join(LIB, 'index.json'), 'utf8'));
const pdfText = (f) => { try { return execSync(`pdftotext -layout "${f}" -`, { encoding: 'utf8' }); } catch { return null; } };

async function launch() {
  const app = await electron.launch({ ...(process.env.QUILL_EXE ? { executablePath: process.env.QUILL_EXE, args: ['--no-sandbox'] } : { args: [ROOT, '--no-sandbox'] }), env: { ...process.env, QUILL_LIBRARY: LIB, QUILL_TEST: '1' } });
  const win = await app.firstWindow();
  win.errors = [];
  win.on('pageerror', e => win.errors.push(e.stack || e.message));
  win.on('console', m => { if (m.type() === 'error') win.errors.push(m.text()); });
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForSelector('.home');
  return { app, win };
}
const ev = (win, fn, arg) => win.evaluate(fn, arg);
const wait = (win, ms) => win.waitForTimeout(ms);
const MOD = 'Control';

(async () => {
  let { app, win } = await launch();
  let docId;

  await test('home dashboard renders with empty library', async () => {
    assert(await win.isVisible('text=Welcome to Quill'), 'welcome missing');
  });

  await test('create document, type, format, autosave to disk', async () => {
    await win.click('.page-head >> text=New document');
    await win.waitForSelector('.ed .ProseMirror');
    await win.fill('.title-input', 'Test essay');
    await win.click('.ProseMirror');
    await win.selectOption('.tb-select.style', 'h1');
    await win.keyboard.type('Opening heading');
    await win.keyboard.press('Enter');
    await win.keyboard.type('The alpha paragraph has ');
    await win.keyboard.press(`${MOD}+b`); await win.keyboard.type('bold text'); await win.keyboard.press(`${MOD}+b`);
    await win.keyboard.type(' and alpha again.');
    await win.keyboard.press('Enter');
    await win.keyboard.press(`${MOD}+i`); await win.keyboard.type('Italic line.'); await win.keyboard.press(`${MOD}+i`);
    await win.keyboard.press('Enter');
    await win.click('[aria-label="Align centre"]'); await win.keyboard.type('Centred line.');
    await win.keyboard.press('Enter');
    await win.click('[aria-label="Align left"]');
    await win.click('[aria-label="Bulleted list"]'); await win.keyboard.type('First bullet'); await win.keyboard.press('Enter'); await win.keyboard.type('Second bullet'); await win.keyboard.press('Enter'); await win.keyboard.press('Enter');
    await ev(win, () => P.current.onMenu('table'));
    await win.keyboard.type('Cell A');
    await ev(win, () => { const e = P.current.editor; e.commands.focus('end'); P.current.onMenu('page-break'); e.commands.insertContent('<p>After the break.</p>'); });
    await wait(win, 1800);
    docId = await ev(win, () => P.view.id);
    const item = libItem(docId);
    const s = JSON.stringify(item.content);
    assert(item.title === 'Test essay', 'title not saved: ' + item.title);
    for (const k of ['"heading"', '"bold"', '"italic"', '"textAlign":"center"', '"bulletList"', '"table"', '"pageBreak"', 'After the break']) assert(s.includes(k), 'missing ' + k);
    const meta = libIndex().items.find(i => i.id === docId);
    assert(meta.words >= 20, 'word count not saved: ' + meta.words);
    assert(await win.textContent('.save-state .t').then(t => t.startsWith('Saved')), 'status not Saved');
    await win.screenshot({ path: `${SHOTS}/10-editor-content.png` });
  });

  await test('font family, size, colour, highlight, line spacing, indent', async () => {
    await ev(win, () => {
      const e = P.current.editor;
      e.commands.setTextSelection({ from: 2, to: 9 });
      e.chain().setFontFamily('Palatino').setFontSize('18pt').setColor('#B3261E').setHighlight({ color: '#FFF0A0' }).setParagraphFormat({ lineHeight: '2', spaceAfter: 12 }).changeIndent(0.5).run();
    });
    await wait(win, 1500);
    const s = JSON.stringify(libItem(docId).content);
    for (const k of ['Palatino', '18pt', '#B3261E', 'highlight', '"lineHeight":"2"', '"spaceAfter":12', '"indent":0.5']) assert(s.includes(k), 'missing ' + k);
    await ev(win, () => P.current.onMenu('undo'));
    await wait(win, 200);
    const afterUndo = await ev(win, () => JSON.stringify(P.current.editor.getJSON()));
    assert(!afterUndo.includes('"indent":0.5') || !afterUndo.includes('Palatino'), 'undo did nothing');
    await ev(win, () => P.current.onMenu('redo'));
  });

  await test('find and replace (with match count and undo)', async () => {
    await ev(win, () => P.current.onMenu('find'));
    await win.fill('.findbar input[placeholder="Find"]', 'alpha');
    await wait(win, 150);
    const count = await win.textContent('.findbar .count');
    assert(count === '1 of 2', 'count was ' + count);
    assert(await win.locator('.find-hl').count() === 2, 'highlights not drawn');
    await win.fill('.findbar input[placeholder="Replace with"]', 'omega');
    await win.click('.findbar >> text=All');
    await wait(win, 150);
    const txt = await ev(win, () => P.current.editor.getText());
    assert(txt.includes('omega paragraph') && !txt.includes('alpha'), 'replace failed');
    await ev(win, () => P.current.onEscape());
  });

  await test('statistics and outline in inspector', async () => {
    await win.click('.inspector >> text=Statistics');
    const words = await win.textContent('.inspector .tile .v');
    assert(+words.replace(/,/g, '') > 15, 'words: ' + words);
    await win.click('.inspector >> text=Outline');
    assert(await win.isVisible('.outline-item >> text=Opening heading'), 'outline missing heading');
  });

  await test('on-screen pagination adds pages, header/footer and page numbers', async () => {
    await ev(win, () => {
      const e = P.current.editor;
      e.commands.focus('end');
      const para = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris. ';
      e.commands.insertContent(Array.from({ length: 30 }, (_, i) => `<p>${i + 1}. ${para}</p>`).join(''));
    });
    await wait(win, 800);
    const gaps = await win.locator('.q-gap').count();
    const pages = await ev(win, () => P.current.pages);
    assert(gaps >= 3 && pages >= 4, `gaps ${gaps} pages ${pages}`);
    const nums = await win.locator('.q-gap .hf').allTextContents();
    assert(nums.some(t => t.trim() === '2'), 'page numbers missing: ' + nums.join('|'));
    await ev(win, () => document.querySelector('.q-gap').scrollIntoView({ block: 'center' }));
    await wait(win, 300);
    await win.screenshot({ path: `${SHOTS}/11-page-gap.png` });
  });

  await test('page setup changes paper, margins, header/footer', async () => {
    await ev(win, () => P.current.onMenu('page-setup'));
    await win.selectOption('.dlg [data-k=size]', 'a4');
    await win.fill('.dlg [data-k=header]', 'Running header');
    await win.selectOption('.dlg [data-k=numberFormat]', 'page-n-of-N');
    await win.fill('.dlg [data-m=left]', '1.25'); await win.dispatchEvent('.dlg [data-m=left]', 'change');
    await win.screenshot({ path: `${SHOTS}/12-page-setup.png` });
    await win.click('.dlg >> text=Done');
    await wait(win, 1500);
    const p = libItem(docId).page;
    assert(p.size === 'a4' && p.width === 8.27 && p.header === 'Running header' && p.margins.left === 1.25 && p.numberFormat === 'page-n-of-N', JSON.stringify(p));
    const w = await ev(win, () => document.querySelector('.sheet').offsetWidth);
    assert(Math.abs(w - 794) < 2, 'sheet width ' + w);
    assert(await win.isVisible('.first-head >> text=Running header'), 'header not on page');
  });

  // ---------- export ----------
  const exp = (fmt, name, opts) => ev(win, ([f, p, o]) => P.current.exportTo(f, p, o), [fmt, path.join(OUT, name), opts || {}]);
  await test('export DOCX keeps headings, formatting, table, page setup, header, page numbers', async () => {
    const r = await exp('docx', 'essay.docx');
    assert(r && fs.existsSync(r.path), 'no file');
    const buf = fs.readFileSync(r.path);
    const html = (await mammoth.convertToHtml({ buffer: buf })).value;
    assert(/<h1>Opening heading<\/h1>/.test(html), 'heading lost');
    assert(/<strong>bold text<\/strong>/.test(html), 'bold lost');
    assert(/<table>/.test(html) && html.includes('Cell A'), 'table lost');
    assert(/<ul><li>First bullet/.test(html), 'list lost');
    const zip = await JSZip.loadAsync(buf);
    const doc = await zip.file('word/document.xml').async('string');
    assert(/w:pgSz w:w="11909" w:h="16834"|w:pgSz w:w="11909"|w:w="1190\d"/.test(doc), 'page size not A4');
    assert(doc.includes('w:type="page"'), 'page break missing');
    assert(doc.includes('w:jc w:val="center"'), 'alignment missing');
    assert(/Palatino/.test(doc) && /B3261E/i.test(doc), 'font/colour missing');
    const files = Object.keys(zip.files).join(' ');
    assert(/header\d?\.xml/.test(files) && /footer\d?\.xml/.test(files), 'header/footer parts missing');
    const footer = await zip.file(Object.keys(zip.files).find(f => /footer\d?\.xml$/.test(f))).async('string');
    assert(/PAGE/.test(footer) && /NUMPAGES/.test(footer), 'page number fields missing');
  });

  await test('export PDF has real pages, header text and page numbers', async () => {
    const r = await exp('pdf', 'essay.pdf');
    const buf = fs.readFileSync(r.path);
    assert(buf.slice(0, 4).toString() === '%PDF', 'not a pdf');
    const pdf = await PDFDocument.load(buf);
    assert(pdf.getPageCount() >= 4, 'pages ' + pdf.getPageCount());
    const { width, height } = pdf.getPage(0).getSize();
    assert(Math.abs(width - 595.4) < 2 && Math.abs(height - 841.7) < 2, `size ${width}x${height}`);
    const t = pdfText(r.path);
    if (t !== null) {
      assert(t.includes('Opening heading') && t.includes('Running header'), 'text/header missing');
      assert(/Page 1 of \d/.test(t), 'page numbers missing');
      assert(t.includes('Cell A'), 'table text missing');
    }
  });

  await test('export RTF and TXT', async () => {
    const r1 = await exp('rtf', 'essay.rtf');
    const rtf = fs.readFileSync(r1.path, 'latin1');
    assert(rtf.startsWith('{\\rtf1') && rtf.includes('\\paperw11909'), 'rtf header');
    const back = parseRtf(rtf);
    assert(back.replace(/<[^>]+>/g, '').includes('Opening heading') && back.includes('Palatino') && back.includes('<strong>') && back.includes('<table>'), 'rtf content');
    const r2 = await exp('txt', 'essay.txt');
    const txt = fs.readFileSync(r2.path, 'utf8');
    assert(txt.includes('Opening heading') && txt.includes('• First bullet') && txt.includes('omega paragraph'), 'txt content');
  });

  // ---------- import ----------
  const importAndOpen = async (file) => {
    await ev(win, (p) => P.importPaths([p]), path.join(FIX, file));
    await wait(win, 1200);
    return ev(win, () => P.view.id);
  };
  await test('import DOCX preserves headings, alignment, fonts, table, image, page break, page setup', async () => {
    const id = await importAndOpen('report.docx');
    await win.waitForSelector('.ed .ProseMirror');
    const item = libItem(id);
    const s = JSON.stringify(item.content);
    for (const k of ['Imported Heading One', '"textAlign":"center"', '"firstLine":0.5', 'Georgia', '16pt', '"table"', '"image"', '"pageBreak"', 'Second page']) assert(s.includes(k), 'missing ' + k);
    assert(item.page.size === 'a4' && item.page.font === 'Palatino' && item.page.header === 'Quarterly Report Header' && item.page.pageNumbers === 'footer-right', JSON.stringify(item.page));
    assert(libIndex().items.find(i => i.id === id).source === 'imported', 'not marked imported');
    await win.screenshot({ path: `${SHOTS}/13-imported-docx.png` });
    // edit the imported document directly and re-export
    await ev(win, () => { P.current.editor.commands.focus('end'); P.current.editor.commands.insertContent('<p>Edited after import.</p>'); });
    await wait(win, 1500);
    assert(JSON.stringify(libItem(id).content).includes('Edited after import'), 'edit not saved');
    const r = await exp('docx', 'report-edited.docx');
    const html = (await mammoth.convertToHtml({ buffer: fs.readFileSync(r.path) })).value;
    assert(html.includes('Imported Heading One') && html.includes('<img') && html.includes('Edited after import'), 're-export lost content');
  });

  await test('import RTF, TXT and Markdown', async () => {
    const a = await importAndOpen('letter.rtf');
    let s = JSON.stringify(libItem(a).content);
    for (const k of ['RTF Title', 'café', '—', '"italic"', '"bulletList"', '"table"', 'rgb(200, 0, 0)']) assert(s.includes(k) || s.includes(k.replace(/ /g, '')), 'rtf missing ' + k);
    const b = await importAndOpen('notes.txt');
    s = JSON.stringify(libItem(b).content);
    assert(s.includes('Second paragraph here') && s.includes('hardBreak'), 'txt');
    const c = await importAndOpen('readme.md');
    s = JSON.stringify(libItem(c).content);
    assert(s.includes('"heading"') && s.includes('"blockquote"') && s.includes('"bold"'), 'md');
  });

  await test('import PDF: view, annotate, export annotated copy, convert to editable', async () => {
    const id = await importAndOpen('brochure.pdf');
    await win.waitForSelector('.pdf-page canvas');
    await wait(win, 1500);
    assert(await win.locator('.pdf-page').count() === 2, 'page count');
    assert(await win.locator('.textLayer span').count() > 3, 'text layer missing');
    await win.click('.seg >> text=Note');
    const box = await win.locator('.pdf-page').first().boundingBox();
    await win.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.3);
    await win.keyboard.type('Check this figure');
    await win.click('.seg >> text=Highlight');
    await win.mouse.move(box.x + 60, box.y + 100); await win.mouse.down(); await win.mouse.move(box.x + 300, box.y + 130, { steps: 4 }); await win.mouse.up();
    await wait(win, 1200);
    const ann = libItem(id).annotations;
    assert(ann.length === 2 && ann.some(a => a.text === 'Check this figure'), 'annotations: ' + JSON.stringify(ann));
    await win.screenshot({ path: `${SHOTS}/14-pdf.png` });
    const r2 = await win.evaluate(async ([id, p]) => { const res = await quill.lib.get(id); return quill.exporter.annotatedPdf({ id, annotations: res.data.annotations, path: p }); }, [id, path.join(OUT, 'annotated.pdf')]);
    const t = pdfText(r2.path);
    if (t !== null) assert(t.includes('Check this figure') && t.includes('PDF Heading'), 'annotation not in exported pdf');
    await win.click('text=Convert to editable');
    await win.waitForSelector('.ed .ProseMirror');
    await wait(win, 800);
    const conv = libItem(await ev(win, () => P.view.id));
    const s = JSON.stringify(conv.content);
    assert(s.includes('PDF Heading') && s.includes('"heading"') && s.includes('"pageBreak"') && s.includes('generated PDF used for testing conversion'), 'conversion: ' + s.slice(0, 300));
  });

  // ---------- books ----------
  let bookId;
  await test('create book, write chapters, add part, word counts, goals', async () => {
    await ev(win, () => P.go({ screen: 'home', filter: 'home' }));
    await win.click('.page-head >> text=New book');
    const inputs = win.locator('.dlg input.input');
    await inputs.nth(0).fill('The Lighthouse');
    await inputs.nth(1).fill('A. Writer');
    await inputs.nth(2).fill('1000');
    await win.click('.dlg >> text=Create book');
    await win.waitForSelector('.bk-list');
    bookId = await ev(win, () => P.view.id);
    await win.click('.ProseMirror');
    await win.keyboard.type('It was a dark and stormy night on the rocky coast.');
    await win.click('.bk-add >> text=Chapter');
    await wait(win, 300); await win.keyboard.press('Enter');
    await win.click('.ProseMirror');
    await win.keyboard.type('Morning came slowly over the grey water and the keeper climbed the stairs.');
    await win.click('.bk-add >> text=Part'); await wait(win, 300);
    await win.keyboard.type('Part One'); await win.keyboard.press('Enter');
    await wait(win, 1600);
    const b = libItem(bookId);
    assert(b.items.length === 3 && b.items.filter(i => i.kind === 'chapter').length === 2, 'items ' + JSON.stringify(b.items.map(i => i.kind + ':' + i.title)));
    assert(b.items[0].words === 11 && b.items[1].words === 13, 'chapter words ' + b.items.map(i => i.words));
    const meta = libIndex().items.find(i => i.id === bookId);
    assert(meta.words === 24 && meta.goal === 1000, `book words ${meta.words} goal ${meta.goal}`);
    assert(b.history[Object.keys(b.history)[0]] === 24, 'history ' + JSON.stringify(b.history));
    await win.click('.inspector >> text=Goals');
    await win.screenshot({ path: `${SHOTS}/15-book.png` });
  });

  await test('reorder chapters with drag and drop', async () => {
    const before = libItem(bookId).items.map(i => i.title);
    await win.dragAndDrop('.bk-row:nth-child(3)', '.bk-row:nth-child(1)', { targetPosition: { x: 40, y: 4 } });
    await wait(win, 1600);
    const after = libItem(bookId).items.map(i => i.title);
    assert(after[0] === 'Part One' && after.length === 3, `before ${before} after ${after}`);
  });

  await test('switch chapters keeps each chapter separate', async () => {
    const ids = await ev(win, () => P.current.data.items.filter(i => i.kind === 'chapter').map(i => i.id));
    await win.click(`.bk-row[data-key="${ids[0]}"]`);
    await wait(win, 300);
    assert((await ev(win, () => P.current.editor.getText())).includes('dark and stormy'), 'chapter 1 content');
    await win.click(`.bk-row[data-key="${ids[1]}"]`);
    await wait(win, 300);
    assert((await ev(win, () => P.current.editor.getText())).includes('Morning came'), 'chapter 2 content');
  });

  await test('export whole book as one document (DOCX + PDF) with title page', async () => {
    const r = await exp('docx', 'book.docx', { titlePage: true, newPage: true });
    const html = (await mammoth.convertToHtml({ buffer: fs.readFileSync(r.path) })).value;
    const order = ['The Lighthouse', 'A. Writer', 'Part One', 'Chapter 1', 'dark and stormy', 'Chapter 2', 'Morning came'].map(k => html.indexOf(k));
    assert(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), 'order ' + order);
    const r2 = await exp('pdf', 'book.pdf', { titlePage: true, newPage: true });
    const pdf = await PDFDocument.load(fs.readFileSync(r2.path));
    assert(pdf.getPageCount() >= 4, 'book pdf pages ' + pdf.getPageCount());
    const { width } = pdf.getPage(0).getSize();
    assert(Math.abs(width - 432) < 2, 'trade size ' + width);
  });

  await test('focus mode and dark mode', async () => {
    await ev(win, () => P.current.onMenu('focus'));
    await wait(win, 500);
    assert(await ev(win, () => document.getElementById('app').classList.contains('focus')), 'focus not on');
    await win.screenshot({ path: `${SHOTS}/16-focus.png` });
    await ev(win, () => P.current.onEscape());
    await ev(win, () => P.toggleTheme());
    await wait(win, 600);
    assert(await ev(win, () => document.documentElement.dataset.mode) === 'dark', 'dark');
    await win.screenshot({ path: `${SHOTS}/17-dark-book.png` });
  });

  // ---------- dashboard management ----------
  await test('dashboard: search, rename, duplicate, folder, delete + undo, trash restore', async () => {
    await ev(win, () => P.go({ screen: 'home', filter: 'home' }));
    await wait(win, 500);
    await win.screenshot({ path: `${SHOTS}/18-dark-home.png` });
    await ev(win, () => P.toggleTheme());
    await wait(win, 400);
    await win.screenshot({ path: `${SHOTS}/19-home.png` });
    await win.fill('.search input', 'omega');
    await wait(win, 500);
    assert(await win.isVisible('text=Results for “omega”'), 'search heading');
    assert(await win.locator('.card .snippet mark').count() >= 1, 'search snippet');
    await win.fill('.search input', ''); await wait(win, 400);
    // rename via API used by the menu, duplicate, folders
    await ev(win, async (id) => { await quill.lib.update(id, { title: 'Renamed essay' }); const d = await quill.lib.duplicate(id); const f = await quill.folders.create('Drafts'); await quill.lib.update(d.id, { folderId: f.id }); await P.refresh(); P.rerender(); }, docId);
    await wait(win, 300);
    const idx = libIndex();
    assert(idx.items.find(i => i.id === docId).title === 'Renamed essay', 'rename');
    const dup = idx.items.find(i => i.title === 'Renamed essay copy');
    assert(dup && dup.folderId === idx.folders[0].id, 'duplicate/folder');
    await win.click('.sb-item >> text=Drafts');
    await wait(win, 300);
    assert(await win.locator('.card').count() === 1, 'folder view');
    // delete via card menu + undo
    await win.hover('.card-wrap'); await win.click('.card-more');
    await win.click('.pop >> text=Delete');
    await wait(win, 500);
    assert(libIndex().items.find(i => i.id === dup.id).deletedAt, 'not trashed');
    await win.click('.toast >> text=Undo');
    await wait(win, 400);
    assert(!libIndex().items.find(i => i.id === dup.id).deletedAt, 'undo failed');
    await ev(win, (id) => quill.lib.trash(id), dup.id);
    await ev(win, () => P.go({ screen: 'home', filter: 'trash' }));
    await wait(win, 300);
    assert(await win.locator('.card').count() === 1, 'trash view');
    await win.click('.card'); await win.click('.pop >> text=Restore');
    await wait(win, 300);
    assert(!libIndex().items.find(i => i.id === dup.id).deletedAt, 'restore failed');
  });

  await test('crash recovery restores unsaved changes', async () => {
    // simulate a crash: a journal newer than the last save
    const data = libItem(docId); data.content.content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Unsaved crash sentence.' }] });
    fs.writeFileSync(path.join(LIB, 'recovery', docId + '.json'), JSON.stringify({ savedAt: Date.now() + 1000, data }));
    await ev(win, (id) => P.open(id), docId);
    await win.waitForSelector('.ed .ProseMirror');
    await wait(win, 400);
    assert((await ev(win, () => P.current.editor.getText())).includes('Unsaved crash sentence'), 'not recovered');
    assert(await win.isVisible('.toast >> text=Recovered unsaved changes'), 'no recovery toast');
    await wait(win, 1600);
    assert(JSON.stringify(libItem(docId).content).includes('Unsaved crash sentence'), 'recovered text not saved');
  });

  await test('typing then quitting immediately still saves (flush on close)', async () => {
    await win.click('.ProseMirror');
    await ev(win, () => P.current.editor.commands.focus('end'));
    await win.keyboard.type(' Last words before quitting.');
    await app.close();
    const s = JSON.stringify(libItem(docId).content);
    assert(s.includes('Last words before quitting'), 'lost on close');
    ({ app, win } = await launch());
    assert(await win.isVisible('.card'), 'relaunch shows library');
  });

  await test('no renderer errors', async () => {
    assert(!win.errors.length, win.errors.join('\n'));
  });
  await app.close();
  console.log(`\n${results.length - failures}/${results.length} passed`);
  fs.writeFileSync('/tmp/quill-test-results.json', JSON.stringify(results, null, 1));
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
