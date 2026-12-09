const { _electron: electron } = require('playwright');
const path = require('path'); const fs = require('fs');
(async () => {
  const lib = '/tmp/qlib-smoke';
  const app = await electron.launch({ args: [path.join(__dirname, '..'), '--no-sandbox'], env: { ...process.env, QUILL_LIBRARY: lib, QUILL_TEST: '1' } });
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForTimeout(1200);
  await win.click('.card');
  await win.waitForTimeout(1000);
  console.log(await win.evaluate(() => [...document.querySelectorAll('*')].filter(e => { const cs = getComputedStyle(e); return /(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1); }).map(e => e.className + ' ' + e.scrollHeight + '/' + e.clientHeight + ' w' + e.scrollWidth + '/' + e.clientWidth).join('\n')));
  await app.close();
})();
