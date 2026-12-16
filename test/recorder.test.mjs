import { test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selfSignedCert } from '../src/cert.mjs';
import { startRecorder } from '../src/recorder.mjs';

const plan = { title: 'Test <b>plan</b>', lines: [{ id: 'one', text: 'First line.' }, { id: 'two', text: 'Second <script>alert(1)</script>' }] };
const audio = (n = 4000) => Buffer.alloc(n, 7);

async function withRecorder(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'vo-rec-'));
  const rec = await startRecorder({ plan, takesDir: dir, mode: 'computer' });
  const base = `http://127.0.0.1:${rec.port}`;
  try { await fn({ rec, dir, base, k: rec.key }); } finally { await rec.close(); rmSync(dir, { recursive: true, force: true }); }
}

test('every request needs the key', () => withRecorder(async ({ base, k }) => {
  for (const path of ['/', '/status', '/take?id=one']) {
    assert.equal((await fetch(`${base}${path}`)).status, 403, path);
    assert.equal((await fetch(`${base}${path}${path.includes('?') ? '&' : '?'}k=${k.slice(0, -1)}x`)).status, 403, `${path} wrong key`);
  }
  assert.equal((await fetch(`${base}/upload?id=one`, { method: 'POST', body: audio(), headers: { 'Content-Type': 'audio/webm' } })).status, 403);
  // a key of the right length but with multi-byte characters must be refused, not crash the server
  assert.equal((await fetch(`${base}/status?k=${encodeURIComponent(`é${k.slice(1)}`)}`)).status, 403);
  assert.equal((await fetch(`${base}/status?k=${k}`)).status, 200, 'still running');
}));

test('the page is locked down and never trusts plan text as HTML', () => withRecorder(async ({ base, k }) => {
  const r = await fetch(`${base}/?k=${k}`);
  assert.equal(r.status, 200);
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'nonce-[A-Za-z0-9+/=]+'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  const html = await r.text();
  assert.ok(!html.includes('__NONCE__'));
  assert.ok(!html.includes('alert(1)'), 'plan text is not baked into the page');
  assert.ok(!/innerHTML/.test(html), 'the page builds the list with text nodes only');
  const status = await (await fetch(`${base}/status?k=${k}`)).json();
  assert.equal(status.lines[1].text, plan.lines[1].text, 'text is delivered as data');
}));

test('uploads: only known lines, only audio, size limited, replaced atomically', () => withRecorder(async ({ base, k, dir }) => {
  const up = (id, body, type = 'audio/webm', headers = {}) => fetch(`${base}/upload?k=${k}&id=${encodeURIComponent(id)}`, { method: 'POST', body, headers: { 'Content-Type': type, ...headers } });
  assert.equal((await up('../../evil', audio())).status, 400);
  assert.equal((await up('three', audio())).status, 400);
  assert.equal((await up('one', audio(), 'text/html')).status, 415);
  assert.equal((await up('one', audio(100))).status, 400, 'empty take');
  assert.equal((await up('one', audio(26 * 1024 * 1024))).status, 413);
  assert.equal((await up('one', audio(), 'audio/webm', { 'X-Line-Text': encodeURIComponent('First line, reworded.') })).status, 200);
  assert.equal((await up('one', audio(5000), 'audio/mp4')).status, 200, 'a new take in another format replaces the old one');
  assert.deepEqual(readdirSync(dir).filter((f) => !f.endsWith('.json')).sort(), ['one.m4a']);
  assert.equal(JSON.parse(readFileSync(join(dir, 'texts.json'), 'utf8'))['one'], undefined, 'no edit sent with the second take, so the plan text applies');
  assert.equal((await fetch(`${base}/take?k=${k}&id=one`)).headers.get('content-type'), 'audio/mp4');
}));

