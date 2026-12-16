#!/usr/bin/env node
// voiceover: narrated screen-recorded tutorials of any website, in your own voice.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { prepareSilent, prepareSystemVoice, prepareTakes } from '../src/audio.mjs';
import { buildVideo } from '../src/build.mjs';
import { PLAN_TEMPLATE, STEP_VERBS, loadPlan, projectPaths } from '../src/plan.mjs';
import { phoneReachability, troubleshooting } from '../src/network.mjs';
import { qrSvg, qrTerminal } from '../src/qr.mjs';
import { startRecorder } from '../src/recorder.mjs';
import { makeReview } from '../src/review.mjs';
import { filmTutorial } from '../src/session.mjs';
import { INSTALL_HINTS, ffmpegHasSubtitles, findBrowser, findFfmpeg } from '../src/tools.mjs';
import { TTS_HINT, listVoices, ttsEngine } from '../src/tts.mjs';
import { UserError, lanAddresses, say, warn } from '../src/util.mjs';

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const HELP = `voiceover ${VERSION}: narrated screen-recorded tutorials, in your own voice

Usage: voiceover <command> [project folder] [options]

  doctor                     check this computer has what it needs
  init <dir>                 start a project with an example plan.json
  check <dir>                validate plan.json
  voice <dir> --mode <m>     make the narration. Modes:
                               phone     record each line on your phone (same Wi-Fi)
                               computer  record each line with this computer's microphone
                               takes     use recordings already in <dir>/voice: from the
                                         page, or voice-memo files named by line number
                                         (1.m4a, 2.mp3, …) or by line id (intro.m4a)
                               system    the computer's built-in voice (--voice "Name")
                               silent    no narration, captions only
  voices                     list the computer voices you can use with --voice
  film <dir>                 film the plan in a fresh browser, paced by the narration
  build <dir> [--no-burn]    make the MP4 (+ .srt); --no-burn keeps subtitles switchable
  review <dir>               stills of every line next to its words, to check the video
  make <dir>                 film + build + review in one go
  clean <dir>                delete the working files in <dir>/.voiceover

Step actions in plan.json:
${Object.entries(STEP_VERBS).map(([k, v]) => `  ${k.padEnd(9)} ${v}`).join('\n')}
`;

function parseArgs(argv) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) flags[k] = v;
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) flags[k] = argv[++i];
      else flags[k] = true;
    } else pos.push(a);
  }
  return { cmd: pos[0], dir: pos[1], flags };
}

const needDir = (dir) => {
  if (!dir) throw new UserError('Which project folder? For example: voiceover make ./my-tutorial');
  return dir;
};
const rel = (p) => { const r = relative(process.cwd(), p); return !r ? '.' : r.startsWith('..') || isAbsolute(r) ? p : r; };

async function doctor() {
  let ok = true;
  const line = (good, label, detail, fix) => {
    say(`${good ? '✓' : '✗'} ${label.padEnd(16)} ${detail}`);
    if (!good && fix) { say(`  ${' '.repeat(16)} fix: ${fix}`); ok = false; }
  };
  const [major, minor] = process.versions.node.split('.').map(Number);
  line(major > 22 || (major === 22 && minor >= 4), 'Node.js', process.version, INSTALL_HINTS.node);
  const browser = findBrowser();
  line(!!browser, 'Browser', browser || 'not found', INSTALL_HINTS.browser);
  const { ffmpeg, ffprobe } = findFfmpeg();
  line(!!ffmpeg && !!ffprobe, 'ffmpeg', ffmpeg || 'not found', INSTALL_HINTS.ffmpeg);
  if (ffmpeg) line(true, 'Burned subtitles', (await ffmpegHasSubtitles(ffmpeg)) ? 'yes' : 'no (subtitles will be a switchable track)');
  const engine = ttsEngine();
  if (engine) {
    const voices = await listVoices().catch(() => []);
    line(true, 'Computer voice', `${engine}${voices.length ? `, ${voices.length} voice${voices.length > 1 ? 's' : ''}` : ''}`);
  } else line(true, 'Computer voice', `none (only needed for --mode system). ${TTS_HINT}`);
  const lan = lanAddresses().filter((a) => !a.virtual);
  if (!lan.length) line(true, 'Phone recording', 'not on a network yet (join Wi-Fi or your phone\'s hotspot to record on the phone)');
  else {
    const { problems, network } = await phoneReachability(lan[0].name);
    line(!problems.length, 'Phone recording', `${lan[0].address} on ${network ? `"${network.name}" (${network.category.toLowerCase()})` : lan[0].name}${problems.length ? '' : ', phones can connect'}`);
    for (const p of problems) say(`  ${' '.repeat(16)} ${p.title}\n  ${' '.repeat(16)} fix: ${p.fix}`);
  }
  say(ok ? '\nReady.' : '\nFix the ✗ items above, then run `voiceover doctor` again.');
  return ok;
}

