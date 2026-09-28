// node --test tools/design-sync/english-first/__tests__/convert.test.mjs
// (jest runs it through convert.jest.test.ts next to this file)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convert } from '../convert.mjs';

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixture/parts');
const run = (opts = {}) => convert({ partsDir: fixture, dryRun: true, ...opts });

test('a text node, the aria-label / placeholder / title attributes and JS strings become English', () => {
  const { rewrittenFiles: f } = run();
  const screen = f['3-scan-plan.html'];
  assert.match(screen, /<h1>Today<\/h1>/);
  assert.match(screen, /aria-label="Close"/);
  assert.match(screen, /title="Save"/);
  assert.match(screen, /placeholder="Search transactions"/);
  assert.match(screen, /onclick="toast\('Plan saved'\)"/);
  assert.match(screen, /<span>Coffee &amp; snacks<\/span>/, 'entities are decoded for the lookup and encoded again');
  assert.match(screen, /<p> 3 to confirm <\/p>/, 'a composed sentence takes the English the rules show today; whitespace is kept');
  const js = f['7-js.html'];
  assert.match(js, /const DAYS = \['Today', 'Albert Heijn'\];/);
  assert.match(js, /toast\(`\$\{n\} to confirm`\)/, 'a template literal is converted through the rules');
  assert.match(js, /'<b>Save<\/b>'/, 'text inside an HTML string is converted');
  assert.match(js, /const ids = \['vandaag-knop'\];/, 'a string with no translation is left alone');
});

test('text outside the stage and translate="no" text are left alone', () => {
  const { rewrittenFiles: f } = run();
  assert.match(f['2-shell.html'], /<span>Vandaag<\/span>/);
  assert.match(f['2-shell.html'], /aria-label="Opslaan"/);
  assert.match(f['3-scan-plan.html'], /<p translate="no">Vandaag<\/p>/);
});

test('the dictionaries are inverted: NL keyed by English, AR re-keyed by English', () => {
  const { rewrittenFiles: f } = run();
  const i18n = f['9-i18n.html'];
  assert.doesNotMatch(i18n, /const EN = \{/);
  assert.match(i18n, /const NL = \{/);
  assert.match(i18n, /'Today':'Vandaag'/);
  assert.match(i18n, /'Search transactions':'Zoek transacties'/);
  assert.match(i18n, /const NL_CATS = \{ 'Groceries':'Boodschappen' \}/);
  assert.match(i18n, /const NL_MONTHS = \{ Sep:'sep' \}/);
  const ar = f['8-ar.html'];
  assert.match(ar, /'Today':'اليوم'/);
  assert.match(ar, /'Close':'إغلاق'/);
  assert.match(ar, /const AR_CATS = \{ 'Groceries':'البقالة' \}/);
  assert.match(ar, /const AR_MONTHS = \{ Sep:'سبتمبر' \}/);
  assert.doesNotMatch(ar, /'Vandaag':/);
});

test('Review Focus 1: an untranslated string is listed and left as it is', () => {
  const r = run();
  const hit = r.untranslated.find(u => u.text === 'Albert Heijn' && u.file === '3-scan-plan.html');
  assert.ok(hit, 'Albert Heijn is listed');
  assert.equal(hit.line, 6);
  assert.match(r.rewrittenFiles['3-scan-plan.html'], /<p>Albert Heijn<\/p>/);
  assert.match(r.report, /Albert Heijn/);
  // a resolution records the human decision; the string is still left as it is
  const kept = run({ resolutions: { keep: { 'Albert Heijn': 'brand' } } });
  assert.equal(kept.untranslated.find(u => u.text === 'Albert Heijn').resolution, 'keep: brand');
});

test('Review Focus 2: two Dutch strings with one English translation keep two keys, two ids and both Dutch texts', () => {
  const r = run();
  const save = r.collisions.find(c => c.english === 'Save');
  assert.deepEqual(save.dutch, ['Opslaan', 'Bewaren']);
  assert.deepEqual(save.keys, ['Save', 'Save@2']);
  const i18n = r.rewrittenFiles['9-i18n.html'];
  assert.match(i18n, /'Save':'Opslaan'/);
  assert.match(i18n, /'Save@2':'Bewaren'/);
  assert.match(r.rewrittenFiles['8-ar.html'], /'Save@2':'احفظ'/);
  assert.match(r.rewrittenFiles['3-scan-plan.html'], />Save@2<\/button>/, 'the second variant carries its marker in the source');
  assert.equal(r.idMap.opslaan, 'save');
  assert.equal(r.idMap.bewaren, 'save-2');
  assert.equal(r.idMap.bekijk, 'view');
  assert.equal(r.idMap.bekijken, 'view-2');
  assert.equal(r.idMap.vandaag, 'today');
});

test('a rule is inverted: English-anchored, producing Dutch (RULES) and Arabic (AR_RULES)', () => {
  const r = run();
  const i18n = r.rewrittenFiles['9-i18n.html'];
  assert.match(i18n, /\[\/\^\(\\d\+\) to confirm\$\/, '\$1 te bevestigen'\]/);
  assert.match(i18n, /\[\/\^Set aside \(€ \[\\d\.,\]\+\) for \(\.\+\)\\\.\$\/, 'Zet \$1 apart voor \$2\.'\]/);
  assert.match(i18n, /\[\/\\btoday\\b\/g, 'vandaag'\]/);
  const ar = r.rewrittenFiles['8-ar.html'];
  assert.match(ar, /\[\/\^\(\\d\+\) to confirm\$\/, '\$1 للتأكيد'\]/);
  assert.match(ar, /\[\/\^Set aside \(€ \[\\d\.,\]\+\) for \(\.\+\)\\\.\$\/, 'ضع \$1 جانبًا لـ \$2\.'\]/);
});

test('an ambiguous rule (a function replacement) is reported and replaced only by a hand-written rule', () => {
  const r = run();
  const amb = r.ambiguousRules.find(a => a.rule.includes('van (\\d+) euro'));
  assert.ok(amb, 'the function rule is reported');
  assert.match(amb.reason, /function/);
  assert.match(r.report, /van \(\\d\+\) euro/);
  const nl = "[/^(.+), (\\d+) of (\\d+) euro$/, (m,a,b,c)=>`${NL_CATS[a]||a}, ${b} van ${c} euro`]";
  const resolved = run({ resolutions: { rules: { [String(/^(.+), (\d+) van (\d+) euro$/)]: { nl, ar: "[/^(.+), (\\d+) of (\\d+) euro$/, (m,a,b,c)=>`${AR_CATS[a]||a}، ${b} من ${c} يورو`]" } } } });
  assert.ok(resolved.rewrittenFiles['9-i18n.html'].includes(nl));
  assert.equal(resolved.ambiguousRules.find(a => a.rule.includes('van (\\d+) euro')).resolution, 'hand-written');
});

test('dryRun writes nothing; a real run writes the rewritten parts', () => {
  const before = fs.readFileSync(path.join(fixture, '9-i18n.html'), 'utf8');
  run();
  assert.equal(fs.readFileSync(path.join(fixture, '9-i18n.html'), 'utf8'), before);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ef-'));
  for (const f of fs.readdirSync(fixture)) fs.copyFileSync(path.join(fixture, f), path.join(tmp, f));
  const r = convert({ partsDir: tmp, dryRun: false });
  assert.equal(fs.readFileSync(path.join(tmp, '9-i18n.html'), 'utf8'), r.rewrittenFiles['9-i18n.html']);
  fs.rmSync(tmp, { recursive: true });
});
