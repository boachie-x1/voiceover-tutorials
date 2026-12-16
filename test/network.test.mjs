import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { windowsAdvice } from '../src/network.mjs';
import { qrMatrix } from '../src/qr.mjs';
import { matchTakes } from '../src/takes.mjs';

const fw = (on = 'True') => ['Domain', 'Private', 'Public'].map((profile) => ({ profile, enabled: on }));
const facts = (category, rules, firewall = fw()) => ({ profiles: [{ alias: 'Wi-Fi', name: 'My Phone', category }], firewall, rules });
const nodeAllowedOnPrivate = [{ action: 'Allow', profile: 'Private' }];

test('home Wi-Fi marked private with Node allowed: no problems', () => {
  assert.deepEqual(windowsAdvice(facts('Private', nodeAllowedOnPrivate), 'Wi-Fi').problems, []);
});

test('a phone hotspot that Windows calls public is blocked when Node is only allowed on private networks', () => {
  const { problems } = windowsAdvice(facts('Public', nodeAllowedOnPrivate), 'Wi-Fi');
  assert.equal(problems.length, 1);
  assert.match(problems[0].title, /public network/);
  assert.match(problems[0].fix, /My Phone.*Private network/);
});

test('Node allowed on public networks too, or "Any": fine', () => {
  assert.deepEqual(windowsAdvice(facts('Public', [{ action: 'Allow', profile: 'Private, Public' }]), 'Wi-Fi').problems, []);
  assert.deepEqual(windowsAdvice(facts('Public', [{ action: 'Allow', profile: 'Any' }]), 'Wi-Fi').problems, []);
});

test('a block rule wins over an allow rule', () => {
  const { problems } = windowsAdvice(facts('Private', [{ action: 'Allow', profile: 'Private' }, { action: 'Block', profile: 'Private' }]), 'Wi-Fi');
  assert.match(problems[0].title, /blocks Node\.js on private/);
  assert.match(problems[0].fix, /Allow an app through firewall/);
});

test('no rule for Node yet: expect the Windows prompt', () => {
  assert.match(windowsAdvice(facts('Private', []), 'Wi-Fi').problems[0].fix, /Windows Security Alert/);
});

test('firewall turned off for that profile: nothing to fix', () => {
  assert.deepEqual(windowsAdvice(facts('Public', [], fw('False')), 'Wi-Fi').problems, []);
});

test('voice-memo files match lines by id or by number, and conflicts are named', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vo-takes-'));
  const lines = [{ id: 'intro' }, { id: 'signin' }, { id: 'board' }, { id: 'outro' }];
  try {
    for (const f of ['Intro.m4a', '2.mp3', '03 board take two.wav', '4.amr', '4-final.m4a', '9.m4a', 'notes.txt', '.hidden.m4a']) writeFileSync(join(dir, f), 'x');
    const r = matchTakes(dir, lines);
    assert.deepEqual(r.byId, { intro: 'Intro.m4a', signin: '2.mp3', board: '03 board take two.wav', outro: '4-final.m4a' });
    assert.equal(r.conflicts.length, 1, 'two files numbered 4');
    assert.deepEqual(r.unused.sort(), ['4.amr', '9.m4a'].sort());
    // a file named by id beats one named by number
    writeFileSync(join(dir, 'signin.webm'), 'x');
    assert.equal(matchTakes(dir, lines).byId.signin, 'signin.webm');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('QR codes have the three finder patterns and grow with the text', () => {
  const m = qrMatrix('https://192.168.1.10:51234/?k=abcdefghijklmnop');
  assert.equal(m.length, 33, 'version 4 for a recorder link');
  const finder = (x, y) => [0, 6].every((d) => m[y][x + d] && m[y + d][x] && m[y + 6][x + d] && m[y + d][x + 6]) && m[y + 3][x + 3] && !m[y + 1][x + 1];
  assert.ok(finder(0, 0) && finder(m.length - 7, 0) && finder(0, m.length - 7));
  assert.equal(qrMatrix('hi').length, 21);
  assert.throws(() => qrMatrix('x'.repeat(300)), /Too long/);
});
