const { _electron: electron } = require('playwright');
const path = require('path'); const fs = require('fs');
(async () => {
  const lib = '/tmp/qlib-probe'; fs.rmSync(lib, { recursive: true, force: true });
  const app = await electron.launch({ args: [path.join(__dirname, '..'), '--no-sandbox'], env: { ...process.env, QUILL_LIBRARY: lib, QUILL_TEST: '1' } });
  const win = await app.firstWindow();
  win.on('pageerror', e => console.log('ERR', e.message));
  win.on('console', m => console.log('console', m.text()));
  await win.waitForSelector('.home');
  await win.click('.page-head >> text=New document');
  await win.waitForSelector('.ed .ProseMirror');
  console.log(await win.evaluate(() => { const e = P.current.editor; e.commands.insertContent('<p>hello</p>'); const names = Object.keys(e.commands).filter(k => /Break/.test(k)); let r; try { r = e.commands.insertPageBreak(); } catch (x) { r = 'throw ' + x.message; } return JSON.stringify({ names, r, json: e.getJSON() }); }));
  await app.close();
})();
