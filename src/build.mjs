// Assemble the filmed frames, the narration and the subtitles into an MP4.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lineText, readManifest } from './audio.mjs';
import { buildSrt, concatScript, snapFrames } from './timing.mjs';
import { ffmpegHasSubtitles, probeDuration, requireFfmpeg } from './tools.mjs';
import { IS_MAC, IS_WIN, UserError, run, slugify } from './util.mjs';

const FPS = 30;
const FONT = IS_WIN ? 'Segoe UI Semibold' : IS_MAC ? 'Helvetica Neue' : 'DejaVu Sans';

export function readRun(paths) {
  const tl = join(paths.run, 'timeline.json');
  if (!existsSync(tl)) throw new UserError('Nothing has been filmed yet. Run `voiceover film <project>` first.');
  return {
    run: JSON.parse(readFileSync(tl, 'utf8')),
    frames: JSON.parse(readFileSync(join(paths.run, 'frames', 'frames.json'), 'utf8')),
  };
}

const ffmeta = (s) => String(s).replace(/[=;#\\\n]/g, (c) => `\\${c}`);

export async function buildVideo(plan, paths, { burn = true, log = () => {} } = {}) {
  const { ffmpeg, ffprobe } = requireFfmpeg();
  const manifest = readManifest(paths);
  const { run: filmed, frames } = readRun(paths);
  if (!frames.length) throw new UserError('The film has no frames. Run `voiceover film` again with the browser window left open.');

  const shift = filmed.T0 / 1000 - frames[0].t;                 // where narration time 0 falls in the video
  const lastLine = filmed.timeline.at(-1);
  const total = Math.max(frames.at(-1).t - frames[0].t + 0.6, lastLine.start + shift + lastLine.dur + 1.2);
  const at = (id) => filmed.timeline.find((t) => t.id === id).start + shift;

  writeFileSync(join(paths.run, 'frames.ffconcat'), concatScript(snapFrames(frames, FPS, total)));

  const byId = Object.fromEntries(plan.lines.map((l) => [l.id, l]));
  const srt = buildSrt(filmed.timeline.map((t) => ({ start: t.start + shift, dur: t.dur, text: lineText(manifest, byId[t.id] || { id: t.id, text: '' }) })));
  writeFileSync(join(paths.run, 'subs.srt'), srt);

  // chapter markers, so players can jump between sections
  const marks = plan.lines.filter((l) => l.card || l.chapter).map((l) => ({ start: at(l.id), title: l.card === 'title' ? 'Introduction' : l.card === 'end' ? 'Wrap-up' : l.chapter }));
  let meta = `;FFMETADATA1\ntitle=${ffmeta(plan.title)}\n`;
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].start : total;
    meta += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(Math.max(0, m.start) * 1000)}\nEND=${Math.round(end * 1000)}\ntitle=${ffmeta(m.title)}\n`;
  });
  writeFileSync(join(paths.run, 'chapters.txt'), meta);

  const canBurn = burn && await ffmpegHasSubtitles(ffmpeg);
  if (burn && !canBurn) log('This ffmpeg cannot draw subtitles onto the picture, so they are added as a track you can switch on instead.');

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'frames.ffconcat', '-f', 'ffmetadata', '-i', 'chapters.txt'];
  const narrated = filmed.timeline.filter((t) => manifest.clips[t.id]?.file);
  for (const t of narrated) args.push('-i', join(paths.audio, manifest.clips[t.id].file));
  let subsInput = null;
  if (!canBurn) { subsInput = 2 + narrated.length; args.push('-i', 'subs.srt'); }

  const style = `FontName=${FONT},FontSize=17,PrimaryColour=&H00FFFFFF,OutlineColour=&H38101014,BorderStyle=3,Outline=7,Shadow=0,MarginV=22,Alignment=2`;
  const filters = [`[0:v]fps=${FPS},scale=in_range=pc:out_range=tv,format=yuv420p${canBurn ? `,subtitles=subs.srt:force_style='${style}'` : ''}[v]`];
  if (narrated.length) {
    narrated.forEach((t, i) => filters.push(`[${i + 2}:a]adelay=${Math.max(0, Math.round((t.start + shift) * 1000))}:all=1[a${i}]`));
    filters.push(`${narrated.map((_, i) => `[a${i}]`).join('')}amix=inputs=${narrated.length}:normalize=0,apad,atrim=0:${total.toFixed(3)},loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]`);
  }
  args.push('-filter_complex', filters.join(';'), '-map', '[v]');
  if (narrated.length) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '160k');
  if (subsInput !== null) args.push('-map', `${subsInput}:s`, '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng');
  args.push('-map_metadata', '1', '-map_chapters', '1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', '-t', total.toFixed(3), 'video.mp4');

  log('Encoding the video…');
  const r = await run(ffmpeg, args, { cwd: paths.run });
  if (r.code !== 0) throw new Error(`ffmpeg failed:\n${r.stderr.trim().split('\n').slice(-6).join('\n')}`);

  mkdirSync(paths.out, { recursive: true });
  const suffix = filmed.mode === 'silent' ? 'captioned' : 'narrated';
  const base = join(paths.out, `${slugify(plan.title)}-${suffix}`);
  copyFileSync(join(paths.run, 'video.mp4'), `${base}.mp4`);
  writeFileSync(`${base}.srt`, srt);
  return { video: `${base}.mp4`, subtitles: `${base}.srt`, seconds: await probeDuration(ffprobe, `${base}.mp4`), burned: canBurn, shift };
}