function init(dir) {
  const paths = projectPaths(needDir(dir));
  if (existsSync(paths.plan)) throw new UserError(`${rel(paths.plan)} already exists.`);
  mkdirSync(paths.root, { recursive: true });
  writeFileSync(paths.plan, `${JSON.stringify(PLAN_TEMPLATE, null, 2)}\n`);
  writeFileSync(join(paths.root, '.gitignore'), '.voiceover/\nout/\n');
  say(`Created ${rel(paths.plan)}. Edit it, then:\n  voiceover check ${dir}\n  voiceover voice ${dir} --mode phone\n  voiceover make ${dir}`);
}

function showLink(url, primary, others = [], qrFile = null) {
  say(`\n  ${url}${primary ? `   (on ${primary})` : ''}\n`);
  if (process.stdout.isTTY && !process.env.NO_COLOR) say(`${qrTerminal(url)}\n`);
  else if (qrFile) say(`  QR code image: ${qrFile}`);
  for (const o of others) say(`  Also: ${o.url}   (${o.name})`);
}

/** Runs the recording page until the speaker finishes (true) or Ctrl+C (false). */
async function runRecorder(plan, paths, mode, flags) {
  let connected = false;
  let hint = null;
  let firewallProblem = false;
  const qrFile = join(paths.work, 'recorder-link.svg');
  const onEvent = (e) => {
    if (e.type === 'connected') { connected = true; say(`✓ ${mode === 'phone' ? 'Phone' : 'Browser'} connected (${e.address}).`); }
    if (e.type === 'certificate') { connected = true; say(`… A device at ${e.address} reached this computer but stopped at the certificate warning. On the phone: Chrome → Advanced → Proceed; Safari → Show Details → visit this website.`); }
    if (e.type === 'saved') say(`✓ Saved "${e.id}" (${e.count} of ${e.total}).`);
    if (e.type === 'moved') {
      say('\nThis computer joined a different network. The new link:');
      writeFileSync(qrFile, qrSvg(e.urls[0].url));
      showLink(e.urls[0].url, e.urls[0].name, e.urls.slice(1), rel(qrFile));
      checkNetwork(e.urls[0].name);
    }
  };
  const checkNetwork = (adapter) => phoneReachability(adapter).then(({ problems, hint: h }) => {
    hint = h || null;
    firewallProblem = problems.length > 0;
    for (const p of problems) warn(`${p.title}\n  Fix: ${p.fix}`);
  });

  const rec = await startRecorder({ plan, takesDir: paths.takes, mode, port: Number(flags.port) || 0, onEvent });
  const first = rec.urls[0];
  if (mode === 'phone') {
    say('Scan this with your phone\'s camera, or type the link. The phone must be on the same network as this computer:');
    say('the same Wi-Fi, or this computer connected to the phone\'s own hotspot.');
    mkdirSync(paths.work, { recursive: true });
    writeFileSync(qrFile, qrSvg(first.url));
    showLink(first.url, first.name, rec.urls.slice(1), rel(qrFile));
    say(`\nThe phone will warn that the connection is not private: the recorder made its own certificate a moment ago.\nThat is expected on your own network. Chrome: Advanced → Proceed. Safari: Show Details → visit this website.`);
    checkNetwork(first.name);
  } else {
    say('Open this in your browser on this computer:');
    say(`\n  ${first.url}\n`);
  }
  say('\nRecord every line, then press "I\'m done" on the page. Ctrl+C stops; takes so far are kept.\n');

  const helpTimer = mode === 'phone' && setTimeout(() => {
    if (!connected) say(`\n${troubleshooting({ port: rec.port, firewallProblem })}${hint ? `\n  • ${hint}` : ''}\n`);
  }, 60_000);
  let onSigint;
  const interrupted = new Promise((resolve) => { onSigint = () => resolve(false); process.once('SIGINT', onSigint); });
  const finished = await Promise.race([rec.done.then(() => true), interrupted]);
  process.removeListener('SIGINT', onSigint);
  clearTimeout(helpTimer);
  await rec.close();
  say(finished ? '\nAll lines recorded. Recorder closed.' : `\nRecorder stopped. Your takes are kept in ${rel(paths.takes)}; run the same command to carry on.`);
  return finished;
}

