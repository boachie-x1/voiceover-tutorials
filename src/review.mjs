// Review page: one still per line, taken while it is being said, next to the words, with the
// video beside it and the stills on a 3D carousel. It is how you (or an agent) check that every
// sentence matches the picture before the video is shared.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lineText, readManifest } from './audio.mjs';
import { readRun } from './build.mjs';
import { requireFfmpeg } from './tools.mjs';
import { escapeHtml as h, run } from './util.mjs';

const STUDIO3D = readFileSync(new URL('./ui/studio3d.js', import.meta.url), 'utf8');
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// JSON that is safe inside a <script> element
const scriptJson = (v) => JSON.stringify(v).replace(/[<\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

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
    const thumb = `${String(i + 1).padStart(2, '0')}-${t.id}.thumb.jpg`;
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-ss', at.toFixed(2), '-i', video.video, '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '3', join(paths.review, file)]);
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-i', join(paths.review, file), '-vf', 'scale=480:-2', '-q:v', '5', join(paths.review, thumb)]);
    const over = filmed.overruns.find((o) => o.id === t.id);
    const line = byId[t.id] || { text: '' };
    rows.push({ file, thumb, id: t.id, start: Math.max(0, t.start + shift), at, text: lineText(manifest, line), chapter: line.chapter || (line.card === 'title' ? 'Opening' : line.card === 'end' ? 'Closing' : ''), over });
  }
  // one contact sheet, four stills across
  const list = rows.map((r) => `file '${r.file}'\nduration 1\n`).join('');
  writeFileSync(join(paths.review, 'stills.ffconcat'), `ffconcat version 1.0\n${list}`);
  await run(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'stills.ffconcat', '-vf', `scale=480:-2,tile=4x${Math.ceil(rows.length / 4)}:padding=4`, '-frames:v', '1', 'sheet.jpg'], { cwd: paths.review });

  // the carousel needs the stills as data: browsers do not let WebGL read local files
  const images = rows.map((r) => `data:image/jpeg;base64,${readFileSync(join(paths.review, r.thumb)).toString('base64')}`);
  const videoSrc = relative(paths.review, video.video).split(/[\\/]/).map(encodeURIComponent).join('/');
  const accent = plan.brand.color;
  const warnings = rows.filter((r) => r.over).length;
  const total = video.seconds || rows.at(-1).start + 5;

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Review · ${h(plan.title)}</title>
<style>
  :root { --accent: ${accent}; --muted: #9a9aa6; --warn: #ffb020; color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #f2f2f5; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(1100px 520px at 50% -160px, color-mix(in srgb, var(--accent) 24%, transparent), transparent 70%), #0a0a0d; }
  header { max-width: 1240px; margin: 0 auto; padding: 34px 24px 0; display: flex; flex-wrap: wrap; align-items: end; gap: 18px 28px; }
  .kicker { color: color-mix(in srgb, var(--accent) 70%, white); font-weight: 700; font-size: 13px; letter-spacing: .1em; text-transform: uppercase; }
  h1 { margin: 6px 0 0; font-size: clamp(26px, 3.4vw, 40px); letter-spacing: -.02em; line-height: 1.1; }
  .stats { display: flex; gap: 10px; margin-left: auto; flex-wrap: wrap; }
  .stat { padding: 10px 16px; border-radius: 14px; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.08); min-width: 92px; }
  .stat b { display: block; font-size: 22px; line-height: 1.1; }
  .stat span { font-size: 12px; color: var(--muted); }
  .stat.warn b { color: var(--warn); }
  .stage { position: relative; height: clamp(260px, 38vh, 420px); margin: 10px 0 0; }
  .stage canvas { width: 100%; height: 100%; display: block; cursor: grab; outline: none; }
  .stage canvas:active { cursor: grabbing; }
  .stage canvas:focus-visible { box-shadow: inset 0 0 0 3px var(--accent); }
  .caption { text-align: center; margin: -6px auto 0; max-width: 760px; padding: 0 24px; min-height: 52px; }
  .caption small { color: var(--muted); font-weight: 600; letter-spacing: .04em; }
  .caption p { margin: 2px 0 0; font-weight: 650; font-size: 17px; }
  .help { text-align: center; color: var(--muted); font-size: 13px; margin: 4px 0 0; }
  main { max-width: 1240px; margin: 26px auto 60px; padding: 0 24px; display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr); gap: 28px; align-items: start; }
  .player { position: sticky; top: 20px; }
  video { width: 100%; border-radius: 18px; background: #000; display: block; box-shadow: 0 30px 70px -30px rgba(0,0,0,.8); }
  .player p { color: var(--muted); font-size: 13px; margin: 10px 4px 0; word-break: break-all; }
  ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
  .row { display: grid; grid-template-columns: 176px 1fr; gap: 16px; padding: 10px; border-radius: 18px; background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.06); cursor: pointer; transition: background .2s, border-color .2s, transform .2s; }
  .row:hover { background: rgba(255,255,255,.06); }
  .row.now { border-color: color-mix(in srgb, var(--accent) 70%, transparent); background: color-mix(in srgb, var(--accent) 9%, transparent); }
  .row:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  .row img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 11px; display: block; }
  .meta { display: flex; gap: 8px; align-items: center; color: var(--muted); font-size: 12px; font-weight: 650; }
  .chip { padding: 2px 9px; border-radius: 999px; background: color-mix(in srgb, var(--accent) 18%, transparent); color: color-mix(in srgb, var(--accent) 70%, white); text-transform: uppercase; letter-spacing: .06em; font-size: 10.5px; }
  .say { margin: 4px 0 0; font-weight: 600; font-size: 15.5px; line-height: 1.45; }
  .warn { margin: 6px 0 0; color: var(--warn); font-size: 13px; }
  .full { font-size: 12px; color: var(--muted); }
  @media (max-width: 900px) { main { grid-template-columns: 1fr; } .player { position: static; } .stats { margin-left: 0; } }
  @media (max-width: 520px) { .row { grid-template-columns: 1fr; } }
