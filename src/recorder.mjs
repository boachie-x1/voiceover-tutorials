// The voice recorder: a small web page that lists every line of the plan, records each
// one from a microphone (or takes a voice-memo file) and saves the takes into the project.
// "computer" mode serves it on this machine only; "phone" mode serves it over HTTPS on the
// local network, follows the computer onto a new network, and reports what it sees.
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { selfSignedCert } from './cert.mjs';
import { CONTENT_TYPE, UPLOAD_TYPES, matchTakes, readTexts } from './takes.mjs';
import { UserError, lanAddresses } from './util.mjs';

const PAGE = new URL('./recorder.html', import.meta.url);
const STUDIO3D = new URL('./ui/studio3d.js', import.meta.url);
const MAX_BYTES = 25 * 1024 * 1024;

/** Addresses worth showing: real adapters, or the virtual ones if nothing else exists. */
export function reachableAddresses() {
  const all = lanAddresses();
  const real = all.filter((a) => !a.virtual);
  return real.length ? real : all;
}

/**
 * Start the recorder. Resolves once it is listening with { url, urls, key, port, done, close }.
 * `done` resolves when the speaker presses "I'm done". `onEvent` hears:
 *   { type: 'connected', address }        first page load from a device
 *   { type: 'certificate', address }      a device reached us but stopped at the certificate warning
 *   { type: 'saved', id, count, total }   a take was saved
 *   { type: 'moved', urls }               this computer joined another network; new links
 */
