// Small helpers shared by every module. No dependencies.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import os from 'node:os';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const IS_WIN = process.platform === 'win32';
export const IS_MAC = process.platform === 'darwin';

/** Thrown for problems the user can fix; the CLI prints only the message. */
export class UserError extends Error {}

/** Run a program without a shell. Resolves with { code, stdout, stderr }. */
export function run(cmd, args = [], { cwd, input, timeout = 0, inherit = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true, stdio: inherit ? ['ignore', 'inherit', 'inherit'] : ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timer;
    if (!inherit) {
      child.stdout.on('data', (d) => { stdout += d; });
      child.stderr.on('data', (d) => { stderr += d; });
      if (input !== undefined) child.stdin.end(input);
      else child.stdin.end();
    }
    if (timeout) timer = setTimeout(() => child.kill(), timeout);
    child.on('error', reject);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

/** Find an executable on PATH. Returns the full path or null. */
export function which(name) {
  const exts = IS_WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').map((e) => e.toLowerCase()) : [''];
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const file = join(dir, IS_WIN && !name.toLowerCase().endsWith(ext) ? name + ext : name);
      try {
        if (statSync(file).isFile()) return file;
      } catch { /* not here */ }
    }
  }
  return null;
}

/** First existing path from a list. */
export const firstExisting = (paths) => paths.find((p) => p && existsSync(p)) || null;

/** Recursively look for a file name below a folder, a few levels deep. */
export function findBelow(root, fileName, depth = 4) {
  if (!root || depth < 0 || !existsSync(root)) return null;
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && e.name.toLowerCase() === fileName.toLowerCase()) return join(root, e.name);
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const hit = findBelow(join(root, e.name), fileName, depth - 1);
    if (hit) return hit;
  }
  return null;
}

/** IPv4 addresses a phone on the same network could reach, Wi-Fi/Ethernet first. */
export function lanAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const virtual = /vmware|virtualbox|vbox|hyper-v|vethernet|docker|wsl|tailscale|zerotier|utun|bridge/i.test(name);
      out.push({ name, address: a.address, virtual });
    }
  }
  return out.sort((a, b) => a.virtual - b.virtual);
}

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 60) || 'tutorial';

/** Console output: messages, and warnings marked with "!". */
export const say = (...a) => console.log(...a);
export const warn = (...a) => console.warn('!', ...a);
