// Drives one browser tab like a person would, and films it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from './util.mjs';

const OVERLAY = readFileSync(new URL('./overlay.js', import.meta.url), 'utf8');

const KEYS = {
  Enter: [13, 'Enter', '\r'], Tab: [9, 'Tab'], Escape: [27, 'Escape'], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'],
  ArrowLeft: [37, 'ArrowLeft'], ArrowUp: [38, 'ArrowUp'], ArrowRight: [39, 'ArrowRight'], ArrowDown: [40, 'ArrowDown'],
  Home: [36, 'Home'], End: [35, 'End'], PageUp: [33, 'PageUp'], PageDown: [34, 'PageDown'], Space: [32, 'Space', ' '],
};

export async function createDriver(cdp, { width, height, accent }) {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: OVERLAY.replaceAll('__ACCENT__', accent) });

  const { frameTree } = await cdp.send('Page.getFrameTree');
  const mainFrame = frameTree.frame.id;
  let navigations = 0;
  cdp.on('Page.frameStartedLoading', (p) => { if (p.frameId === mainFrame) navigations++; });
  let cx = width / 2;
  let cy = height / 2;

  const d = {
    async js(expression) {
      const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`In the page: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      return r.result.value;
    },
    async ready() {
      // overlay helpers exist on every new document; about:blank and the first page may predate them
      if (!(await d.js('!!window.__vo'))) await d.js(OVERLAY.replaceAll('__ACCENT__', accent));
      await d.js(`window.__vo.setPos(${cx},${cy})`);
    },
    async goto(url) {
      const loaded = cdp.once('Page.loadEventFired', 45000);
      const r = await cdp.send('Page.navigate', { url });
      if (r.errorText) throw new Error(`Could not open ${url}: ${r.errorText}`);
      if (r.loaderId) await loaded;            // same-document (#hash) navigations fire no load event
      await d.ready();
    },
    /** Wait for a navigation started by the last action, if any. */
    async settle(before) {
      await sleep(350);
      if (navigations === before) return;
      await cdp.once('Page.loadEventFired', 45000);
      await d.ready();
    },
    async rect(target, timeout = 15000) {
      const t0 = Date.now();
      for (;;) {
        await d.ready();
        const r = await d.js(`window.__vo.rect(${JSON.stringify(target)})`);
        if (r) return r;
        if (Date.now() - t0 > timeout) throw new Error(`Could not find ${describe(target)} on ${await d.js('location.href')}`);
        await sleep(150);
      }
    },
    async reveal(target) {
      await d.rect(target);
      if (await d.js(`window.__vo.reveal(${JSON.stringify(target)})`)) await sleep(800);
      return d.rect(target);
    },
    async moveTo(x, y, ms) {
      ms = ms ?? Math.max(350, Math.min(1100, Math.hypot(x - cx, y - cy) * 0.9));
      await d.ready();
      await d.js(`window.__vo.move(${x},${y},${ms})`);
      cx = x; cy = y;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    },
    async hover(target) {
      const r = await d.reveal(target);
      await d.moveTo(r.x, r.y);
    },
    async click(target, { at } = {}) {
      const r = await d.reveal(target);
      const x = at === 'left' ? r.left + Math.min(22, r.w / 4) : r.x;
      const before = navigations;
      await d.moveTo(x, r.y);
      await sleep(120);
      await d.js(`window.__vo.ripple(${x},${r.y})`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y: r.y, button: 'left', clickCount: 1 });
      await sleep(60);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: r.y, button: 'left', clickCount: 1 });
      await d.settle(before);
    },
    async type(text, delay = 55) {
      for (const ch of text) {
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch });
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
        await sleep(delay + Math.random() * 40);
      }
    },
    async key(name, times = 1) {
      const k = KEYS[name];
      if (!k) throw new Error(`Unknown key "${name}". Known keys: ${Object.keys(KEYS).join(', ')}`);
      const before = navigations;
      for (let i = 0; i < times; i++) {
        await cdp.send('Input.dispatchKeyEvent', { type: k[2] ? 'keyDown' : 'rawKeyDown', key: k[1], code: k[1], windowsVirtualKeyCode: k[0], text: k[2] });
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k[1], code: k[1], windowsVirtualKeyCode: k[0] });
        await sleep(90);
      }
      await d.settle(before);
    },
    async fill(target, text, delay) {
      await d.click(target);
      await sleep(150);
      await d.js(`(() => { const e = window.__vo.find(${JSON.stringify(target)}); if (e && e.select) e.select(); })()`);
      await d.type(text, delay);
    },
    /** Choose an option in a <select> the way a person does: open it, type, press Enter. */
    async pick(target, text) {
      await d.click(target);
      await sleep(450);
      await d.type(text, 70);
      await sleep(250);
      await d.key('Enter');
      await sleep(250);
      const chosen = await d.js(`(() => { const s = window.__vo.find(${JSON.stringify(target)}); return s && s.selectedIndex >= 0 ? s.options[s.selectedIndex].text : null; })()`);
      if (!chosen || !chosen.toLowerCase().startsWith(text.toLowerCase())) {
        throw new Error(`Typing "${text}" in ${describe(target)} chose "${chosen}". Use the first letters of the option's label.`);
      }
      return chosen;
    },
    async spot(target, ms = 2600, pad = 8) {
      await d.reveal(target);
      await d.js(`window.__vo.spot(${JSON.stringify(target)},${ms},${pad})`);
    },
    async chapter(num, title) {
      await d.ready();
      await d.js(`window.__vo.chapter(${num},${JSON.stringify(title)})`);
    },
    async waitFor(target, timeout = 20000) { await d.rect(target, timeout); },
    async waitGone(target, timeout = 20000) {
      const t0 = Date.now();
      while (await d.js(`!!window.__vo && !!window.__vo.find(${JSON.stringify(target)})`)) {
        if (Date.now() - t0 > timeout) throw new Error(`${describe(target)} was still on screen after ${timeout / 1000} s`);
        await sleep(150);
      }
    },
    async scrollTo(where) {
      if (where === 'top' || where === 'bottom') {
        await d.js(`window.scrollTo({ top: ${where === 'top' ? 0 : 'document.documentElement.scrollHeight'}, behavior: 'smooth' })`);
        await sleep(800);
      } else {
        await d.reveal(where);
      }
    },
    async wheel(target, dy = 180, times = 1) {
      const r = await d.rect(target);
      await d.moveTo(r.x, r.y);
      for (let i = 0; i < times; i++) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r.x, y: r.y, deltaX: 0, deltaY: dy });
        await sleep(450);
      }
    },
    async hideCursor() { await d.ready(); await d.js('window.__vo.hideCursor()'); },
    async screenshot(file) {
      const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
      writeFileSync(file, Buffer.from(r.data, 'base64'));
    },

    /** Keep the window un-minimised: a hidden page stops painting and the film freezes. */
    async keepVisible(targetId) {
      const show = async () => {
        const w = await cdp.send('Browser.getWindowForTarget', { targetId }).catch(() => null);
        if (w) await cdp.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { windowState: 'normal' } }).catch(() => {});
        await cdp.send('Page.bringToFront').catch(() => {});
      };
      await show();
      const timer = setInterval(() => { d.js('document.visibilityState').then((v) => v !== 'visible' && show()).catch(() => {}); }, 1500);
      return () => clearInterval(timer);
    },

    /** Continuous capture: every painted frame with its real timestamp. */
    async startFilm(dir) {
      mkdirSync(dir, { recursive: true });
      const frames = [];
      let n = 0;
      const off = cdp.on('Page.screencastFrame', (f) => {
        const name = `${String(n++).padStart(6, '0')}.jpg`;
        writeFileSync(join(dir, name), Buffer.from(f.data, 'base64'));
        frames.push({ f: name, t: f.metadata.timestamp });
        cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
      return async () => {
        await cdp.send('Page.stopScreencast').catch(() => {});
        off();
        writeFileSync(join(dir, 'frames.json'), JSON.stringify(frames));
        return frames;
      };
    },
  };
  await d.ready().catch(() => {});
  return d;
}

export const describe = (t) => (typeof t === 'string' ? `"${t}"` : `the ${t.in || 'element'} labelled "${t.text}"${t.within ? ` inside "${t.within}"` : ''}`);
