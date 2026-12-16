// The computer's own voice: Windows speech, macOS `say`, or espeak-ng / espeak on Linux.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IS_MAC, IS_WIN, UserError, run, which } from './util.mjs';

const PS_SCRIPT = fileURLToPath(new URL('./tts-windows.ps1', import.meta.url));
const powershell = () => which('powershell') || which('pwsh');

export function ttsEngine() {
  if (IS_WIN) return powershell() ? 'windows' : null;
  if (IS_MAC) return which('say') ? 'say' : null;
  if (which('espeak-ng')) return 'espeak-ng';
  if (which('espeak')) return 'espeak';
  return null;
}

export const TTS_HINT = IS_WIN ? 'Windows speech should be built in; check that PowerShell runs.'
  : IS_MAC ? '`say` should be built into macOS.'
    : 'Install espeak-ng (sudo apt install espeak-ng), or record your own voice instead.';

export async function listVoices() {
  const engine = ttsEngine();
  if (engine === 'windows') {
    const r = await run(powershell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS_SCRIPT, '-List']);
    return r.stdout.split(/\r?\n/).filter(Boolean).map((l) => { const [name, lang] = l.split('\t'); return { name, lang }; });
  }
  if (engine === 'say') {
    const r = await run('say', ['-v', '?']);
    return r.stdout.split('\n').filter(Boolean).map((l) => { const m = l.match(/^(.+?)\s{2,}(\S+)/); return m ? { name: m[1].trim(), lang: m[2] } : null; }).filter(Boolean);
  }
  if (engine) {
    const r = await run(engine, ['--voices']);
    return r.stdout.split('\n').slice(1).filter(Boolean).map((l) => { const c = l.trim().split(/\s+/); return { name: c[3], lang: c[1] }; });
  }
  return [];
}

/**
 * Speak each job into a WAV/AIFF file. jobs: [{ text, out }]. Returns the files written.
 * Text always travels through a file, never the command line.
 */
export async function synthesize(jobs, { voice = '' } = {}) {
  const engine = ttsEngine();
  if (!engine) throw new UserError(`No computer voice is available. ${TTS_HINT}`);
  const tmp = mkdtempSync(join(tmpdir(), 'voiceover-tts-'));
  try {
    if (engine === 'windows') {
      const jobsFile = join(tmp, 'jobs.json');
      writeFileSync(jobsFile, JSON.stringify(jobs.map((j) => ({ text: j.text, out: j.out }))), 'utf8');
      const r = await run(powershell(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS_SCRIPT, '-Jobs', jobsFile, '-Voice', voice, '-Rate', '-1']);
      if (r.code !== 0) throw new UserError(`Windows speech failed: ${r.stderr.trim().split('\n')[0] || 'unknown error'}${voice ? ` (is "${voice}" installed? see: voiceover voices)` : ''}`);
      return jobs.map((j) => j.out);
    }
    const outs = [];
    for (const [i, j] of jobs.entries()) {
      const textFile = join(tmp, `line-${i}.txt`);
      writeFileSync(textFile, j.text, 'utf8');
      const args = engine === 'say'
        ? [...(voice ? ['-v', voice] : []), '-r', '170', '-o', j.out, '--file-format=WAVE', '--data-format=LEI16@48000', '-f', textFile]
        : [...(voice ? ['-v', voice] : []), '-s', '160', '-w', j.out, '-f', textFile];
      const r = await run(engine, args);
      if (r.code !== 0) throw new UserError(`${engine} failed on line ${i + 1}: ${r.stderr.trim().split('\n')[0]}`);
      outs.push(j.out);
    }
    return outs;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
