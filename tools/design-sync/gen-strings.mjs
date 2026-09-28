#!/usr/bin/env node
// Generates the app's string tables from design/strings.json (English is the source: records are { en, nl, ar }).
//   node tools/design-sync/gen-strings.mjs           → writes i18n/en.json, i18n/nl.json, i18n/ar.json, i18n/patterns.json, i18n/months.json, i18n/numbers.json
//   node tools/design-sync/gen-strings.mjs --check   → exits 1 when the generated files are stale or a Dutch or Arabic entry is missing
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { missingTranslations } from './missing.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = JSON.parse(fs.readFileSync(path.join(root, 'design/strings.json'), 'utf8'));
const outDir = path.join(root, 'i18n');
const check = process.argv.includes('--check');

const tables = { en: {}, nl: {}, ar: {} };
for (const [id, v] of Object.entries(src.strings)) {
  tables.en[id] = v.en; tables.nl[id] = v.nl ?? v.en; tables.ar[id] = v.ar ?? v.en; // English is the fallback
}
// A string with no Dutch or no Arabic entry fails the check, unless it is on the prototype's BRANDS list (a name that reads
// the same in every language, e.g. "Bakkerij Van Dijk") and every entry it has reads as the English (missing.mjs).
const missing = missingTranslations(src.strings, src.brands ?? []);
const files = { 'en.json': tables.en, 'nl.json': tables.nl, 'ar.json': tables.ar, 'patterns.json': src.patterns, 'months.json': src.months, 'numbers.json': src.numbers }; // months: full names for the date rules, which are JS functions in the prototype; numbers: each language's number notation (9-i18n.html NUMBER_FORMATS)

let stale = false;
for (const [name, obj] of Object.entries(files)) {
  // Invisible marks are written as \u escapes, so a reader sees them: numbers.json's (Arabic's no-break space and letter mark)
  // and, in every file, the bidi isolates (LRI U+2066 and PDI U+2069 around a time or an amount; FSI U+2068 … PDI around a run a
  // translation keeps as written, the dictionary's translate="no").
  const json = JSON.stringify(obj, null, 2) + '\n';
  const esc = (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0');
  const content = (name === 'numbers.json' ? json.replace(/[\u00a0\u061c]/g, esc) : json).replace(/[\u2066\u2068\u2069]/g, esc);
  const file = path.join(outDir, name);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null; // CRLF checkouts compare equal
  if (check) { if (current !== content) { console.error(`stale: i18n/${name}`); stale = true; } }
  else { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(file, content); console.log(`wrote i18n/${name} (${Object.keys(obj).length} entries)`); }
}
if (missing.length) console.warn(`${missing.length} strings have no Dutch or no Arabic entry yet (English used): ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '…' : ''}`);
if (check) { console.log(stale ? 'strings are stale' : 'strings are in sync'); process.exit(stale || missing.length ? 1 : 0); }
