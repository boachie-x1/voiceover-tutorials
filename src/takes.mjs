// Finding the recording for each line in a project's voice/ folder. Takes come from the
// recorder page (named by line id) or are copied in by hand from any voice-memo app, named
// by line id ("intro.m4a") or by line number ("3.m4a", "03 sign in.mp3").
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

/** Audio files ffmpeg reads that phones and recorders commonly produce. */
export const TAKE_EXTENSIONS = ['webm', 'm4a', 'mp4', 'mp3', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'amr', '3gp', 'caf', 'aiff', 'aif'];

/** Content types the recorder page may upload, and the extension each is saved under. */
export const UPLOAD_TYPES = {
  'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/wav': 'wav',
  'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/amr': 'amr',
  'audio/3gpp': '3gp', 'audio/x-caf': 'caf', 'audio/aiff': 'aiff', 'audio/x-aiff': 'aiff',
};

export const CONTENT_TYPE = { webm: 'audio/webm', m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', amr: 'audio/amr', '3gp': 'audio/3gpp', caf: 'audio/x-caf', aiff: 'audio/aiff', aif: 'audio/aiff' };

const audioFiles = (dir) => {
  try {
    return readdirSync(dir).filter((f) => !f.startsWith('.') && TAKE_EXTENSIONS.includes(extname(f).slice(1).toLowerCase()));
  } catch { return []; }
};

/**
 * Match takes to lines. A file named after a line's id wins over one named by its number.
 * Returns { byId: {id: file}, conflicts: [message], unused: [file] }.
 */
export function matchTakes(dir, lines) {
  const byId = {};
  const conflicts = [];
  const files = audioFiles(dir);
  const used = new Set();
  const idOf = new Map(lines.map((l) => [l.id.toLowerCase(), l.id]));
  for (const f of files) {
    const id = idOf.get(f.slice(0, -extname(f).length).toLowerCase());
    if (!id) continue;
    if (byId[id]) conflicts.push(`"${byId[id]}" and "${f}" are both recordings of "${id}"; delete one.`);
    else { byId[id] = f; used.add(f); }
  }
  const byNumber = {};
  for (const f of files) {
    if (used.has(f)) continue;
    const m = f.match(/^0*(\d{1,3})(?:[\s._-].*)?\.[^.]+$/);
    const line = m && lines[Number(m[1]) - 1];
    if (!line || byId[line.id]) continue;
    if (byNumber[line.id]) conflicts.push(`"${byNumber[line.id]}" and "${f}" are both numbered ${m[1]}; delete one.`);
    else { byNumber[line.id] = f; used.add(f); }
  }
  Object.assign(byId, byNumber);
  return { byId, conflicts, unused: files.filter((f) => !used.has(f)) };
}

/** The take for one line, or undefined. */
export const takeFor = (dir, lines, id) => matchTakes(dir, lines).byId[id];

/** Wording edits made in the recorder page: { id: text }. */
export function readTexts(dir) {
  try { return JSON.parse(readFileSync(join(dir, 'texts.json'), 'utf8')); } catch { return {}; }
}
