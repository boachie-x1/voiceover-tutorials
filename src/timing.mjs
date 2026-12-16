// Pure timing helpers (unit tested).

/**
 * Place captured frames on a constant frame-rate grid. Each frame is snapped to the nearest
 * slot instead of being given its own rounded duration, so rounding never adds up to drift.
 * @param {{f: string, t: number}[]} frames real capture times in seconds
 * @returns {{ entries: {file: string, slot: number, slots: number}[], fps: number }}
 */
export function snapFrames(frames, fps, totalSeconds) {
  if (!frames.length) return { entries: [], fps };
  const t0 = frames[0].t;
  const slots = [];
  for (const fr of frames) {
    const k = Math.round((fr.t - t0) * fps);
    if (slots.length && slots.at(-1).slot === k) slots[slots.length - 1] = { file: fr.f, slot: k };
    else slots.push({ file: fr.f, slot: k });
  }
  const end = Math.max(slots.at(-1).slot + 1, Math.round(totalSeconds * fps));
  return {
    fps,
    entries: slots.map((s, i) => ({ ...s, slots: (i + 1 < slots.length ? slots[i + 1].slot : end) - s.slot })),
  };
}

/** ffmpeg concat-demuxer script for snapped frames (paths relative to the frames folder's parent). */
export function concatScript({ entries, fps }, folder = 'frames') {
  let s = 'ffconcat version 1.0\n';
  for (const e of entries) s += `file '${folder}/${e.file}'\noption framerate ${fps}\nduration ${(e.slots / fps).toFixed(6)}\n`;
  if (entries.length) s += `file '${folder}/${entries.at(-1).file}'\noption framerate ${fps}\n`;
  return s;
}

/** Split a line into subtitle-sized pieces at sentence (and colon) ends; join scraps onto the next piece. */
export function captionChunks(text, maxLen = 95) {
  const parts = (text.match(/[^.!?:;]+[.!?:;]+["')\]]*(\s|$)|[^.!?:;]+$/g) || [text]).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    if (out.length && (out.at(-1).length < 28 || (out.at(-1).length + p.length < 42))) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out.flatMap((c) => splitLong(c, maxLen));
}

// break a piece that is still too long at the comma (or else the space) nearest its middle, repeatedly
function splitLong(c, maxLen) {
  if (c.length <= maxLen) return [c];
  const mid = c.length / 2;
  const commas = [...c.matchAll(/, /g)].map((m) => m.index + 1).filter((i) => Math.abs(i - mid) < c.length / 4);
  const cut = commas.sort((x, y) => Math.abs(x - mid) - Math.abs(y - mid))[0] || c.lastIndexOf(' ', mid);
  if (cut <= 0) return [c];
  return [...splitLong(c.slice(0, cut).trim(), maxLen), ...splitLong(c.slice(cut).trim(), maxLen)];
}

export const srtTime = (seconds) => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

/**
 * Build SRT text. cues: [{ start, dur, text }] in video seconds. Pieces of one line share its
 * spoken time in proportion to their length.
 */
export function buildSrt(cues) {
  let n = 1;
  let out = '';
  for (const cue of cues) {
    const chunks = captionChunks(cue.text);
    const total = chunks.reduce((a, c) => a + c.length, 0);
    let at = cue.start;
    for (const c of chunks) {
      const len = (cue.dur * c.length) / total;
      out += `${n++}\n${srtTime(at)} --> ${srtTime(at + Math.max(0.3, len - 0.05))}\n${c}\n\n`;
      at += len;
    }
  }
  return out;
}
