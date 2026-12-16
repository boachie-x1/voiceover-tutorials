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
  body { background: #121214; color: #f2f2f2; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-size: ${Math.round((height / 1080) * 16)}px; }
  .wrap { display: grid; grid-template-columns: 1.2fr .8fr; align-items: center; height: 100%; padding: 0 0 0 7em; animation: in .8s .2s ease-out both; }
  .brand { font-size: 1.9em; font-weight: 600; color: #a3a3a8; }
  .brand::before { content: ""; display: inline-block; width: .5em; height: .5em; margin-right: .5em; border-radius: 2px; background: ${accent}; vertical-align: .05em; }
  h1 { font-size: 6.6em; line-height: 1.05; font-weight: 700; letter-spacing: -.02em; margin-top: .3em; }
  .sub { font-size: 2.1em; color: #a3a3a8; margin-top: .8em; max-width: 26em; }
  ol { margin: 3.2em 0 0; padding: 0; list-style: none; counter-reset: c; font-size: 1.9em; color: #d6d6da; }
  li { counter-increment: c; padding: .35em 0; }
  li::before { content: counter(c); display: inline-block; width: 1.6em; color: #77777d; font-variant-numeric: tabular-nums; }
  .stage { position: relative; height: 100%; }
  canvas { position: absolute; inset: 6% 0 6% -4%; width: 104%; height: 88%; }
  @keyframes in { from { opacity: 0 } to { opacity: 1 } }`;

const page = (title, style, body, accent) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${h(title)}</title><style>${style}</style></head><body>${body}
<script>${STUDIO3D}</script>
<script>Studio3D.create(document.querySelector('canvas'), { accent: ${JSON.stringify(accent)}, forceMotion: true });</script>
</body></html>`;

/** Writes title.html and end.html; returns their file:// URLs. */
export function writeCards(plan, dir) {
  mkdirSync(dir, { recursive: true });
  const accent = plan.brand.color;     // validated as #rrggbb by the plan checks
  const chapters = plan.lines.filter((l) => l.chapter).slice(0, 6);
  const titleLine = plan.lines.find((l) => l.card === 'title');
  const endLine = plan.lines.find((l) => l.card === 'end');
  const stage = '<div class="stage"><canvas aria-hidden="true"></canvas></div>';
  const titleHtml = page(plan.title, css(accent, plan.viewport), `
    <div class="wrap"><div>
      <div class="brand">${h(plan.brand.name)}</div>
      <h1>${h(titleLine?.headline || plan.title)}</h1>
      ${plan.subtitle || titleLine?.note ? `<p class="sub">${h(titleLine?.note || plan.subtitle)}</p>` : ''}
      ${chapters.length > 1 ? `<ol>${chapters.map((c) => `<li>${h(c.chapter)}</li>`).join('')}</ol>` : ''}
    </div>${stage}</div>`, accent);
  const endHtml = page(plan.title, css(accent, plan.viewport), `
    <div class="wrap"><div>
      <div class="brand">${h(plan.brand.name)}</div>
      <h1>${h(endLine?.headline || 'Thanks for watching')}</h1>
      ${endLine?.note ? `<p class="sub">${h(endLine.note)}</p>` : ''}
    </div>${stage}</div>`, accent);
  writeFileSync(join(dir, 'title.html'), titleHtml);
  writeFileSync(join(dir, 'end.html'), endHtml);
  return { title: pathToFileURL(join(dir, 'title.html')).href, end: pathToFileURL(join(dir, 'end.html')).href };
}
