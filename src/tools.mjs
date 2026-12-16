// Locate Chrome (or Edge / Chromium / Brave) and ffmpeg on Windows, macOS and Linux.
import { join } from 'node:path';
import { IS_MAC, IS_WIN, UserError, findBelow, firstExisting, run, which } from './util.mjs';

export function findBrowser() {
  if (process.env.CHROME_PATH) return firstExisting([process.env.CHROME_PATH]);
  if (IS_WIN) {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA];
    return firstExisting(roots.flatMap((r) => r ? [
      join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(r, 'Chromium', 'Application', 'chrome.exe'),
      join(r, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ] : []));
  }
  if (IS_MAC) {
    return firstExisting([
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ]);
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) {
    const hit = which(name);
    if (hit) return hit;
  }
  return null;
}

/** ffmpeg and ffprobe. winget on Windows does not always update PATH for running shells. */
export function findFfmpeg() {
  const pick = (name) => {
    const env = process.env[name === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH'];
    if (env) return firstExisting([env]);
    const onPath = which(name);
    if (onPath) return onPath;
    if (IS_WIN && process.env.LOCALAPPDATA) {
      const winget = join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet');
      return firstExisting([join(winget, 'Links', `${name}.exe`)]) || findBelow(join(winget, 'Packages'), `${name}.exe`, 5);
    }
    if (IS_MAC) return firstExisting([`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`]);
    return null;
  };
  return { ffmpeg: pick('ffmpeg'), ffprobe: pick('ffprobe') };
}

export function requireBrowser() {
  const b = findBrowser();
  if (!b) throw new UserError('Chrome, Edge, Chromium or Brave was not found. Install Chrome, or set CHROME_PATH to the browser program. Run `voiceover doctor` for details.');
  return b;
}

export function requireFfmpeg() {
  const f = findFfmpeg();
  if (!f.ffmpeg || !f.ffprobe) throw new UserError('ffmpeg was not found. Run `voiceover doctor` to see how to install it.');
  return f;
}

/** Does this ffmpeg build have the subtitles (libass) filter? */
export async function ffmpegHasSubtitles(ffmpeg) {
  const r = await run(ffmpeg, ['-hide_banner', '-filters']);
  return /\bsubtitles\b/.test(r.stdout);
}

/** Length of a media file in seconds. */
export async function probeDuration(ffprobe, file) {
  const r = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const d = parseFloat(r.stdout);
  if (!Number.isFinite(d)) throw new Error(`Could not read the length of ${file}`);
  return d;
}

export const INSTALL_HINTS = {
  ffmpeg: IS_WIN ? 'winget install Gyan.FFmpeg' : IS_MAC ? 'brew install ffmpeg' : 'sudo apt install ffmpeg   (or your distribution\'s package manager)',
  browser: IS_WIN ? 'winget install Google.Chrome' : IS_MAC ? 'brew install --cask google-chrome' : 'install google-chrome or chromium from your package manager',
  node: 'https://nodejs.org (version 22.4 or newer)',
};
