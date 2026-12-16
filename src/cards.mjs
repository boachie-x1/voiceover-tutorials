// Title and closing cards, as local HTML pages the recorder films like any other page.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { escapeHtml as h } from './util.mjs';

const css = (accent, { width, height }) => `
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
  body { display: grid; place-items: center; color: #f3f3f5; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(1200px 700px at 78% 30%, ${accent}29, transparent 60%), radial-gradient(900px 600px at 10% 100%, rgba(255,255,255,.05), transparent 60%), #0c0c0e; }
  .wrap { width: 78%; }
  .brand { display: flex; align-items: center; gap: 16px; font-size: 38px; font-weight: 700; animation: up .8s .2s ease-out both; }
  .dot { width: 22px; height: 22px; border-radius: 50%; background: ${accent}; }
  h1 { font-size: 124px; line-height: 1.02; font-weight: 800; letter-spacing: -.02em; margin-top: 44px; animation: up .9s .45s ease-out both; }
  h1 em { font-style: normal; color: ${accent}; }
  .sub { font-size: 36px; color: #a7a7b0; margin-top: 26px; animation: up .9s .7s ease-out both; }
  ol { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(var(--n), 1fr); gap: 22px; margin-top: 76px; }
  li { background: #17171b; border: 1px solid #26262c; border-radius: 26px; padding: 28px 28px 32px; font-size: 29px; font-weight: 600; animation: up .7s ease-out both; }
  li b { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 16px; background: ${accent}; color: #fff; font-size: 25px; margin-bottom: 20px; }
  .tag { position: fixed; right: 60px; bottom: 48px; font-size: 21px; color: #77777f; letter-spacing: .05em; }
  @keyframes up { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: none } }`;

const page = (title, style, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${h(title)}</title><style>${style}</style></head><body>${body}</body></html>`;

/** Writes title.html and end.html; returns their file:// URLs. */
export function writeCards(plan, dir, mode) {
  mkdirSync(dir, { recursive: true });
  const accent = plan.brand.color;
  const label = mode === 'silent' ? 'SCREEN RECORDING · CAPTIONED' : 'SCREEN RECORDING · NARRATED';
  const chapters = plan.lines.filter((l) => l.chapter).slice(0, 6);
  const titleLine = plan.lines.find((l) => l.card === 'title');
  const endLine = plan.lines.find((l) => l.card === 'end');
  const titleHtml = page(plan.title, css(accent, plan.viewport), `
    <div class="wrap">
      <div class="brand"><span class="dot"></span>${h(plan.brand.name)}</div>
      <h1>${h(titleLine?.headline || plan.title)}<em>.</em></h1>
      ${plan.subtitle || titleLine?.note ? `<p class="sub">${h(titleLine?.note || plan.subtitle)}</p>` : ''}
      ${chapters.length > 1 ? `<ol style="--n:${chapters.length}">${chapters.map((c, i) => `<li style="animation-delay:${1.1 + i * 0.2}s"><b>${i + 1}</b>${h(c.chapter)}</li>`).join('')}</ol>` : ''}
    </div><p class="tag">${label}</p>`);
  const endHtml = page(plan.title, css(accent, plan.viewport), `
    <div class="wrap">
      <div class="brand"><span class="dot"></span>${h(plan.brand.name)}</div>
      <h1>${h(endLine?.headline || 'Thanks for watching')}<em>.</em></h1>
      ${endLine?.note ? `<p class="sub">${h(endLine.note)}</p>` : ''}
    </div><p class="tag">${label}</p>`);
  writeFileSync(join(dir, 'title.html'), titleHtml);
  writeFileSync(join(dir, 'end.html'), endHtml);
  return { title: pathToFileURL(join(dir, 'title.html')).href, end: pathToFileURL(join(dir, 'end.html')).href };
}
