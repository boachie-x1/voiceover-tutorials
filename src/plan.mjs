// The plan: what is said, and what happens on screen while it is said.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { UserError } from './util.mjs';

/** Keys a `key` step can press (the driver maps each to its key code). */
export const KEY_NAMES = ['Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];

export const STEP_VERBS = {
  goto: 'open a URL',
  click: 'click an element (add "at": "left" to click near its left edge, e.g. a date field)',
  hover: 'move the cursor onto an element',
  fill: 'click a field and type "text" into it',
  type: 'type text into whatever has focus',
  key: 'press a key: Enter, Tab, Escape, ArrowRight, ...',
  pick: 'choose a <select> option by typing the start of its label ("text")',
  wait: 'pause, in milliseconds',
  waitFor: 'wait until an element is on screen',
  waitGone: 'wait until an element has gone (a dialog closing, a spinner)',
  spot: 'draw a highlight ring around an element',
  scrollTo: 'scroll an element into view, or "top" / "bottom"',
  wheel: 'scroll inside an element with the mouse wheel',
};

const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const COLOR = /^#[0-9a-f]{6}$/i;
const ENV = /\$\{env:([A-Z0-9_]+)\}/g;

export function projectPaths(dir) {
  const root = resolve(dir);
  const work = join(root, '.voiceover');
  return {
    root,
    plan: join(root, 'plan.json'),
    takes: join(root, 'voice'),
    work,
    audio: join(work, 'audio'),
    run: join(work, 'run'),
    cards: join(work, 'cards'),
    review: join(work, 'review'),
    out: join(root, 'out'),
  };
}

export function loadPlan(dir) {
  const paths = projectPaths(dir);
  if (!existsSync(paths.plan)) throw new UserError(`No plan.json in ${paths.root}. Start one with: voiceover init ${dir}`);
  let raw;
  try { raw = JSON.parse(readFileSync(paths.plan, 'utf8')); } catch (e) { throw new UserError(`plan.json is not valid JSON: ${e.message}`); }
  const problems = validatePlan(raw);
  if (problems.length) throw new UserError(`plan.json has ${problems.length} problem${problems.length > 1 ? 's' : ''}:\n  - ${problems.join('\n  - ')}`);
  return normalizePlan(raw);
}

export function validatePlan(p) {
  const out = [];
  const isStr = (v, max = 600) => typeof v === 'string' && v.trim() !== '' && v.length <= max;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['the file must contain one JSON object'];
  if (!isStr(p.title, 120)) out.push('"title" is required (up to 120 characters)');
  if (p.subtitle !== undefined && !isStr(p.subtitle, 160)) out.push('"subtitle" must be text up to 160 characters');
  if (p.brand !== undefined) {
    if (typeof p.brand !== 'object' || p.brand === null) out.push('"brand" must be an object like {"name": "Acme", "color": "#ff5a1f"}');
    else {
      if (p.brand.name !== undefined && !isStr(p.brand.name, 60)) out.push('"brand.name" must be text up to 60 characters');
      if (p.brand.color !== undefined && !COLOR.test(p.brand.color)) out.push('"brand.color" must be a colour like "#ff5a1f"');
    }
  }
  if (p.viewport !== undefined) {
    const { width, height } = p.viewport || {};
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 640 || height < 360 || width > 3840 || height > 2160 || width % 2 || height % 2) {
      out.push('"viewport" must be {"width": W, "height": H} with even whole numbers, from 640×360 to 3840×2160');
    }
  }
  if (!Array.isArray(p.lines) || p.lines.length === 0) return [...out, '"lines" must be a list with at least one line'];
  const seen = new Set();
  p.lines.forEach((line, i) => {
    const at = `line ${i + 1}${line && line.id ? ` ("${line.id}")` : ''}`;
    if (!line || typeof line !== 'object') { out.push(`${at} must be an object`); return; }
    if (!ID.test(line.id || '')) out.push(`${at}: "id" must be 1–40 letters, digits, - or _, starting with a letter or digit`);
    else if (seen.has(line.id.toLowerCase())) out.push(`${at}: the id "${line.id}" is used twice`);
    else seen.add(line.id.toLowerCase());
    if (!isStr(line.text)) out.push(`${at}: "text" (what is said, also the subtitle) is required, up to 600 characters`);
    if (line.say !== undefined && !isStr(line.say)) out.push(`${at}: "say" must be text (how the computer voice should pronounce the line)`);
    if (line.chapter !== undefined && !isStr(line.chapter, 60)) out.push(`${at}: "chapter" must be text up to 60 characters`);
    if (line.card !== undefined && !['title', 'end'].includes(line.card)) out.push(`${at}: "card" must be "title" or "end"`);
    for (const k of ['headline', 'note']) if (line[k] !== undefined && !isStr(line[k], 160)) out.push(`${at}: "${k}" must be text up to 160 characters`);
    if (line.tail !== undefined && !(Number.isInteger(line.tail) && line.tail >= 0 && line.tail <= 10000)) out.push(`${at}: "tail" must be 0–10000 milliseconds`);
    for (const key of ['before', 'steps']) {
      if (line[key] === undefined) continue;
      if (!Array.isArray(line[key])) { out.push(`${at}: "${key}" must be a list of steps`); continue; }
      if (line.card && line[key].length) out.push(`${at}: a card line cannot have ${key}; put them on the next line`);
      line[key].forEach((s, j) => out.push(...validateStep(s).map((m) => `${at}, ${key} ${j + 1}: ${m}`)));
    }
    const extra = Object.keys(line).filter((k) => !['id', 'text', 'say', 'chapter', 'card', 'headline', 'note', 'tail', 'before', 'steps'].includes(k));
    if (extra.length) out.push(`${at}: unknown field${extra.length > 1 ? 's' : ''} ${extra.map((k) => `"${k}"`).join(', ')}`);
  });
  return out;
}