test('voice-memo formats are accepted, and a take replaces a file copied in by hand', () => withRecorder(async ({ base, k, dir }) => {
  writeFileSync(join(dir, '2.amr'), audio());          // copied in by hand, named by line number
  let status = await (await fetch(`${base}/status?k=${k}`)).json();
  assert.deepEqual(Object.keys(status.have), ['two'], 'the numbered file counts as line 2');
  assert.equal((await fetch(`${base}/take?k=${k}&id=two`)).headers.get('content-type'), 'audio/amr');
  const up = (id, type) => fetch(`${base}/upload?k=${k}&id=${id}`, { method: 'POST', body: audio(), headers: { 'Content-Type': type } });
  assert.equal((await up('one', 'audio/mpeg')).status, 200);
  assert.equal((await up('two', 'audio/x-m4a')).status, 200);
  assert.deepEqual(readdirSync(dir).filter((f) => !f.endsWith('.json')).sort(), ['one.mp3', 'two.m4a']);
  status = await (await fetch(`${base}/status?k=${k}`)).json();
  assert.deepEqual(Object.keys(status.have).sort(), ['one', 'two']);
}));

test('finish waits until every line has a take', () => withRecorder(async ({ base, k, rec }) => {
  const up = (id) => fetch(`${base}/upload?k=${k}&id=${id}`, { method: 'POST', body: audio(), headers: { 'Content-Type': 'audio/ogg' } });
  await up('one');
  const early = await fetch(`${base}/finish?k=${k}`, { method: 'POST' });
  assert.equal(early.status, 409);
  assert.deepEqual((await early.json()).missing, ['two']);
  await up('two');
  assert.equal((await fetch(`${base}/finish?k=${k}`, { method: 'POST' })).status, 200);
  await rec.done;
}));

test('computer mode listens on this machine only', () => withRecorder(async ({ rec }) => {
  assert.match(rec.url, /^http:\/\/127\.0\.0\.1:\d+\/\?k=[\w-]{16}$/);
}));

test('the self-signed certificate is valid TLS material for the given addresses', () => {
  const { cert, key } = selfSignedCert({ commonName: 'test', ips: ['10.0.0.42'], dns: ['localhost'], days: 7 });
  const x = new X509Certificate(cert);
  assert.ok(x.verify(x.publicKey), 'self-signature verifies');
  assert.ok(x.checkPrivateKey(createPrivateKey(key)));
  assert.equal(x.ca, false);
  assert.match(x.subjectAltName, /IP Address:10\.0\.0\.42/);
  assert.match(x.subjectAltName, /DNS:localhost/);
  const days = (new Date(x.validTo) - new Date(x.validFrom)) / 86_400_000;
  assert.ok(days > 6.9 && days < 7.1, 'short-lived');
  assert.ok(!existsSync('cert.pem'), 'nothing is written to disk');
});

test('phone mode follows the computer onto a new network (e.g. a phone hotspot) with a fresh link and certificate', async () => {
  const os = (await import('node:os')).default;
  const real = os.networkInterfaces;
  let current = { 'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.50', internal: false }] };
  os.networkInterfaces = () => current;
  const dir = mkdtempSync(join(tmpdir(), 'vo-move-'));
  let moved;
  const movedOnce = new Promise((resolve) => { moved = resolve; });
  const rec = await startRecorder({ plan, takesDir: dir, mode: 'phone', watchEvery: 50, onEvent: (e) => { if (e.type === 'moved') moved(e); } });
  try {
    assert.match(rec.url, /^https:\/\/192\.168\.1\.50:/);
    current = { 'Wi-Fi': [{ family: 'IPv4', address: '172.20.10.3', internal: false }] };   // joined an iPhone hotspot
    const e = await movedOnce;
    assert.match(e.urls[0].url, /^https:\/\/172\.20\.10\.3:\d+\/\?k=/);
    assert.equal(rec.url, e.urls[0].url);
    const tls = await import('node:tls');
    const san = await new Promise((resolve, reject) => {
      const s = tls.connect({ host: '127.0.0.1', port: rec.port, rejectUnauthorized: false }, () => { resolve(s.getPeerX509Certificate().subjectAltName); s.end(); });
      s.on('error', reject);
    });
    assert.match(san, /IP Address:172\.20\.10\.3/);
  } finally {
    os.networkInterfaces = real;
    await rec.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
