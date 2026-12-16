// Injected into every page the recorder visits (before the page's own scripts run).
// Draws the cursor, click ripples, highlight rings and chapter labels. Everything lives in
// the browser's top layer (popover) so it stays above modal <dialog>s, and is built with
// DOM/CSSOM calls so a strict Content-Security-Policy does not block it.
(() => {
  if (window.__vo) return;
  const ACCENT = '__ACCENT__';
  const raise = (el) => {
    el.popover = 'manual';
    if (!el.isConnected) document.documentElement.appendChild(el);
    try { el.hidePopover(); } catch { /* not shown yet */ }
    el.showPopover();
  };
  const box = (style) => {
    const el = document.createElement('div');
    Object.assign(el.style, { position: 'fixed', inset: 'auto', margin: '0', padding: '0', border: '0', background: 'transparent', overflow: 'visible', pointerEvents: 'none', left: '0', top: '0' }, style);
    return el;
  };
  let cursor = null;
  let pos = { x: innerWidth / 2, y: innerHeight / 2 };
  const ensureCursor = () => {
    if (cursor && cursor.isConnected) return cursor;
    cursor = box({ transform: `translate(${pos.x}px,${pos.y}px)`, filter: 'drop-shadow(0 2px 3px rgba(0,0,0,.4))' });
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '28'); svg.setAttribute('height', '28'); svg.setAttribute('viewBox', '0 0 24 24');
    svg.style.display = 'block';
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M3 2l7.5 19 2.6-7.9L21 10.5z');
    path.setAttribute('fill', '#fff'); path.setAttribute('stroke', '#111'); path.setAttribute('stroke-width', '1.6'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    cursor.appendChild(svg);
    raise(cursor);
    return cursor;
  };
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0;
  };
  const norm = (s) => s.replace(/\s+/g, ' ').trim();

  window.__vo = {
    find(spec) {
      if (typeof spec === 'string') return [...document.querySelectorAll(spec)].find(visible) || null;
      const root = spec.within ? [...document.querySelectorAll(spec.within)].find(visible) : document;
      if (!root) return null;
      const scope = spec.in || 'a,button,label,summary,[role=button],[role=tab],[role=option],[role=menuitem],td,th,li,h1,h2,h3,p,span';
      const want = norm(spec.text);
      const hits = [...root.querySelectorAll(scope)].filter((el) => visible(el) && (spec.contains ? norm(el.textContent).includes(want) : norm(el.textContent) === want));
      // prefer the innermost match (a <span> inside a <button> both match "Save")
      return hits.find((el) => !hits.some((o) => o !== el && el.contains(o))) || null;
    },
    rect(spec) {
      const el = this.find(spec);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, left: r.left, top: r.top, inView: r.top >= 70 && r.bottom <= innerHeight - 50 };
    },
    reveal(spec) {
      const el = this.find(spec);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.top >= 70 && r.bottom <= innerHeight - 50) return false;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return true;
    },
    move(x, y, ms) {
      const c = ensureCursor();
      raise(c);
      const from = { ...pos };
      pos = { x, y };
      return new Promise((resolve) => {
        const t0 = performance.now();
        const done = () => { c.style.transform = `translate(${x}px,${y}px)`; resolve(); };
        const fallback = setTimeout(done, ms + 400);          // rAF stops in a hidden window
        const step = (t) => {
          let k = Math.min(1, (t - t0) / ms);
          k = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
          c.style.transform = `translate(${from.x + (x - from.x) * k}px,${from.y + (y - from.y) * k}px)`;
          if (k < 1) requestAnimationFrame(step); else { clearTimeout(fallback); done(); }
        };
        requestAnimationFrame(step);
      });
    },
    ripple(x, y) {
      const r = box({ left: `${x - 22}px`, top: `${y - 22}px`, width: '44px', height: '44px', borderRadius: '50%', border: `3px solid ${ACCENT}`, background: 'rgba(255,255,255,.12)', transform: 'scale(.4)', opacity: '1', transition: 'transform .5s ease-out, opacity .5s ease-out' });
      raise(r);
      if (cursor) raise(cursor);
      requestAnimationFrame(() => requestAnimationFrame(() => { r.style.transform = 'scale(1.3)'; r.style.opacity = '0'; }));
      setTimeout(() => r.remove(), 700);
    },
    spot(spec, ms, pad) {
      const el = this.find(spec);
      if (!el) return false;
      const b = el.getBoundingClientRect();
      const r = box({ left: `${b.left - pad}px`, top: `${b.top - pad}px`, width: `${b.width + pad * 2}px`, height: `${b.height + pad * 2}px`, border: `3px solid ${ACCENT}`, borderRadius: '16px', boxShadow: '0 0 0 9999px rgba(0,0,0,.28)', opacity: '0', transition: 'opacity .35s' });
      raise(r);
      if (cursor) raise(cursor);
      requestAnimationFrame(() => requestAnimationFrame(() => { r.style.opacity = '1'; }));
      setTimeout(() => { r.style.opacity = '0'; setTimeout(() => r.remove(), 400); }, ms);
      return true;
    },
    chapter(num, title) {
      const b = box({ left: '50%', top: '92px', transform: 'translate(-50%,-14px)', display: 'flex', alignItems: 'center', gap: '14px', padding: '10px 26px 10px 10px', background: 'rgba(18,18,22,.92)', color: '#fff', border: '1px solid rgba(255,255,255,.14)', borderRadius: '999px', font: '600 26px system-ui, -apple-system, "Segoe UI", sans-serif', opacity: '0', transition: 'opacity .4s, transform .4s', boxShadow: '0 12px 40px rgba(0,0,0,.45)' });
      const n = document.createElement('b');
      n.textContent = String(num);
      Object.assign(n.style, { display: 'grid', placeItems: 'center', width: '40px', height: '40px', borderRadius: '50%', background: ACCENT, fontSize: '20px' });
      const t = document.createElement('span');
      t.textContent = title;
      b.append(n, t);
      raise(b);
      if (cursor) raise(cursor);
      requestAnimationFrame(() => requestAnimationFrame(() => { b.style.opacity = '1'; b.style.transform = 'translate(-50%,0)'; }));
      setTimeout(() => { b.style.opacity = '0'; setTimeout(() => b.remove(), 500); }, 3400);
    },
    hideCursor() { if (cursor) { cursor.remove(); cursor = null; } },
    setPos(x, y) { pos = { x, y }; },
  };
})();
