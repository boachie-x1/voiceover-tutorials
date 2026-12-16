import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSrt, captionChunks, concatScript, snapFrames, srtTime } from '../src/timing.mjs';

test('frames snap to the grid without drift, even when they arrive faster than the frame rate', () => {
  // 3 minutes of frames at an uneven ~60 fps
  const frames = [];
  let t = 1000;
  for (let i = 0; t < 1180; i++) { frames.push({ f: `${i}.jpg`, t }); t += 0.012 + (i % 5) * 0.004; }
  const { entries } = snapFrames(frames, 30, 180);
  const total = entries.reduce((a, e) => a + e.slots, 0);
  assert.ok(total >= 180 * 30 && total <= 180 * 30 + 1, `the slots cover the requested length (${total})`);
  // every kept frame sits within half a slot of its real time
  for (const e of entries) {
    const real = frames.find((f) => f.f === e.file).t - 1000;
    assert.ok(Math.abs(e.slot / 30 - real) <= 0.5 / 30 + 1e-9, `${e.file} at ${real}`);
  }
});

test('a long still frame keeps its full duration', () => {
  const { entries } = snapFrames([{ f: 'a', t: 0 }, { f: 'b', t: 5 }], 30, 6);
  assert.deepEqual(entries.map((e) => [e.file, e.slots]), [['a', 150], ['b', 30]]);
  assert.match(concatScript({ entries, fps: 30 }), /file 'frames\/a'\noption framerate 30\nduration 5\.000000/);
});

test('captions split at sentence ends and keep short scraps together', () => {
  assert.deepEqual(captionChunks('Click Save. Done.'), ['Click Save. Done.']);
  assert.deepEqual(
    captionChunks('Type the number exactly as it is painted on the door. The form checks the last digit, so mistakes are caught.'),
    ['Type the number exactly as it is painted on the door.', 'The form checks the last digit, so mistakes are caught.'],
  );
  const long = captionChunks(`${'word '.repeat(40)}end, and ${'more '.repeat(20)}`);
  assert.ok(long.length >= 3 && long.every((c) => c.length <= 95), long.map((c) => c.length).join());
});

test('SRT times and numbering', () => {
  assert.equal(srtTime(0), '00:00:00,000');
  assert.equal(srtTime(3661.2345), '01:01:01,235');
  const srt = buildSrt([{ start: 1, dur: 4, text: 'The first sentence is long enough to stand alone. And a second sentence follows it.' }, { start: 6, dur: 2, text: 'Last.' }]);
  assert.match(srt, /^1\n00:00:01,000 --> /);
  assert.match(srt, /\n3\n00:00:06,000 --> 00:00:07,950\nLast\.\n/);
});
