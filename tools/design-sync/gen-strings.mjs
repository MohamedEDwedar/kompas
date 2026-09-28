#!/usr/bin/env node
// Generates the app's string tables from design/strings.json (English is the source: records are { en, nl, ar }).
//   node tools/design-sync/gen-strings.mjs           → writes i18n/en.json, i18n/nl.json, i18n/ar.json, i18n/patterns.json, i18n/months.json
//                                                      (+ the English-first bridge files i18n/legacy-*.json, see below)
//   node tools/design-sync/gen-strings.mjs --check   → exits 1 when the generated files are stale or a Dutch or Arabic entry is missing
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = JSON.parse(fs.readFileSync(path.join(root, 'design/strings.json'), 'utf8'));
const outDir = path.join(root, 'i18n');
const check = process.argv.includes('--check');

const tables = { en: {}, nl: {}, ar: {} };
const missing = [];
for (const [id, v] of Object.entries(src.strings)) {
  tables.en[id] = v.en; tables.nl[id] = v.nl ?? v.en; tables.ar[id] = v.ar ?? v.en; // English is the fallback
  // A string with no Dutch or no Arabic entry fails the check, unless it reads the same in every language it has
  // (a brand or name, e.g. "Bakkerij Van Dijk"): English stands in for the missing one.
  if ((v.nl == null || v.ar == null) && ![v.nl, v.ar].every(x => x == null || x === v.en)) missing.push(id);
}
const files = { 'en.json': tables.en, 'nl.json': tables.nl, 'ar.json': tables.ar, 'patterns.json': src.patterns, 'months.json': src.months }; // months: full names for the date rules, which are JS functions in the prototype

// English first, bridge until Task 3 of docs/superpowers/plans/2026-09-27-english-first.md (the codemod) lands: the
// app still calls t() with the old Dutch ids and tr() with Dutch text. legacy-ids.json maps an old id to its new one
// (english-first/id-map.json); legacy-patterns.json and legacy-months.json are the Dutch-source rules and month
// names the app's tr() used before the switch (a frozen copy, english-first/legacy/). Task 3 removes all three.
const ef = path.join(root, 'tools/design-sync/english-first');
if (fs.existsSync(path.join(ef, 'id-map.json'))) {
  files['legacy-ids.json'] = JSON.parse(fs.readFileSync(path.join(ef, 'id-map.json'), 'utf8'));
  files['legacy-patterns.json'] = JSON.parse(fs.readFileSync(path.join(ef, 'legacy/patterns.json'), 'utf8'));
  files['legacy-months.json'] = JSON.parse(fs.readFileSync(path.join(ef, 'legacy/months.json'), 'utf8'));
}

let stale = false;
for (const [name, obj] of Object.entries(files)) {
  const content = JSON.stringify(obj, null, 2) + '\n';
  const file = path.join(outDir, name);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null; // CRLF checkouts compare equal
  if (check) { if (current !== content) { console.error(`stale: i18n/${name}`); stale = true; } }
  else { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(file, content); console.log(`wrote i18n/${name} (${Object.keys(obj).length} entries)`); }
}
if (missing.length) console.warn(`${missing.length} strings have no Dutch or no Arabic entry yet (English used): ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '…' : ''}`);
if (check) { console.log(stale ? 'strings are stale' : 'strings are in sync'); process.exit(stale || missing.length ? 1 : 0); }
