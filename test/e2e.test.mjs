// Films the demo site end to end. Needs Chrome and ffmpeg; skipped when either is missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareSilent, prepareSystemVoice } from '../src/audio.mjs';
import { buildVideo } from '../src/build.mjs';
import { loadPlan, projectPaths } from '../src/plan.mjs';
import { makeReview } from '../src/review.mjs';
import { filmTutorial } from '../src/session.mjs';
import { findBrowser, findFfmpeg } from '../src/tools.mjs';
import { ttsEngine } from '../src/tts.mjs';
import { run } from '../src/util.mjs';
import { serveDemo } from '../examples/demo/serve.mjs';

const { ffmpeg, ffprobe } = findFfmpeg();
const skip = !findBrowser() || !ffmpeg ? 'needs Chrome and ffmpeg' : false;

test('the demo plan becomes a narrated video with subtitles, chapters and a review', { skip, timeout: 300_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vo-e2e-'));
  const { server, url } = await serveDemo(0);
  process.env.DEMO_URL = url;
  try {
    cpSync(new URL('../examples/demo/plan.json', import.meta.url), join(dir, 'plan.json'));
    const plan = loadPlan(dir);
    const paths = projectPaths(dir);
    if (ttsEngine()) await prepareSystemVoice(plan, paths);
    else prepareSilent(plan, paths);
    const filmed = await filmTutorial(plan, paths);
    assert.equal(filmed.timeline.length, plan.lines.length);
    assert.ok(filmed.frames > 100, `${filmed.frames} frames`);

    const video = await buildVideo(plan, paths);
    assert.ok(existsSync(video.video) && existsSync(video.subtitles));
    const spoken = filmed.timeline.at(-1).start + filmed.timeline.at(-1).dur;
    assert.ok(video.seconds >= spoken && video.seconds < spoken + 6, `video ${video.seconds}s, narration ends at ${spoken}s`);

    const probe = await run(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,pix_fmt,color_range:chapter=start_time', '-of', 'json', video.video]);
    const info = JSON.parse(probe.stdout);
    const v = info.streams.find((s) => s.codec_type === 'video');
    assert.equal(v.pix_fmt, 'yuv420p');
    assert.equal(v.color_range, 'tv');
    assert.equal(info.chapters.length, 5, 'intro, 3 chapters, wrap-up');
    if (ttsEngine()) {
      assert.ok(info.streams.some((s) => s.codec_type === 'audio'));
      const vol = await run(ffmpeg, ['-hide_banner', '-i', video.video, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
      const mean = parseFloat(vol.stderr.match(/mean_volume: (-?[\d.]+)/)[1]);
      assert.ok(mean > -30 && mean < -10, `narration is audible (${mean} dB)`);
    }

    const review = await makeReview(plan, paths, video);
    assert.equal(review.rows.length, plan.lines.length);
    assert.ok(existsSync(review.sheet));
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
