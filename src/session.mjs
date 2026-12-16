// Films the plan in a fresh browser, paced by the narration.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readManifest } from './audio.mjs';
import { launchBrowser } from './browser.mjs';
import { writeCards } from './cards.mjs';
import { createDriver } from './driver.mjs';
import { STEP_VERBS, envNames, withEnv } from './plan.mjs';
import { requireBrowser } from './tools.mjs';
import { UserError, sleep } from './util.mjs';

async function runStep(d, step) {
  const verb = Object.keys(step).find((k) => k in STEP_VERBS);
  const v = step[verb];
  switch (verb) {
    case 'goto': {
      const url = withEnv(v);
      if (!/^(https?:\/\/|file:\/\/\/)/i.test(url)) throw new UserError(`"goto" must open an http(s):// or file:/// address, but it resolved to "${url}".`);
      return d.goto(url);
    }
    case 'click': return d.click(v, { at: step.at });
    case 'hover': return d.hover(v);
    case 'fill': return d.fill(v, withEnv(step.text), step.delay);
    case 'type': return d.type(withEnv(v), step.delay);
    case 'key': return d.key(v, step.times);
    case 'pick': return d.pick(v, withEnv(step.text));
    case 'wait': return sleep(v);
    case 'waitFor': return d.waitFor(v, step.timeout);
    case 'waitGone': return d.waitGone(v, step.timeout);
    case 'spot': return d.spot(v, step.ms, step.pad);
    case 'scrollTo': return d.scrollTo(v);
    case 'wheel': return d.wheel(v, step.dy, step.times);
    default: throw new Error(`unknown step ${verb}`);
  }
}

async function runSteps(d, line, key) {
  for (const [i, step] of line[key].entries()) {
    try {
      await runStep(d, step);
    } catch (e) {
      if (e instanceof UserError) throw e;
      const verb = Object.keys(step).find((k) => k in STEP_VERBS);
      e.message = `Line "${line.id}", ${key === 'before' ? 'before-step' : 'step'} ${i + 1} (${verb}): ${e.message}`;
      throw e;
    }
  }
}

export async function filmTutorial(plan, paths, { log = () => {} } = {}) {
  const manifest = readManifest(paths);
  const stale = plan.lines.filter((l) => !manifest.clips[l.id]).map((l) => l.id);
  if (stale.length) throw new UserError(`The narration does not cover ${stale.join(', ')}. The plan changed since \`voiceover voice\`; run it again.`);
  const unset = envNames(plan).filter((n) => process.env[n] === undefined);
  if (unset.length) throw new UserError(`Set these environment variables first (the plan reads them): ${unset.join(', ')}`);

  const cards = writeCards(plan, paths.cards, manifest.mode);
  rmSync(paths.run, { recursive: true, force: true });
  mkdirSync(paths.run, { recursive: true });
  const { width, height } = plan.viewport;
  const browser = await launchBrowser(requireBrowser(), { width, height });
  const d = await createDriver(browser.page, { width, height, accent: plan.brand.color });
  const stopKeepingVisible = await d.keepVisible(browser.page.targetId);
  const timeline = [];
  const overruns = [];
  let current = null;
  try {
    const [first] = plan.lines;
    if (first.card) { await d.goto(cards[first.card]); await d.hideCursor(); } else { current = first; await runSteps(d, first, 'before'); }
    await sleep(700);
    const stopFilm = await d.startFilm(join(paths.run, 'frames'));
    const T0 = Date.now();
    await sleep(500);
    for (const [i, line] of plan.lines.entries()) {
      current = line;
      if (line.card && i > 0) { await d.goto(cards[line.card]); await d.hideCursor(); await sleep(400); }
      if (i > 0) await runSteps(d, line, 'before');   // the first line's ran before filming began
      const dur = manifest.clips[line.id].dur;
      const start = Date.now();
      timeline.push({ id: line.id, start: (start - T0) / 1000, dur });
      log(`  ${String(i + 1).padStart(2)}. ${line.id}`);
      if (line.chapterNumber) await d.chapter(line.chapterNumber, line.chapter);
      await runSteps(d, line, 'steps');
      const left = start + dur * 1000 + line.tail - Date.now();
      if (left > 0) await sleep(left);
      else if (left < -1500) overruns.push({ id: line.id, seconds: Math.round(-left / 100) / 10 });
      timeline.at(-1).done = (Date.now() - T0) / 1000;      // words and actions both finished
    }
    await sleep(900);
    const frames = await stopFilm();
    const result = { T0, mode: manifest.mode, viewport: plan.viewport, timeline, overruns, frames: frames.length };
    writeFileSync(join(paths.run, 'timeline.json'), `${JSON.stringify(result, null, 1)}\n`);
    return result;
  } catch (e) {
    const shot = join(paths.run, 'error.jpg');
    await d.screenshot(shot).catch(() => {});
    if (!(e instanceof UserError)) e.message += `\nA screenshot of the moment it failed: ${shot}`;
    if (current && !e.message.includes(current.id)) e.message = `Line "${current.id}": ${e.message}`;
    throw e;
  } finally {
    stopKeepingVisible();
    await browser.close();
  }
}
