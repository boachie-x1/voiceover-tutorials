// The voice recorder: a small web page that lists every line of the plan, records each
// one from a microphone and saves the takes into the project. "computer" mode serves it on
// this machine only; "phone" mode serves it over HTTPS on the local network.
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { selfSignedCert } from './cert.mjs';
import { UserError, lanAddresses } from './util.mjs';

const PAGE = new URL('./recorder.html', import.meta.url);
const MAX_BYTES = 25 * 1024 * 1024;
const TYPES = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };

export const takeFile = (dir, id) => (existsSync(dir) ? readdirSync(dir).find((f) => f.startsWith(`${id}.`) && Object.values(TYPES).includes(f.slice(id.length + 1))) : undefined);
export const readTexts = (dir) => {
  try { return JSON.parse(readFileSync(join(dir, 'texts.json'), 'utf8')); } catch { return {}; }
};

/**
 * Start the recorder. Resolves once it is listening with { url, urls, key, done, close }.
 * `done` resolves when the speaker presses Finish.
 */
export async function startRecorder({ plan, takesDir, mode = 'computer', port = 0, key = randomBytes(18).toString('base64url'), log = () => {} }) {
  mkdirSync(takesDir, { recursive: true });
  const lines = plan.lines.map((l) => ({ id: l.id, text: l.text, chapter: l.chapter || null, card: l.card || null }));
  const ids = new Set(lines.map((l) => l.id));
  const keyBuf = Buffer.from(key);
  const okKey = (k) => {
    if (typeof k !== 'string') return false;
    const b = Buffer.from(k);
    return b.length === keyBuf.length && timingSafeEqual(b, keyBuf);   // equal lengths, or it throws
  };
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
    log(`${req.socket.remoteAddress} ${req.method} ${url.pathname}${id ? ` ${id}` : ''}`);

    if (req.method === 'GET' && url.pathname === '/') {
      const nonce = randomBytes(16).toString('base64');
      const html = readFileSync(PAGE, 'utf8').replaceAll('__NONCE__', nonce);
      return send(res, 200, html, 'text/html; charset=utf-8', {
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
      });
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      const texts = readTexts(takesDir);
      const have = {};
      for (const l of lines) if (takeFile(takesDir, l.id)) have[l.id] = { text: texts[l.id] || null };
      return send(res, 200, { title: plan.title, accent: plan.brand?.color || null, lines, have });
    }
    if (req.method === 'GET' && url.pathname === '/take') {
      const f = ids.has(id) && takeFile(takesDir, id);
      if (!f) return send(res, 404, { error: 'no take' });
      const type = Object.entries(TYPES).find(([, ext]) => f.endsWith(`.${ext}`))[0];
      return send(res, 200, readFileSync(join(takesDir, f)), type);
    }
    if (req.method === 'POST' && url.pathname === '/upload') {
      const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!ids.has(id)) return send(res, 400, { error: 'unknown line' });
      if (!TYPES[type]) return send(res, 415, { error: 'not an audio type this recorder accepts' });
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
        const ext = TYPES[type];
        const tmp = join(takesDir, `.${id}.${randomBytes(4).toString('hex')}.part`);
        let text = '';
        try { text = decodeURIComponent(String(req.headers['x-line-text'] || '')).trim().slice(0, 600); } catch { /* keep the plan text */ }
        try {
          writeFileSync(tmp, Buffer.concat(parts));
          const old = takeFile(takesDir, id);
          if (old && old !== `${id}.${ext}`) unlinkSync(join(takesDir, old));
          renameSync(tmp, join(takesDir, `${id}.${ext}`));
          const texts = readTexts(takesDir);
          if (text && text !== lines.find((l) => l.id === id).text) texts[id] = text; else delete texts[id];
          writeFileSync(join(takesDir, 'texts.json'), `${JSON.stringify(texts, null, 2)}\n`);
        } catch (e) {
          try { unlinkSync(tmp); } catch { /* never written */ }
          return send(res, 500, { error: `could not save the take: ${e.code || e.message}` });
        }
        return send(res, 200, { ok: true, bytes: size });
      });
      return undefined;
    }
    if (req.method === 'POST' && url.pathname === '/finish') {
      const missing = lines.filter((l) => !takeFile(takesDir, l.id)).map((l) => l.id);
      if (missing.length) return send(res, 409, { error: 'lines still to record', missing });
      send(res, 200, { ok: true });
      finish();
      return undefined;
    }
    return send(res, 404, { error: 'not found' });
  };

  let server;
  let host;
  let addrs = [];
  if (mode === 'phone') {
    addrs = lanAddresses();
    if (!addrs.length) throw new UserError('This computer is not on a network a phone could reach. Connect it to Wi-Fi and try again.');
    const { cert, key: tlsKey } = selfSignedCert({ commonName: 'voiceover recorder', ips: [...addrs.map((a) => a.address), '127.0.0.1'], dns: ['localhost'] });
    server = createHttps({ cert, key: tlsKey }, handler);
    host = '0.0.0.0';
  } else {
    server = createHttp(handler);
    host = '127.0.0.1';
  }
  server.requestTimeout = 120_000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const actual = server.address().port;
  const scheme = mode === 'phone' ? 'https' : 'http';
  const urls = mode === 'phone' ? addrs.map((a) => ({ ...a, url: `${scheme}://${a.address}:${actual}/?k=${key}` })) : [{ name: 'this computer', address: '127.0.0.1', url: `${scheme}://127.0.0.1:${actual}/?k=${key}` }];
  return {
    url: urls[0].url,
    urls,
    key,
    port: actual,
    done,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}