const isTarget = (t) => (typeof t === 'string' && t.trim() !== '')
  || (t && typeof t === 'object' && typeof t.text === 'string' && t.text.trim() !== ''
    && ['in', 'within'].every((k) => t[k] === undefined || typeof t[k] === 'string')
    && (t.contains === undefined || typeof t.contains === 'boolean')
    && Object.keys(t).every((k) => ['text', 'in', 'within', 'contains'].includes(k)));
const TARGET_HELP = 'must be a CSS selector, or {"text": "Visible label", "in": "button", "within": "dialog[open]"}';

export function validateStep(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return ['a step must be an object such as {"click": "#save"}'];
  const verbs = Object.keys(s).filter((k) => k in STEP_VERBS);
  if (verbs.length !== 1) return [`a step needs exactly one action out of: ${Object.keys(STEP_VERBS).join(', ')}`];
  const verb = verbs[0];
  const v = s[verb];
  const allowed = { goto: [], click: ['at'], hover: [], fill: ['text', 'delay'], type: ['delay'], key: ['times'], pick: ['text'], wait: [], waitFor: ['timeout'], waitGone: ['timeout'], spot: ['ms', 'pad'], scrollTo: [], wheel: ['dy', 'times'] }[verb];
  const out = [];
  const extra = Object.keys(s).filter((k) => k !== verb && !allowed.includes(k));
  if (extra.length) out.push(`"${verb}" does not take ${extra.map((k) => `"${k}"`).join(', ')}`);
  const int = (k, lo, hi) => {
    if (s[k] !== undefined && !(Number.isInteger(s[k]) && s[k] >= lo && s[k] <= hi)) out.push(`"${k}" must be a whole number from ${lo} to ${hi}`);
  };
  switch (verb) {
    case 'goto':
      if (typeof v !== 'string' || !/^(https?:\/\/|file:\/\/\/|\$\{env:)/i.test(v)) out.push('"goto" must be an http(s):// or file:/// address');
      break;
    case 'click': case 'hover': case 'waitFor': case 'waitGone': case 'spot': case 'wheel':
      if (!isTarget(v)) out.push(`"${verb}" ${TARGET_HELP}`);
      break;
    case 'scrollTo':
      if (!(v === 'top' || v === 'bottom' || isTarget(v))) out.push(`"scrollTo" must be "top", "bottom", or an element that ${TARGET_HELP.replace('must be ', 'is ')}`);
      break;
    case 'fill': case 'pick':
      if (!isTarget(v)) out.push(`"${verb}" ${TARGET_HELP}`);
      if (typeof s.text !== 'string' || s.text === '') out.push(`"${verb}" needs "text"`);
      break;
    case 'type':
      if (typeof v !== 'string' || v === '') out.push('"type" must be the text to type');
      break;
    case 'key':
      if (!KEY_NAMES.includes(v)) out.push(`"key" must be one of: ${KEY_NAMES.join(', ')}`);
      break;
    case 'wait':
      if (!(Number.isInteger(v) && v >= 0 && v <= 60000)) out.push('"wait" must be 0–60000 milliseconds');
      break;
    default:
  }
  if (s.at !== undefined && s.at !== 'left') out.push('"at" can only be "left"');
  int('delay', 0, 1000); int('times', 1, 50); int('timeout', 100, 120000); int('ms', 300, 20000); int('pad', 0, 60); int('dy', -5000, 5000);
  return out;
}

function normalizePlan(p) {
  let chapter = 0;
  const lines = p.lines.map((l) => {
    const n = { ...l, before: l.before || [], steps: l.steps || [], tail: l.tail ?? 450 };
    if (l.chapter) n.chapterNumber = ++chapter;
    return n;
  });
  return {
    title: p.title,
    subtitle: p.subtitle || '',
    brand: { name: p.brand?.name || p.title, color: p.brand?.color || '#ff5a1f' },
    viewport: p.viewport || { width: 1920, height: 1080 },
    lines,
  };
}

/** Replace ${env:NAME} with the environment variable. Secrets stay out of the plan file. */
export function withEnv(value) {
  if (typeof value !== 'string') return value;
  return value.replace(ENV, (_, name) => {
    if (process.env[name] === undefined) throw new UserError(`The plan uses \${env:${name}}, but the environment variable ${name} is not set.`);
    return process.env[name];
  });
}

/** Every ${env:NAME} the plan uses, so the CLI can check them all before starting. */
export function envNames(plan) {
  const names = new Set();
  const walk = (v) => {
    if (typeof v === 'string') for (const m of v.matchAll(ENV)) names.add(m[1]);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(plan.lines);
  return [...names];
}

export const PLAN_TEMPLATE = {
  title: 'How to use Example',
  subtitle: 'A two-minute tour.',
  brand: { name: 'Example', color: '#ff5a1f' },
  viewport: { width: 1920, height: 1080 },
  lines: [
    { id: 'intro', card: 'title', text: 'Welcome. This short video shows you how to sign in and find your way around.' },
    {
      id: 'open', chapter: 'Sign in', text: 'Open the site, type your email, and click Continue.',
      before: [{ goto: 'https://example.com/' }],
      steps: [{ spot: 'h1', ms: 2500 }, { hover: 'a' }],
    },
    { id: 'outro', card: 'end', headline: 'That\'s it.', note: 'Questions? Ask your admin.', text: 'That\'s all there is to it. Thanks for watching.' },
  ],
};
