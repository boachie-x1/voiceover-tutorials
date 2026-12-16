// Turns the narration source (your takes, the computer voice, or none) into one clean WAV
// per line plus a manifest with each line's length. Recording and building read the manifest.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { matchTakes, readTexts } from './takes.mjs';
import { probeDuration, requireFfmpeg } from './tools.mjs';
import { synthesize } from './tts.mjs';
import { UserError, run } from './util.mjs';

const MANIFEST = 'manifest.json';
// trim silence at both ends, cut rumble, repair brief clipping, even out loud and soft words
const CLEAN_TAKE = 'highpass=f=80,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08,areverse,adeclip,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=120:makeup=2,adelay=120:all=1,apad=pad_dur=0.2';
const CLEAN_TTS = 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,adelay=100:all=1,apad=pad_dur=0.15';

export function readManifest(paths) {
  const file = join(paths.audio, MANIFEST);
  if (!existsSync(file)) throw new UserError('There is no narration yet. Run `voiceover voice <project>` first.');
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Seconds a line takes to read aloud at an easy pace, for silent (captions only) videos. */
export const readingTime = (text) => Math.max(2.2, text.trim().split(/\s+/).length / 2.6 + 0.8);

async function cleanTo(ffmpeg, input, output, filter) {
  const r = await run(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', input, '-af', filter, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', output]);
  if (r.code !== 0) throw new UserError(`ffmpeg could not process ${input}: ${r.stderr.trim().split('\n').pop()}`);
}

async function loudness(ffmpeg, file) {
  const r = await run(ffmpeg, ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-']);
  const mean = parseFloat((r.stderr.match(/mean_volume: (-?[\d.]+)/) || [])[1]);
  return Number.isFinite(mean) ? mean : -99;
}

function fresh(paths) {
  rmSync(paths.audio, { recursive: true, force: true });
  mkdirSync(paths.audio, { recursive: true });
}

function save(paths, manifest) {
  writeFileSync(join(paths.audio, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** Your own recorded takes (phone or computer). */
export async function prepareTakes(plan, paths, { onWarn = () => {} } = {}) {
  const { ffmpeg, ffprobe } = requireFfmpeg();
  const { byId, conflicts, unused } = matchTakes(paths.takes, plan.lines);
  if (conflicts.length) throw new UserError(conflicts.join('\n'));
  const missing = plan.lines.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => !byId[l.id]);
  if (missing.length) {
    throw new UserError([
      `${missing.length} of ${plan.lines.length} lines have no recording yet in ${paths.takes}:`,
      ...missing.map(({ l, n }) => `  ${n}. ${l.id}  →  name the file "${l.id}.m4a" or "${n}.m4a" (any audio type)`),
      ...(unused.length ? [`These audio files match no line: ${unused.join(', ')}`] : []),
      'Or run the recorder again: it keeps the takes you already made.',
    ].join('\n'));
  }
  fresh(paths);
  const texts = readTexts(paths.takes);
  const clips = {};
  for (const line of plan.lines) {
    const out = join(paths.audio, `${line.id}.wav`);
    await cleanTo(ffmpeg, join(paths.takes, byId[line.id]), out, CLEAN_TAKE);
    const dur = await probeDuration(ffprobe, out);
    if (dur < 0.6) throw new UserError(`The take for "${line.id}" is silent after trimming. Record it again.`);
    const mean = await loudness(ffmpeg, out);
    if (mean < -38) onWarn(`"${line.id}" is very quiet (${mean} dB). Consider recording it closer to the microphone.`);
    clips[line.id] = { file: `${line.id}.wav`, dur };
  }
  return save(paths, { mode: 'recorded', created: new Date().toISOString(), clips, texts });
}

/** The computer's built-in voice. */
export async function prepareSystemVoice(plan, paths, { voice = '' } = {}) {
  const { ffmpeg, ffprobe } = requireFfmpeg();
  fresh(paths);
  const raw = plan.lines.map((l) => ({ text: l.say || l.text, out: join(paths.audio, `${l.id}.raw.wav`) }));
  await synthesize(raw, { voice });
  const clips = {};
  for (const [i, line] of plan.lines.entries()) {
    const out = join(paths.audio, `${line.id}.wav`);
    await cleanTo(ffmpeg, raw[i].out, out, CLEAN_TTS);
    rmSync(raw[i].out, { force: true });
    clips[line.id] = { file: `${line.id}.wav`, dur: await probeDuration(ffprobe, out) };
  }
  return save(paths, { mode: 'computer-voice', voice: voice || 'default', created: new Date().toISOString(), clips, texts: {} });
}

/** No narration: captions stay on screen for a comfortable reading time. */
export function prepareSilent(plan, paths) {
  fresh(paths);
  const clips = Object.fromEntries(plan.lines.map((l) => [l.id, { file: null, dur: Math.round(readingTime(l.text) * 100) / 100 }]));
  return save(paths, { mode: 'silent', created: new Date().toISOString(), clips, texts: {} });
}

/** The words shown as subtitles for a line: an edit made while recording wins. */
export const lineText = (manifest, line) => manifest.texts?.[line.id] || line.text;
