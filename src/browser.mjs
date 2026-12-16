// Launch an isolated Chrome and speak the DevTools protocol to it.
// The profile is a fresh temporary folder: no cookies, logins or extensions from the user's own browser.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sleep } from './util.mjs';

export async function launchBrowser(executable, { width = 1920, height = 1080 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'voiceover-profile-'));
  const args = [
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',               // pick a free port; it is written to DevToolsActivePort
    '--remote-debugging-address=127.0.0.1',
    '--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble',
    '--disable-features=Translate,CalculateNativeWinOcclusion,MediaRouter',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--disable-sync', '--disable-extensions', '--password-store=basic', '--use-mock-keychain',
    `--window-size=${Math.min(width, 1600)},${Math.min(height, 960) + 80}`, '--window-position=40,40',
    'about:blank',
  ];
  const child = spawn(executable, args, { stdio: 'ignore', windowsHide: false });
  let failed = null;
  child.on('error', (e) => { failed = e; });
  const removeProfile = () => { try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* the OS may still hold a lock */ } };
  let port = null;
  let wsPath = null;
  for (let i = 0; i < 150 && !port && !failed; i++) {
    await sleep(100);
    try {
      const [p, path] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n');
      port = Number(p); wsPath = path;
    } catch { /* not written yet */ }
  }
  if (!port) {
    child.kill();
    await sleep(500);
    removeProfile();
    throw new Error(failed ? `Could not start the browser (${executable}): ${failed.message}` : 'The browser started but did not open its DevTools port within 15 seconds.');
  }
  const browserWs = `ws://127.0.0.1:${port}${wsPath}`;
  const close = async () => {
    try {
      const b = await connect(browserWs);
      await b.send('Browser.close').catch(() => {});
      b.close();
    } catch { /* already gone */ }
    await sleep(800);
    if (child.exitCode === null) child.kill();
    removeProfile();
  };
  // the first normal tab
  let target = null;
  for (let i = 0; i < 50 && !target; i++) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json().catch(() => []);
    target = list.find((t) => t.type === 'page');
    if (!target) await sleep(100);
  }
  if (!target) { await close(); throw new Error('No browser tab to drive.'); }
  const page = await connect(target.webSocketDebuggerUrl);
  page.targetId = target.id;
  return { page, close, port };
}

/** A minimal DevTools protocol client over the WebSocket built into Node 22+. */
export async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error(`Could not connect to ${url}`)); });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, method } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const fn of listeners.get(msg.method) || []) fn(msg.params);
    }
  };
  ws.onclose = () => { for (const { reject, method } of pending.values()) reject(new Error(`${method}: connection closed`)); pending.clear(); };
  const cdp = {
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const n = ++id;
        pending.set(n, { resolve, reject, method });
        ws.send(JSON.stringify({ id: n, method, params }));
      });
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event).delete(fn);
    },
    once(event, timeout = 0) {
      return new Promise((resolve) => {
        let timer;
        const off = cdp.on(event, (p) => { clearTimeout(timer); off(); resolve(p); });
        if (timeout) timer = setTimeout(() => { off(); resolve(null); }, timeout);
      });
    },
    close: () => ws.close(),
  };
  return cdp;
}
