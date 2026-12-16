// Title and closing cards, as local HTML pages the recorder films like any other page.
// A 3D studio microphone turns beside the words, lit in the brand colour.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { escapeHtml as h } from './util.mjs';

const STUDIO3D = readFileSync(new URL('./ui/studio3d.js', import.meta.url), 'utf8');

const css = (accent, { width, height }) => `
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
  body { color: #f3f3f5; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-size: ${Math.round((height / 1080) * 16)}px;
    background:
      radial-gradient(70em 45em at 78% 42%, ${accent}38, transparent 62%),
      radial-gradient(60em 40em at 0% 110%, rgba(255,255,255,.05), transparent 60%),
      linear-gradient(180deg, #0d0d11, #08080a); }
  body::before { content: ""; position: fixed; inset: 0; pointer-events: none; opacity: .5;
    background-image: linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px);
    background-size: 4em 4em; mask-image: radial-gradient(60em 40em at 70% 50%, #000, transparent 75%); }
  .wrap { position: relative; display: grid; grid-template-columns: 1.15fr .85fr; align-items: center; height: 100%; padding: 0 0 0 7em; }
  .brand { display: inline-flex; align-items: center; gap: .7em; font-size: 2.2em; font-weight: 700; animation: up .8s .2s ease-out both; }
  .dot { width: .6em; height: .6em; border-radius: 50%; background: ${accent}; box-shadow: 0 0 1em ${accent}; }
  h1 { font-size: 7.4em; line-height: 1.02; font-weight: 800; letter-spacing: -.025em; margin-top: .35em; animation: up .9s .45s ease-out both; }
  h1 em { font-style: normal; color: ${accent}; }
  .sub { font-size: 2.15em; color: #a8a8b2; margin-top: .75em; max-width: 26em; animation: up .9s .7s ease-out both; }
  ol { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 1.1em; margin-top: 4em; }
  li { display: flex; align-items: center; gap: .8em; padding: .75em 1.4em .75em .75em; border-radius: 999px; font-size: 1.75em; font-weight: 650;
    background: linear-gradient(180deg, rgba(255,255,255,.07), rgba(255,255,255,.02)); border: 1px solid rgba(255,255,255,.1);
    box-shadow: 0 1em 2em -1em rgba(0,0,0,.6); animation: up .7s ease-out both; }
  li b { display: grid; place-items: center; width: 1.7em; height: 1.7em; border-radius: 50%; background: ${accent}; color: #fff; font-size: .85em; }
  .stage { position: relative; height: 100%; animation: fade 1.4s .1s ease-out both; }
  canvas { position: absolute; inset: 4% 0 4% -6%; width: 106%; height: 92%; }
  .tag { position: fixed; right: 3.8em; bottom: 3em; font-size: 1.3em; color: #6f6f78; letter-spacing: .12em; }
  @keyframes up { from { opacity: 0; transform: translateY(1.5em) } to { opacity: 1; transform: none } }
  @keyframes fade { from { opacity: 0; transform: scale(.94) } to { opacity: 1; transform: none } }`;

const page = (title, style, body, accent, glow = 0) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${h(title)}</title><style>${style}</style></head><body>${body}
<script>${STUDIO3D}</script>
<script>Studio3D.create(document.querySelector('canvas'), { accent: ${JSON.stringify(accent)}, glow: ${glow}, forceMotion: true });</script>
</body></html>`;

/** Writes title.html and end.html; returns their file:// URLs. */
export function writeCards(plan, dir, mode) {
  mkdirSync(dir, { recursive: true });
  const accent = plan.brand.color;     // validated as #rrggbb by the plan checks
  const label = mode === 'silent' ? 'SCREEN RECORDING · CAPTIONED' : 'SCREEN RECORDING · NARRATED';
  const chapters = plan.lines.filter((l) => l.chapter).slice(0, 6);
  const titleLine = plan.lines.find((l) => l.card === 'title');
  const endLine = plan.lines.find((l) => l.card === 'end');
  const stage = '<div class="stage"><canvas aria-hidden="true"></canvas></div>';
  const titleHtml = page(plan.title, css(accent, plan.viewport), `
    <div class="wrap"><div>
      <div class="brand"><span class="dot"></span>${h(plan.brand.name)}</div>
      <h1>${h(titleLine?.headline || plan.title)}<em>.</em></h1>
      ${plan.subtitle || titleLine?.note ? `<p class="sub">${h(titleLine?.note || plan.subtitle)}</p>` : ''}
      ${chapters.length > 1 ? `<ol>${chapters.map((c, i) => `<li style="animation-delay:${1.1 + i * 0.18}s"><b>${i + 1}</b>${h(c.chapter)}</li>`).join('')}</ol>` : ''}
    </div>${stage}</div><p class="tag">${label}</p>`, accent);
  const endHtml = page(plan.title, css(accent, plan.viewport), `
    <div class="wrap"><div>
      <div class="brand"><span class="dot"></span>${h(plan.brand.name)}</div>
      <h1>${h(endLine?.headline || 'Thanks for watching')}<em>.</em></h1>
      ${endLine?.note ? `<p class="sub">${h(endLine.note)}</p>` : ''}
    </div>${stage}</div><p class="tag">${label}</p>`, accent, 0.45);
  writeFileSync(join(dir, 'title.html'), titleHtml);
  writeFileSync(join(dir, 'end.html'), endHtml);
  return { title: pathToFileURL(join(dir, 'title.html')).href, end: pathToFileURL(join(dir, 'end.html')).href };
}
