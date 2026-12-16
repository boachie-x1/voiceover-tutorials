// Static checks: every script parses, nothing pulls in a dependency, no stray debugging.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const skip = new Set(['.git', 'node_modules', '.voiceover', 'out', 'voice']);
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(mjs|js)$/.test(name)) files.push(p);
  }
})(root);

const problems = [];
const builtins = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
for (const f of files) {
  const rel = relative(root, f);
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) problems.push(`${rel}: does not parse\n${r.stderr}`);
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?:^|\n)\s*import\s[^'"]*['"]([^'"]+)['"]/g)) {
    if (!m[1].startsWith('.') && !builtins.has(m[1])) problems.push(`${rel}: imports "${m[1]}", which is not built into Node`);
  }
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from/g)) {
    for (const name of m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean)) {
      if ((src.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length < 2) problems.push(`${rel}: imports ${name} but never uses it`);
    }
  }
  if (/\bdebugger\b|console\.debug/.test(src)) problems.push(`${rel}: leftover debugging`);
}
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (pkg.dependencies || pkg.devDependencies) problems.push('package.json: declares dependencies');

console.log(problems.length ? problems.join('\n') : `${files.length} files checked: all parse, no dependencies, no unused imports.`);
process.exitCode = problems.length ? 1 : 0;
