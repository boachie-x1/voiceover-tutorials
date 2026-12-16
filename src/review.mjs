// Review sheet: one still per line, taken while it is being said, next to the words.
// It is how you (or an agent) check that every sentence matches the picture.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lineText, readManifest } from './audio.mjs';
import { readRun } from './build.mjs';
import { requireFfmpeg } from './tools.mjs';
import { escapeHtml as h, run } from './util.mjs';

export async function makeReview(plan, paths, video) {
  const { ffmpeg } = requireFfmpeg();
  const manifest = readManifest(paths);
  const { run: filmed, frames } = readRun(paths);
  rmSync(paths.review, { recursive: true, force: true });
  mkdirSync(paths.review, { recursive: true });
  const shift = filmed.T0 / 1000 - frames[0].t;          // same offset the build used
  const byId = Object.fromEntries(plan.lines.map((l) => [l.id, l]));
  const rows = [];
  for (const [i, t] of filmed.timeline.entries()) {
    // the moment the line finishes: its words and its actions are both done
    const at = Math.max(0, (t.done ?? t.start + t.dur) + shift - 0.2);
    const file = `${String(i + 1).padStart(2, '0')}-${t.id}.jpg`;
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-ss', at.toFixed(2), '-i', video.video, '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '3', join(paths.review, file)]);
    const over = filmed.overruns.find((o) => o.id === t.id);
    rows.push({ file, id: t.id, at, text: lineText(manifest, byId[t.id] || { text: '' }), over });
  }
  // one contact sheet, four stills across
  const list = rows.map((r) => `file '${r.file}'\nduration 1\n`).join('');
  writeFileSync(join(paths.review, 'stills.ffconcat'), `ffconcat version 1.0\n${list}`);
  await run(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'stills.ffconcat', '-vf', `scale=480:-2,tile=4x${Math.ceil(rows.length / 4)}:padding=4`, '-frames:v', '1', 'sheet.jpg'], { cwd: paths.review });

  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Review · ${h(plan.title)}</title>
<style>body{margin:0;background:#0c0c0e;color:#eee;font:16px/1.5 system-ui,sans-serif}main{max-width:1200px;margin:0 auto;padding:24px}
h1{font-size:24px}.row{display:grid;grid-template-columns:480px 1fr;gap:24px;align-items:start;border-top:1px solid #26262c;padding:18px 0}
img{width:100%;border-radius:10px;display:block}.t{color:#9c9ca6;font-size:14px}.say{font-size:20px;font-weight:600;margin:6px 0}
.warn{color:#ffb020;font-size:14px}@media(max-width:800px){.row{grid-template-columns:1fr}}</style></head><body><main>
<h1>Review: ${h(plan.title)}</h1><p class="t">One still per line, taken as the line finishes. Check that each picture shows what the words claim. Video: ${h(video.video)}</p>
${rows.map((r) => `<section class="row"><img src="${h(r.file)}" alt="Still for ${h(r.id)}"><div><div class="t">${h(r.id)} · ${fmt(r.at)}</div><p class="say">${h(r.text)}</p>${r.over ? `<p class="warn">The actions ran ${r.over.seconds} s longer than the words; there is a pause here.</p>` : ''}</div></section>`).join('\n')}
</main></body></html>`;
  writeFileSync(join(paths.review, 'review.html'), html);
  return { html: join(paths.review, 'review.html'), sheet: join(paths.review, 'sheet.jpg'), url: pathToFileURL(join(paths.review, 'review.html')).href, rows };
}
