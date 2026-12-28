// smoke-esm — the ESM half of the consumer smoke test.
//
// scripts/smoke.mjs proves `require('hanzoai')` resolves to a build that
// carries the full API surface. It says nothing about `import ... from
// 'hanzoai'` — a Node 22 ESM consumer's own syntax — or about the file
// package.json's `exports["."].import` condition actually hands a bundler
// (Vite, webpack, Next.js' client build). That condition used to point at
// the same CommonJS file `require` does, which left the real ES module build
// under dist/esm/ dead: built, never resolved, never checked by anything.
//
// This proves both: the static import works end to end, and the file behind
// "import" is a distinct, genuinely-ESM artifact rather than the CommonJS
// build wearing another name.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const api = `${root}src/api/`;
const declared = readdirSync(api)
  .filter((f) => f.endsWith('.ts'))
  .flatMap((f) =>
    [...readFileSync(api + f, 'utf8').matchAll(/^export class (\w+Api) /gm)].map((m) => m[1]))
  .sort();

const fail = (msg) => {
  console.error(`smoke-esm: ${msg}`);
  process.exit(1);
};

// A zero here must mean "looked and found nothing missing", never "looked at
// nothing".
if (!declared.length) fail('src/api declares no API class — read nothing, proved nothing');

// A real static import, the way a Node 22 ESM consumer writes it — not
// createRequire, which proves only the "require" condition.
const hanzo = await import('hanzoai');
const missing = declared.filter((name) => typeof hanzo[name] !== 'function');
if (missing.length) {
  fail(
    `${missing.length} API class(es) the source declares are missing from ` +
      `'import ... from "hanzoai"':\n  ${missing.slice(0, 10).join('\n  ')}`,
  );
}
const ai = new hanzo.AiApi(new hanzo.Configuration({ basePath: 'https://api.hanzo.ai' }));
if (typeof ai.getModels !== 'function') fail('AiApi has no getModels via import');

// The artifact a bundler's "import" condition actually resolves to. Node
// itself never loads this file — it is real ES module syntax with no
// extensions on its relative imports, which only a bundler's resolver
// tolerates (see tsconfig.esm.json) — so this checks it by reading it, the
// same way scripts/smoke.mjs reads src/ instead of executing it.
const pkg = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const entry = pkg.exports['.'];
const importPath = entry.import.replace(/^\.\//, '');
const requirePath = entry.require.replace(/^\.\//, '');
const importFile = `${root}${importPath}`;

if (importPath === requirePath) {
  fail(`exports["."].import and .require both resolve to ${entry.import} — the dist/esm build is dead code no resolver reaches`);
}
if (!existsSync(importFile)) fail(`exports["."].import names ${entry.import}, which does not exist — run the build`);

const esmSource = readFileSync(importFile, 'utf8');
if (/^"use strict";|(?:^|\s)exports\.\w+ ?=|require\(/m.test(esmSource)) {
  fail(`${entry.import} reads like a CommonJS build, not an ES module`);
}
if (!/^export /m.test(esmSource)) {
  fail(`${entry.import} has no top-level 'export' — it is not an ES module`);
}

console.log(
  `smoke-esm: ${declared.length} API classes exported from 'hanzoai' via import; AiApi constructs; ` +
    `exports["."].import names a distinct ES module build`,
);