export async function startRecorder({ plan, takesDir, mode = 'computer', port = 0, key = randomBytes(12).toString('base64url'), onEvent = () => {}, watchEvery = 3000 }) {
  mkdirSync(takesDir, { recursive: true });
  const lines = plan.lines.map((l) => ({ id: l.id, text: l.text, chapter: l.chapter || null, card: l.card || null }));
  const ids = new Set(lines.map((l) => l.id));
  const keyBuf = Buffer.from(key);
  const okKey = (k) => {
    if (typeof k !== 'string') return false;
    const b = Buffer.from(k);
    return b.length === keyBuf.length && timingSafeEqual(b, keyBuf);   // equal lengths, or it throws
  };
  const takes = () => matchTakes(takesDir, lines).byId;
  const seen = new Set();
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });

  const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => {
    res.writeHead(code, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Resource-Policy': 'same-origin',
      ...extra,
    });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };

  const handler = (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, { error: 'bad url' }); }
    if (!okKey(url.searchParams.get('k'))) return send(res, 403, 'Forbidden: this link needs the key the recorder printed.', 'text/plain; charset=utf-8');
    const id = url.searchParams.get('id');
    const from = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');

    if (req.method === 'GET' && url.pathname === '/') {
      if (!seen.has(from)) { seen.add(from); onEvent({ type: 'connected', address: from }); }
      const nonce = randomBytes(16).toString('base64');
      const html = readFileSync(PAGE, 'utf8').replaceAll('__NONCE__', nonce)
        .replace('/*__STUDIO3D__*/', () => readFileSync(STUDIO3D, 'utf8'));   // the 3D microphone, inline under the same nonce
      return send(res, 200, html, 'text/html; charset=utf-8', {
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
      });
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      const texts = readTexts(takesDir);
      const have = {};
      for (const [lineId, file] of Object.entries(takes())) have[lineId] = { text: texts[lineId] || null, file };
      return send(res, 200, { title: plan.title, accent: plan.brand?.color || null, lines, have });
    }
    if (req.method === 'GET' && url.pathname === '/take') {
      const f = ids.has(id) && takes()[id];
      if (!f) return send(res, 404, { error: 'no take' });
      return send(res, 200, readFileSync(join(takesDir, f)), CONTENT_TYPE[extname(f).slice(1).toLowerCase()] || 'application/octet-stream');
    }
    if (req.method === 'POST' && url.pathname === '/upload') {
      const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!ids.has(id)) return send(res, 400, { error: 'unknown line' });
      if (!UPLOAD_TYPES[type]) return send(res, 415, { error: 'not an audio type this recorder accepts' });
      if (Number(req.headers['content-length'] || 0) > MAX_BYTES) return send(res, 413, { error: 'take too large' });
      const parts = [];
      let size = 0;
      let aborted = false;
      req.on('error', () => { aborted = true; });   // the phone dropped off mid-upload
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BYTES) { aborted = true; send(res, 413, { error: 'take too large' }); req.destroy(); } else parts.push(c);
      });
      req.on('end', () => {
        if (aborted) return;
        if (size < 1500) return send(res, 400, { error: 'that take was empty' });
        const name = `${id}.${UPLOAD_TYPES[type]}`;
        const tmp = join(takesDir, `.${id}.${randomBytes(4).toString('hex')}.part`);
        let text = '';
        try { text = decodeURIComponent(String(req.headers['x-line-text'] || '')).trim().slice(0, 600); } catch { /* keep the plan text */ }
        try {
          writeFileSync(tmp, Buffer.concat(parts));
          const old = takes()[id];
          if (old && old !== name) unlinkSync(join(takesDir, old));   // also replaces a numbered file copied in by hand
          renameSync(tmp, join(takesDir, name));
          const texts = readTexts(takesDir);
          if (text && text !== lines.find((l) => l.id === id).text) texts[id] = text; else delete texts[id];
          writeFileSync(join(takesDir, 'texts.json'), `${JSON.stringify(texts, null, 2)}\n`);
        } catch (e) {
          try { unlinkSync(tmp); } catch { /* never written */ }
          return send(res, 500, { error: `could not save the take: ${e.code || e.message}` });
        }
        onEvent({ type: 'saved', id, count: Object.keys(takes()).length, total: lines.length });
        return send(res, 200, { ok: true, bytes: size });
      });
      return undefined;
    }
    if (req.method === 'POST' && url.pathname === '/finish') {
      const have = takes();
      const missing = lines.filter((l) => !have[l.id]).map((l) => l.id);
      if (missing.length) return send(res, 409, { error: 'lines still to record', missing });
      send(res, 200, { ok: true });
      finish();
      return undefined;
    }
    return send(res, 404, { error: 'not found' });
  };

  let server;
  let addrs = [];
  const certFor = (list) => selfSignedCert({ commonName: 'voiceover recorder', ips: [...list.map((a) => a.address), '127.0.0.1'], dns: ['localhost'] });
  if (mode === 'phone') {
    addrs = reachableAddresses();
    if (!addrs.length) throw new UserError('This computer is not on any network a phone could reach. Join Wi-Fi, or turn on your phone\'s hotspot and connect the computer to it, then try again.');
    server = createHttps(certFor(addrs), handler);
    // a phone that reaches us but refuses the certificate still proves the network works
    server.on('tlsClientError', (err, socket) => {
      const from = String(socket?.remoteAddress || '').replace(/^::ffff:/, '');
      if (from && !seen.has(`tls:${from}`) && /alert|certificate|unknown ca/i.test(err.message)) {
        seen.add(`tls:${from}`);
        onEvent({ type: 'certificate', address: from });
      }
    });
  } else {
    server = createHttp(handler);
  }
  server.requestTimeout = 120_000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, mode === 'phone' ? '0.0.0.0' : '127.0.0.1', resolve); });
  const actual = server.address().port;
  const linkFor = (list) => list.map((a) => ({ ...a, url: `https://${a.address}:${actual}/?k=${key}` }));
  let urls = mode === 'phone' ? linkFor(addrs) : [{ name: 'this computer', address: '127.0.0.1', url: `http://127.0.0.1:${actual}/?k=${key}` }];

  // follow the computer onto another network (for example from Wi-Fi to a phone hotspot)
  let watcher = null;
  if (mode === 'phone' && watchEvery) {
    watcher = setInterval(() => {
      const now = reachableAddresses();
      const sig = (l) => l.map((a) => a.address).sort().join();
      if (!now.length || sig(now) === sig(addrs)) return;
      addrs = now;
      server.setSecureContext(certFor(addrs));
      urls = linkFor(addrs);
      onEvent({ type: 'moved', urls });
    }, watchEvery);
    watcher.unref();
  }

  return {
    get url() { return urls[0].url; },
    get urls() { return urls; },
    key,
    port: actual,
    done,
    close: () => new Promise((resolve) => {
      clearInterval(watcher);
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
  };
}
