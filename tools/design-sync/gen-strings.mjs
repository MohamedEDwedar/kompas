#!/usr/bin/env node
// Generates the app's string tables from design/strings.json.
//   node tools/design-sync/gen-strings.mjs           → writes i18n/en.json, i18n/nl.json, i18n/ar.json, i18n/patterns.json, i18n/months.json
//   node tools/design-sync/gen-strings.mjs --check   → exits 1 when the generated files are stale or Arabic entries are missing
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
  tables.nl[id] = v.nl; if (v.en != null) tables.en[id] = v.en; tables.ar[id] = v.ar ?? v.en ?? v.nl; // en null = untranslated in the prototype: t() falls back to nl
  if (v.ar == null && v.en != null && v.nl !== v.en) missing.push(id); // identical NL/EN = brand name, no Arabic needed
}
const files = { 'en.json': tables.en, 'nl.json': tables.nl, 'ar.json': tables.ar, 'patterns.json': src.patterns, 'months.json': src.months }; // months: full names for the date rules, which are JS functions in the prototype
let stale = false;
for (const [name, obj] of Object.entries(files)) {
  const content = JSON.stringify(obj, null, 2) + '\n';
  const file = path.join(outDir, name);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null; // CRLF checkouts compare equal
  if (check) { if (current !== content) { console.error(`stale: i18n/${name}`); stale = true; } }
  else { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(file, content); console.log(`wrote i18n/${name} (${Object.keys(obj).length} entries)`); }
}
if (missing.length) console.warn(`${missing.length} strings have no Arabic entry yet (English used): ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '…' : ''}`);
if (check) { console.log(stale ? 'strings are stale' : 'strings are in sync'); process.exit(stale || missing.length ? 1 : 0); }