</style></head><body>
<header>
  <div><div class="kicker">Review before sharing</div><h1>${h(plan.title)}</h1></div>
  <div class="stats">
    <div class="stat"><b>${rows.length}</b><span>lines</span></div>
    <div class="stat"><b>${fmt(total)}</b><span>length</span></div>
    <div class="stat${warnings ? ' warn' : ''}"><b>${warnings}</b><span>${warnings === 1 ? 'pause to check' : 'pauses to check'}</span></div>
  </div>
</header>
<section class="stage" id="stage" aria-label="Stills of every line, in 3D. Drag or use the arrow keys to turn; Enter plays that line.">
  <canvas id="carousel" tabindex="0"></canvas>
</section>
<div class="caption" aria-live="polite"><small id="cap-n"></small><p id="cap-t"></p></div>
<p class="help" id="help">Drag the stills or use ← → · click the front one to play that line</p>
<main>
  <section class="player">
    <video id="video" src="${h(videoSrc)}" controls preload="metadata"></video>
    <p>One still per line, taken as the line finishes. Check that each picture shows what its words say.<br>${h(video.video)}</p>
  </section>
  <ol id="rows">
${rows.map((r, i) => `    <li class="row" tabindex="0" data-i="${i}" aria-label="Play line ${i + 1} from ${fmt(r.start)}">
      <img src="${h(r.thumb)}" alt="Still for line ${i + 1}" loading="lazy">
      <div>
        <div class="meta"><span>${i + 1} · ${fmt(r.start)}</span>${r.chapter ? `<span class="chip">${h(r.chapter)}</span>` : ''}<a class="full" href="${h(r.file)}" target="_blank" rel="noopener">full size</a></div>
        <p class="say">${h(r.text)}</p>
        ${r.over ? `<p class="warn">The actions ran ${r.over.seconds} s longer than the words, so the video pauses here.</p>` : ''}
      </div>
    </li>`).join('\n')}
  </ol>
</main>
<script type="application/json" id="data">${scriptJson({ rows: rows.map((r) => ({ start: r.start, text: r.text })), images, accent })}</script>
<script>${STUDIO3D}</script>
<script>
(() => {
  const data = JSON.parse(document.getElementById('data').textContent);
  const video = document.getElementById('video');
  const rows = [...document.querySelectorAll('.row')];
  const play = (i) => {
    video.currentTime = data.rows[i].start + 0.05;
    video.play().catch(() => {});
    rows[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const caption = (i) => {
    document.getElementById('cap-n').textContent = 'Line ' + (i + 1) + ' of ' + data.rows.length;
    document.getElementById('cap-t').textContent = data.rows[i].text;
  };
  let carousel = null;
  try {
    carousel = window.Studio3D && Studio3D.create(document.getElementById('carousel'), { scene: 'carousel', accent: data.accent, images: data.images, onPick: play, onFront: caption });
  } catch (e) { carousel = null; }
  if (!carousel) {
    document.getElementById('stage').hidden = true;
    document.getElementById('help').hidden = true;
    caption(0);
  }
  rows.forEach((row, i) => {
    row.addEventListener('click', (e) => { if (!e.target.closest('a')) { play(i); if (carousel) carousel.focus(i); } });
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(i); if (carousel) carousel.focus(i); } });
  });
  let shown = -1;
  video.addEventListener('timeupdate', () => {
    let i = 0;
    data.rows.forEach((r, k) => { if (video.currentTime >= r.start - 0.05) i = k; });
    if (i === shown) return;
    shown = i;
    rows.forEach((r, k) => r.classList.toggle('now', k === i));
    if (carousel && !video.paused) carousel.focus(i);
  });
})();
</script>
</body></html>`;
  writeFileSync(join(paths.review, 'review.html'), html);
  return { html: join(paths.review, 'review.html'), sheet: join(paths.review, 'sheet.jpg'), url: pathToFileURL(join(paths.review, 'review.html')).href, rows };
}