async function voice(dir, flags) {
  const plan = loadPlan(needDir(dir));
  const paths = projectPaths(dir);
  const mode = flags.mode;
  if (mode === 'silent') {
    prepareSilent(plan, paths);
    say('Captions only: each line stays on screen long enough to read.');
    return;
  }
  if (mode === 'system') {
    say('Speaking every line with the computer voice…');
    const m = await prepareSystemVoice(plan, paths, { voice: typeof flags.voice === 'string' ? flags.voice : '' });
    say(`Done: ${Object.keys(m.clips).length} lines, ${Object.values(m.clips).reduce((a, c) => a + c.dur, 0).toFixed(0)} s.`);
    return;
  }
  if (mode === 'phone' || mode === 'computer') {
    const finished = await runRecorder(plan, paths, mode, flags);
    if (!finished) return;
  } else if (mode !== 'takes') {
    throw new UserError('Choose a narration mode: --mode phone | computer | takes | system | silent');
  }
  say('Cleaning up the takes (trim, de-clip, level)…');
  const m = await prepareTakes(plan, paths, { onWarn: warn });
  say(`Done: ${Object.keys(m.clips).length} lines, ${Object.values(m.clips).reduce((a, c) => a + c.dur, 0).toFixed(0)} s of your voice.`);
}

async function film(dir) {
  const plan = loadPlan(needDir(dir));
  const paths = projectPaths(dir);
  say('Filming in a fresh browser window. Leave it open (it can be behind other windows) until this finishes.');
  const r = await filmTutorial(plan, paths, { log: say });
  say(`Filmed ${r.timeline.length} lines, ${r.frames} frames.`);
  for (const o of r.overruns) warn(`"${o.id}": the actions took ${o.seconds} s longer than the words, so there is a pause. Shorten its steps or lengthen the line.`);
  return r;
}

async function build(dir, flags) {
  const plan = loadPlan(needDir(dir));
  const r = await buildVideo(plan, projectPaths(dir), { burn: flags['no-burn'] !== true, log: say });
  say(`Video: ${rel(r.video)} (${Math.floor(r.seconds / 60)}:${String(Math.round(r.seconds % 60)).padStart(2, '0')})\nSubtitles: ${rel(r.subtitles)}`);
  return r;
}

async function review(dir, video) {
  const plan = loadPlan(needDir(dir));
  const paths = projectPaths(dir);
  const v = video || { video: join(paths.run, 'video.mp4') };
  if (!existsSync(v.video)) throw new UserError('Build the video first: voiceover build <project>');
  const r = await makeReview(plan, paths, v);
  say(`Review: ${r.url}\nContact sheet: ${rel(r.sheet)}`);
  return r;
}

async function main() {
  const { cmd, dir, flags } = parseArgs(process.argv.slice(2));
  switch (cmd) {
    case 'doctor': process.exitCode = (await doctor()) ? 0 : 1; break;
    case 'init': init(dir); break;
    case 'check': loadPlan(needDir(dir)); say('plan.json is valid.'); break;
    case 'voices': {
      const v = await listVoices();
      say(v.length ? v.map((x) => `${x.name}${x.lang ? `  (${x.lang})` : ''}`).join('\n') : `No computer voices found. ${TTS_HINT}`);
      break;
    }
    case 'voice': await voice(dir, flags); break;
    case 'film': await film(dir); break;
    case 'build': await build(dir, flags); break;
    case 'review': await review(dir); break;
    case 'make': {
      await film(dir);
      const v = await build(dir, flags);
      await review(dir, v);
      break;
    }
    case 'clean': rmSync(projectPaths(needDir(dir)).work, { recursive: true, force: true }); say('Working files removed. Your plan, takes and videos are untouched.'); break;
    case undefined: case 'help': case '--help': say(HELP); break;
    case '--version': case 'version': say(VERSION); break;
    default: throw new UserError(`Unknown command "${cmd}". Run \`voiceover help\`.`);
  }
}

main().catch((e) => {
  console.error(e instanceof UserError ? e.message : `Something went wrong: ${e.stack || e.message}`);
  process.exitCode = 1;
});
