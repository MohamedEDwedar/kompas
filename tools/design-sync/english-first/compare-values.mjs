#!/usr/bin/env node
// English first, Task 2: proves the switch changed ids, not words.
//   node tools/design-sync/english-first/compare-values.mjs [--base e763e82]
// Compares the i18n/{en,nl,ar}.json of the base revision (Dutch-source ids) with the working tree's (English-source
// ids), per language:
//   1. by id: every old id, through id-map.json, must give the same value in its new id;
//   2. as value multisets: the old and new values, ignoring ids, must be the same multiset.
// English before the switch had no entry for a string the prototype left untranslated in English; the app showed
// its Dutch value (t() fell back to nl). That effective value is what "English showed" and is what is compared.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const base = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'e763e82';
const old = l => JSON.parse(execFileSync('git', ['show', `${base}:i18n/${l}.json`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }));
const cur = l => JSON.parse(fs.readFileSync(path.join(root, 'i18n', l + '.json'), 'utf8'));
const idMap = JSON.parse(fs.readFileSync(path.join(here, 'id-map.json'), 'utf8'));

// Differences that are expected, each with its reason (old id → why).
const EXPECTED = {
  'betaald-1-sep': 'English: i18n/en.json had no entry, so t() fell back to the Dutch "betaald 1 sep"; the prototype showed "paid 1 Sep" (its rules), which is now the English source. No app code reads this id, and tr("betaald 1 sep", "en") gave "paid 1 Sep" before and after.',
};
const O = { en: old('en'), nl: old('nl'), ar: old('ar') };
const N = { en: cur('en'), nl: cur('nl'), ar: cur('ar') };
const oldIds = Object.keys(O.nl);
const eff = (T, lang, id) => lang === 'en' ? (T.en[id] ?? T.nl[id]) : T[lang][id]; // the app's t(): en → nl fallback

let problems = 0, expected = 0;
const out = [];
out.push(`base ${base}: ${oldIds.length} ids; working tree: ${Object.keys(N.nl).length} ids; id-map: ${Object.keys(idMap).length} entries, ${Object.entries(idMap).filter(([a, b]) => a !== b).length} changed`);
const unmapped = oldIds.filter(id => !(id in idMap)); const notNew = Object.values(idMap).filter(id => !(id in N.nl));
const newOnly = Object.keys(N.nl).filter(id => !Object.values(idMap).includes(id));
out.push(`old ids without a mapping: ${unmapped.length}; mapped ids missing from the new tables: ${notNew.length}; new ids no old id maps to: ${newOnly.length}`);
problems += unmapped.length + notNew.length + newOnly.length;
for (const lang of ['en', 'nl', 'ar']) {
  const diffs = [];
  for (const id of oldIds) { const a = eff(O, lang, id), b = N[lang][idMap[id]]; if (a !== b) diffs.push({ id, to: idMap[id], a, b }); }
  const ms = vals => { const m = new Map(); for (const v of vals) m.set(v, (m.get(v) || 0) + 1); return m; };
  const mo = ms(oldIds.map(id => eff(O, lang, id))), mn = ms(Object.keys(N[lang]).map(id => N[lang][id]));
  const onlyOld = [], onlyNew = [];
  for (const [v, n] of mo) for (let k = (mn.get(v) || 0); k < n; k++) onlyOld.push(v);
  for (const [v, n] of mn) for (let k = (mo.get(v) || 0); k < n; k++) onlyNew.push(v);
  out.push('', `## ${lang}`, `by id (old id → new id): ${oldIds.length - diffs.length} identical, ${diffs.length} different`);
  for (const d of diffs) out.push(`  ${d.id} → ${d.to}: ${JSON.stringify(d.a)} → ${JSON.stringify(d.b)}${EXPECTED[d.id] ? `  (expected: ${EXPECTED[d.id]})` : '  UNEXPECTED'}`);
  out.push(`value multiset: ${onlyOld.length ? onlyOld.length + ' only before' : 'nothing only before'}, ${onlyNew.length ? onlyNew.length + ' only after' : 'nothing only after'}`);
  for (const v of onlyOld) out.push(`  only before: ${JSON.stringify(v)}`);
  for (const v of onlyNew) out.push(`  only after:  ${JSON.stringify(v)}`);
  const rawOld = Object.keys(O[lang]).length, rawNew = Object.keys(N[lang]).length;
  out.push(`entries in i18n/${lang}.json: ${rawOld} before, ${rawNew} after${lang === 'en' && rawOld !== rawNew ? ` (before, ${rawNew - rawOld} strings had no English entry and fell back to Dutch)` : ''}`);
  problems += diffs.filter(d => !EXPECTED[d.id]).length;
  expected += diffs.filter(d => EXPECTED[d.id]).length;
}
console.log(out.join('\n'));
console.log(problems ? `\n${problems} unexpected difference(s): see above` : `\nno unexpected change: every value is the same through the id map${expected ? ` (${expected} expected difference(s), each explained above)` : ''}`);
process.exit(problems ? 1 : 0);
