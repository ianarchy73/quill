// Shared UI kit: icons, elements, dialogs, menus, toasts, segmented controls, FLIP motion.
window.P = window.P || {};
(function (P) {
  P.reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- icons (SF Symbols-style line icons) ----------
  const I = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/><path d="M10 11v6M14 11v6"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    chevDown: '<path d="M6 9l6 6 6-6"/>',
    chevLeft: '<path d="M15 5l-7 7 7 7"/>',
    chevRight: '<path d="M9 5l7 7-7 7"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/>',
    folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
    home: '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>',
    import: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    more: '<circle cx="6" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18" cy="12" r="1.3" fill="currentColor"/>',
    grip: '<circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none"/>',
    alignLeft: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
    alignCenter: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
    alignRight: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
    alignJustify: '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
    bullets: '<circle cx="5" cy="7" r="1.2" fill="currentColor"/><circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="5" cy="17" r="1.2" fill="currentColor"/><path d="M9.5 7H20M9.5 12H20M9.5 17H20"/>',
    numbers: '<path d="M9.5 7H20M9.5 12H20M9.5 17H20"/><path d="M4 5.5l1.5-1V9M3.8 14.2c.3-.9 2.6-1 2.6.3 0 1-2.6 1.8-2.6 2.9h2.7" stroke-width="1.4"/>',
    indent: '<path d="M4 5h16M10 10h10M10 14h10M4 19h16M4 9.5l3 2.5-3 2.5"/>',
    outdent: '<path d="M4 5h16M10 10h10M10 14h10M4 19h16M7 9.5L4 12l3 2.5"/>',
    quote: '<path d="M6 17c-1.5 0-2.5-1.2-2.5-3 0-3.5 2-6.5 5-7.5M15 17c-1.5 0-2.5-1.2-2.5-3 0-3.5 2-6.5 5-7.5"/><path d="M8.5 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM17.5 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0z"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-5-5-8 8"/>',
    table: '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15M15 4.5v15"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    undo: '<path d="M9 7L4.5 11.5 9 16"/><path d="M5 11.5h9.5a5 5 0 0 1 0 10H12"/>',
    redo: '<path d="M15 7l4.5 4.5L15 16"/><path d="M19 11.5H9.5a5 5 0 0 0 0 10H12"/>',
    page: '<path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6"/>',
    pageBreak: '<path d="M6 3v5h12V3M6 21v-5h12v5"/><path d="M3 12h3M9 12h2M13 12h2M18 12h3"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    sidebar: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 4.5v15"/>',
    inspector: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M15 4.5v15"/>',
    share: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8"/><path d="M6 11H5v9.5h14V11h-1"/>',
    marker: '<path d="M14.5 4.5l5 5-8.5 8.5H6v-5z"/><path d="M4 21h16"/>',
    textColor: '<path d="M7 17L12 4.5 17 17M8.8 12.5h6.4"/>',
    pdf: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M8.5 16.5c2-1 4.5-4.5 4-7-.4-1.5-2-1-1.5.5.6 2 2.5 4.5 4.5 5 1.4.3 1.4-1 0-1-2.3 0-5.5 1.3-7 2.5z" stroke-width="1.2"/>',
    note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/>',
    cursor: '<path d="M6 3.5l12 7.5-5.5 1.5L10 18z"/>',
    zoomIn: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8.5 11h5M11 8.5v5"/>',
    zoomOut: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8.5 11h5"/>',
    restore: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
    move: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><path d="M10 13.5h6M13.5 11l2.5 2.5-2.5 2.5"/>',
    spacing: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M5 4v16M3 6l2-2 2 2M3 18l2 2 2-2"/>',
    divider: '<path d="M3 12h18"/><path d="M7 7h10M7 17h10" opacity=".4"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    edit: '<path d="M6 3h8l4 4v6"/><path d="M6 3v18h6"/><path d="M14 21l1-3 5-5 2 2-5 5z"/>',
    finder: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15M8 10v1M16 10v1M8 15c2.5 1.5 5.5 1.5 8 0"/>',
  };
  P.icon = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[name] || ''}</svg>`;

  P.h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  P.esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  P.fmt = (n) => (Math.round(n) || 0).toLocaleString('en-US');
  P.uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  P.today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  P.dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  P.timeAgo = (ts) => {
    if (!ts) return '';
    const s = (Date.now() - ts) / 1000;
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    const d = new Date(ts), now = new Date();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return `today, ${time}`;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `yesterday, ${time}`;
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  };
  P.COLORS = [
    ['Blue', '#3D7BE8'], ['Indigo', '#5E5CE6'], ['Purple', '#9B5DD6'], ['Pink', '#DB4C7E'],
    ['Orange', '#E8833A'], ['Green', '#3BA55C'], ['Teal', '#2E9EB3'], ['Graphite', '#6E6E73'],
  ];
  P.countWords = (text) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;

  // ---------- layer ----------
  const layer = () => document.getElementById('layer');

  // ---------- toast ----------
  P.toast = (msg, opts = {}) => {
    let box = document.querySelector('.toasts');
    if (!box) { box = P.h('<div class="toasts" role="status" aria-live="polite"></div>'); document.body.appendChild(box); }
    const t = P.h(`<div class="toast"><span>${P.esc(msg)}</span></div>`);
    if (opts.action) {
      const b = P.h(`<button>${P.esc(opts.action)}</button>`);
      b.onclick = () => { hide(); opts.onAction && opts.onAction(); };
      t.appendChild(b);
    }
    box.appendChild(t);
    let gone = false;
    const hide = () => { if (gone) return; gone = true; t.classList.add('out'); setTimeout(() => t.remove(), P.reduced() ? 0 : 230); };
    setTimeout(hide, opts.duration || 4500);
    return { hide };
  };

  // ---------- dialog ----------
  P.dialog = ({ title, lede, body, actions = [], wide, onOpen, onClose }) => {
    const opener = document.activeElement;
    const scrim = P.h(`<div class="scrim"><div class="sheet-wrap"><div class="dlg sq ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="dlg-t"><h2 id="dlg-t">${P.esc(title)}</h2>${lede ? `<p class="lede">${P.esc(lede)}</p>` : ''}<div class="dlg-body"></div><div class="actions"></div></div></div></div>`);
    const sheet = scrim.querySelector('.dlg');
    if (body) scrim.querySelector('.dlg-body').appendChild(body);
    if (!lede) sheet.querySelector('.dlg-body').style.marginTop = '12px';
    const act = scrim.querySelector('.actions');
    let closed = false;
    const close = (result) => {
      if (closed) return; closed = true;
      scrim.classList.remove('in'); scrim.classList.add('out');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => scrim.remove(), P.reduced() ? 0 : 210);
      if (opener && opener.focus) opener.focus();
      onClose && onClose(result);
    };
    for (const a of actions) {
      const b = P.h(`<button class="btn ${a.kind || ''} ${a.left ? 'left' : ''}">${P.esc(a.label)}</button>`);
      b.onclick = async () => { const r = a.onClick ? await a.onClick(b) : undefined; if (r !== false) close(a.result ?? r); };
      act.appendChild(b);
      if (a.default) b.dataset.default = '1';
    }
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
      if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
        const d = act.querySelector('[data-default]'); if (d) { e.preventDefault(); d.click(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) close(null); });
    layer().appendChild(scrim);
    requestAnimationFrame(() => {
      scrim.classList.add('in');
      const f = sheet.querySelector('input:not([type=checkbox]), select, textarea') || act.querySelector('[data-default]');
      if (f) f.focus();
      onOpen && onOpen(sheet);
    });
    return { close, sheet };
  };

  P.prompt = ({ title, lede, label, value = '', placeholder = '', okLabel = 'Save' }) => new Promise((resolve) => {
    const body = P.h(`<div><label class="field"><span class="field-label">${P.esc(label || 'Name')}</span><input class="input" placeholder="${P.esc(placeholder)}" value="${P.esc(value)}"></label></div>`);
    const input = body.querySelector('input');
    let result = null;
    P.dialog({
      title, lede, body,
      actions: [{ label: 'Cancel' }, { label: okLabel, kind: 'primary', default: true, onClick: () => {
        const v = input.value.trim();
        if (!v) { input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); input.focus(); return false; }
        result = v;
      } }],
      onOpen: () => input.select(),
      onClose: () => resolve(result),
    });
  });

  P.confirm = ({ title, lede, okLabel = 'OK', danger }) => new Promise((resolve) => {
    let ok = false;
    P.dialog({ title, lede, actions: [{ label: 'Cancel' }, { label: okLabel, kind: danger ? 'primary danger-fill' : 'primary', default: true, onClick: () => { ok = true; } }], onClose: () => resolve(ok) });
  });

  // ---------- popover menu ----------
  let openMenu = null;
  P.closeMenu = () => { if (openMenu) openMenu(); };
  // items: {label, icon, sc, onClick, danger, checked, disabled} | {sep:true} | {header} | {el}
  P.menu = (anchor, items, opts = {}) => {
    P.closeMenu();
    const wrap = P.h('<div class="pop-wrap"><div class="pop sq" role="menu"></div></div>');
    const pop = wrap.firstChild;
    const buttons = [];
    for (const it of items) {
      if (!it) continue;
      if (it.sep) { pop.appendChild(P.h('<div class="sep"></div>')); continue; }
      if (it.header) { pop.appendChild(P.h(`<div class="mh">${P.esc(it.header)}</div>`)); continue; }
      if (it.el) { pop.appendChild(it.el); continue; }
      const b = P.h(`<button class="mi ${it.danger ? 'danger' : ''}" role="menuitem" ${it.disabled ? 'disabled' : ''}>${it.checked !== undefined ? `<span class="ck">${it.checked ? P.icon('check', 's14') : ''}</span>` : ''}${it.icon ? P.icon(it.icon, 's16') : ''}<span>${P.esc(it.label)}</span>${it.sc ? `<span class="sc">${P.esc(it.sc)}</span>` : ''}</button>`);
      b.onclick = (e) => { e.stopPropagation(); close(); it.onClick && it.onClick(); };
      pop.appendChild(b); buttons.push(b);
    }
    layer().appendChild(wrap);
    const r = anchor.getBoundingClientRect();
    const mw = wrap.offsetWidth, mh = wrap.offsetHeight;
    let x = opts.align === 'right' ? r.right - mw : r.left;
    let y = r.bottom + 6;
    if (opts.at) { x = opts.at.x; y = opts.at.y; }
    x = Math.max(8, Math.min(x, innerWidth - mw - 8));
    if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 6);
    wrap.style.left = x + 'px'; wrap.style.top = y + 'px';
    if (opts.align === 'right') wrap.style.transformOrigin = 'top right';
    anchor.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => wrap.classList.add('in'));
    let kb = -1;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus && anchor.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!buttons.length) return;
        kb = (kb + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons.forEach((b, i) => b.classList.toggle('kb', i === kb)); buttons[kb].focus();
      }
    };
    const onDown = (e) => { if (!wrap.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
    function close() {
      if (!wrap.isConnected) return;
      anchor.setAttribute('aria-expanded', 'false');
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown, true);
      wrap.classList.remove('in');
      setTimeout(() => wrap.remove(), P.reduced() ? 0 : 160);
      openMenu = null;
      opts.onClose && opts.onClose();
    }
    setTimeout(() => { document.addEventListener('keydown', onKey, true); document.addEventListener('mousedown', onDown, true); });
    openMenu = close;
    return { close, el: pop };
  };

  // ---------- segmented control ----------
  P.seg = (options, value, onChange, cls = '') => {
    const el = P.h(`<div class="seg ${cls}" role="group"><span class="thumb"></span></div>`);
    const thumb = el.firstChild;
    const btns = options.map(([v, label]) => {
      const b = P.h(`<button type="button" aria-pressed="${v === value}">${P.esc(label)}</button>`);
      b.onclick = () => { set(v); onChange && onChange(v); };
      el.appendChild(b); return [v, b];
    });
    let first = true;
    const place = () => {
      const cur = btns.find(([v]) => v === value);
      if (!cur) { thumb.style.opacity = 0; return; }
      if (!cur[1].offsetWidth) return;
      if (first) { thumb.style.transition = 'none'; requestAnimationFrame(() => requestAnimationFrame(() => { thumb.style.transition = ''; })); first = false; }
      thumb.style.opacity = 1;
      thumb.style.width = cur[1].offsetWidth + 'px';
      thumb.style.transform = `translateX(${cur[1].offsetLeft}px)`;
    };
    function set(v) { value = v; btns.forEach(([bv, b]) => b.setAttribute('aria-pressed', String(bv === v))); place(); }
    new ResizeObserver(place).observe(el);
    el.set = set; el.get = () => value;
    return el;
  };

  // ---------- FLIP ----------
  P.flip = (container, mutate) => {
    const before = new Map();
    for (const el of container.querySelectorAll('[data-key]')) before.set(el.dataset.key, el.getBoundingClientRect());
    mutate();
    if (P.reduced()) return;
    let fresh = 0;
    for (const el of container.querySelectorAll('[data-key]')) {
      const a = before.get(el.dataset.key);
      const b = el.getBoundingClientRect();
      if (!a) {
        if (fresh < 10) { el.style.animationDelay = (fresh++ * 22) + 'ms'; el.classList.add('bloom'); el.addEventListener('animationend', () => { el.classList.remove('bloom'); el.style.animationDelay = ''; }, { once: true }); }
        continue;
      }
      const dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  };

  // ---------- number count-up ----------
  P.countUp = (el, to, fmt = P.fmt) => {
    const from = +(el.dataset.v || 0);
    el.dataset.v = to;
    if (P.reduced() || from === to) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), dur = 520;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  P.transition = (fn) => {
    if (document.startViewTransition && !P.reduced()) document.startViewTransition(fn);
    else fn();
  };
})(window.P);
