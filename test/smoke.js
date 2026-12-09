const { _electron: electron } = require('playwright');
const path = require('path'); const fs = require('fs');
(async () => {
  const lib = '/tmp/qlib-smoke'; fs.rmSync(lib, { recursive: true, force: true });
  const app = await electron.launch({ args: [path.join(__dirname, '..'), '--no-sandbox'], env: { ...process.env, QUILL_LIBRARY: lib, QUILL_TEST: '1' } });
  const win = await app.firstWindow();
  const errs = [];
  win.on('console', m => { if (['error', 'warning'].includes(m.type())) errs.push(m.type() + ': ' + m.text()); });
  win.on('pageerror', e => errs.push('pageerror: ' + e.stack));
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForTimeout(1500);
  await win.screenshot({ path: '/tmp/qshots/1-home-empty.png' });
  await win.click('text=New document');
  await win.waitForTimeout(1200);
  await win.screenshot({ path: '/tmp/qshots/2-editor.png' });
  console.log(errs.join('\n') || 'no console errors');
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
