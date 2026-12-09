// Apple continuous corners (squircles) using Figma's corner-smoothing maths, smoothing 0.6.
window.P = window.P || {};
(function (P) {
  const SMOOTH = 0.6;
  const rad = (d) => d * Math.PI / 180;

  function corner(r, s, w, h) {
    const max = Math.min(w, h) / 2;
    r = Math.min(r, max);
    let p = (1 + s) * r;
    if (p > max) { p = max; s = Math.max(0, p / r - 1); }
    const arcMeasure = 90 * (1 - s);
    const arc = Math.sin(rad(arcMeasure / 2)) * r * Math.SQRT2;
    const alpha = (90 - arcMeasure) / 2;
    const p34 = r * Math.tan(rad(alpha / 2));
    const beta = 45 * s;
    const c = p34 * Math.cos(rad(beta));
    const d = c * Math.tan(rad(beta));
    const b = (p - arc - c - d) / 3;
    const a = 2 * b;
    return { r, p, arc, a, b, c, d };
  }

  function path(w, h, radius, ox = 0, oy = 0) {
    if (!radius || w <= 0 || h <= 0) return `M${ox},${oy}H${ox + w}V${oy + h}H${ox}Z`;
    const k = corner(radius, SMOOTH, w, h);
    const { r, p, arc, a, b, c, d } = k;
    const f = (n) => +n.toFixed(3);
    return [
      `M${f(ox + w - p)},${f(oy)}`,
      `c${f(a)},0 ${f(a + b)},0 ${f(a + b + c)},${f(d)}`,
      `a${f(r)},${f(r)} 0 0 1 ${f(arc)},${f(arc)}`,
      `c${f(d)},${f(c)} ${f(d)},${f(b + c)} ${f(d)},${f(a + b + c)}`,
      `L${f(ox + w)},${f(oy + h - p)}`,
      `c0,${f(a)} 0,${f(a + b)} ${f(-d)},${f(a + b + c)}`,
      `a${f(r)},${f(r)} 0 0 1 ${f(-arc)},${f(arc)}`,
      `c${f(-c)},${f(d)} ${f(-(b + c))},${f(d)} ${f(-(a + b + c))},${f(d)}`,
      `L${f(ox + p)},${f(oy + h)}`,
      `c${f(-a)},0 ${f(-(a + b))},0 ${f(-(a + b + c))},${f(-d)}`,
      `a${f(r)},${f(r)} 0 0 1 ${f(-arc)},${f(-arc)}`,
      `c${f(-d)},${f(-c)} ${f(-d)},${f(-(b + c))} ${f(-d)},${f(-(a + b + c))}`,
      `L${f(ox)},${f(oy + p)}`,
      `c0,${f(-a)} 0,${f(-(a + b))} ${f(d)},${f(-(a + b + c))}`,
      `a${f(r)},${f(r)} 0 0 1 ${f(arc)},${f(-arc)}`,
      `c${f(c)},${f(-d)} ${f(b + c)},${f(-d)} ${f(a + b + c)},${f(-d)}`,
      'Z',
    ].join(' ');
  }

  function apply(el) {
    const w = el.offsetWidth, h = el.offsetHeight;
    if (!w || !h) return;
    const r = parseFloat(getComputedStyle(el).getPropertyValue('--sq')) || 0;
    const key = `${w}x${h}x${r}`;
    if (el._sqKey === key) return;
    el._sqKey = key;
    el.style.clipPath = `path('${path(w, h, r)}')`;
    el.classList.add('sq-on');
    if (el.classList.contains('sq-line')) {
      let svg = el.querySelector(':scope > .sq-outline');
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'sq-outline');
        svg.setAttribute('aria-hidden', 'true');
        svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
        el.appendChild(svg);
      }
      svg.setAttribute('width', w); svg.setAttribute('height', h);
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.firstChild.setAttribute('d', path(w - 1.5, h - 1.5, Math.max(0, r - 0.75), 0.75, 0.75));
    }
  }

  const ro = new ResizeObserver((entries) => { for (const e of entries) apply(e.target); });
  const seen = new WeakSet();
  function scan(root) {
    const list = root.matches && root.matches('.sq') ? [root] : [];
    if (root.querySelectorAll) list.push(...root.querySelectorAll('.sq'));
    for (const el of list) { if (!seen.has(el)) { seen.add(el); ro.observe(el); } apply(el); }
  }
  const mo = new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n); });
  document.addEventListener('DOMContentLoaded', () => { scan(document.body); mo.observe(document.body, { childList: true, subtree: true }); });
  P.squircle = { path, apply, scan };
})(window.P);
