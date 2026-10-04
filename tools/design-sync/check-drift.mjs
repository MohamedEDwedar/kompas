#!/usr/bin/env node
// One command that proves the code did not drift from the design:
//   1. theme/ and i18n/ are in sync with design/ (generated, not hand-edited)
//   2. no colour literals outside theme/ and design/
//   3. no obviously inline user-facing strings in JSX/TSX text positions (heuristic)
//   4. every route in tests/routes.json exists in design/screens.json
// Usage: node tools/design-sync/check-drift.mjs [dir ...]   (default source dirs: mobile web src app)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const dirs = (process.argv.slice(2).length ? process.argv.slice(2) : ['mobile', 'web', 'src', 'app']).map(d => path.join(root, d)).filter(d => fs.existsSync(d));
let failures = 0;
const fail = m => { console.error('✗ ' + m); failures++; };
const ok = m => console.log('✓ ' + m);

for (const script of ['gen-theme.mjs', 'gen-strings.mjs']) {
  const r = spawnSync(process.execPath, [path.join(here, script), '--check'], { encoding: 'utf8' });
  if (r.status === 0) ok(`${script} --check`); else fail(`${script} --check\n${(r.stdout + r.stderr).trim()}`);
}

const walk = (dir, acc = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (!/node_modules|\.git|dist|build|theme|i18n|design/.test(e.name)) walk(p, acc); } else if (/\.(tsx?|jsx?|css|scss)$/.test(e.name)) acc.push(p); } return acc; };
const files = dirs.flatMap(d => walk(d));
if (!files.length) console.log('(no app source directories yet: ' + ['mobile', 'web', 'src', 'app'].join(', ') + ')');

const hexRe = /#(?:[0-9a-f]{3}){1,2}\b|\brgba?\(/gi;
const hexHits = [];
for (const f of files) { const src = fs.readFileSync(f, 'utf8'); src.split('\n').forEach((line, i) => { if (hexRe.test(line) && !/tokens|GENERATED|eslint-disable-line design/.test(line)) hexHits.push(`${path.relative(root, f)}:${i + 1}`); hexRe.lastIndex = 0; }); }
if (hexHits.length) fail(`colour literals outside theme/: ${hexHits.length}\n  ` + hexHits.slice(0, 15).join('\n  ')); else if (files.length) ok('no colour literals outside theme/');

const textRe = /(?<!=)>\s*[A-Za-zÀ-ÿ][^<>{}]{3,}\s*</g; // `=>` is an arrow, never the end of a JSX tag
const textHits = [];
for (const f of files.filter(f => /\.(tsx|jsx)$/.test(f))) { const src = fs.readFileSync(f, 'utf8'); src.split('\n').forEach((line, i) => { if (textRe.test(line) && !/t\(|i18n|aria-|data-|eslint-disable-line design/.test(line)) textHits.push(`${path.relative(root, f)}:${i + 1}`); textRe.lastIndex = 0; }); }
if (textHits.length) fail(`inline user-facing text (use i18n ids): ${textHits.length}\n  ` + textHits.slice(0, 15).join('\n  ')); else if (files.length) ok('no inline user-facing text found');

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'design/screens.json'), 'utf8'));
const routesRaw = JSON.parse(fs.readFileSync(path.join(here, 'tests/routes.json'), 'utf8'));
const routes = routesRaw.screens || {};
const known = new Set(manifest.screens.map(s => s.id));
const unknown = Object.keys(routes).filter(k => !known.has(k));
const absent = [...known].filter(k => !routes[k]);
const bad = Object.entries(routes).filter(([, v]) => !v.route || !['planned', 'done'].includes(v.status)).map(([k]) => k);
if (unknown.length) fail(`routes.json maps ids that are not prototype screens: ${unknown.join(', ')}`);
if (absent.length) fail(`routes.json is missing prototype screens: ${absent.join(', ')}`);
if (bad.length) fail(`routes.json entries without a route or a valid status: ${bad.join(', ')}`);
if (!unknown.length && !absent.length && !bad.length) { const done = Object.values(routes).filter(v => v.status === 'done').length; ok(`routes.json complete: ${done} of ${known.size} screens done, ${known.size - done} planned`); }

// Sheets (task-8-brief.md's visual gate) are a separate id space from screens — counted on their own so
// a sheet id is never mistaken for (or clashes with) a screen id.
const sheetRoutes = routesRaw.sheets || {};
const knownSheets = new Set((manifest.sheets || []).map(s => s.id));
const unknownSheets = Object.keys(sheetRoutes).filter(k => !knownSheets.has(k));
const absentSheets = [...knownSheets].filter(k => !sheetRoutes[k]);
const badSheets = Object.entries(sheetRoutes).filter(([, v]) => !v.route || !['planned', 'done'].includes(v.status)).map(([k]) => k);
if (unknownSheets.length) fail(`routes.json maps ids that are not prototype sheets: ${unknownSheets.join(', ')}`);
if (absentSheets.length) fail(`routes.json is missing prototype sheets: ${absentSheets.join(', ')}`);
if (badSheets.length) fail(`routes.json sheet entries without a route or a valid status: ${badSheets.join(', ')}`);
if (!unknownSheets.length && !absentSheets.length && !badSheets.length) { const doneSheets = Object.values(sheetRoutes).filter(v => v.status === 'done').length; ok(`routes.json sheets complete: ${doneSheets} of ${knownSheets.size} sheets done, ${knownSheets.size - doneSheets} planned`); }

console.log(failures ? `\n${failures} drift problem(s)` : '\nno drift');
process.exit(failures ? 1 : 0);
