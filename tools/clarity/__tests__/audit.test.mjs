import test from 'node:test';
import assert from 'node:assert/strict';
import { matchBan, needsTranslation, untranslated } from '../audit.mjs';

const rules = [
  { id: 'store', re: '\\bstores?\\b', hint: 'Shop' },
  { id: 'contract', re: '\\bcontracts?\\b', hint: 'Fixed cost' },
];
const allow = [{ re: 'contract', frames: ['plan-fixed-detail'], why: 'C1 section' }];

test('a banned word is reported with its hint', () => {
  assert.deepEqual(matchBan('Store detail', rules, allow, 'store-detail'), [{ rule: 'store', hint: 'Shop' }]);
});
test('word boundaries: "stored" is not "store"', () => {
  assert.deepEqual(matchBan('Stored on this phone', rules, allow, 'x'), []);
});
test('an allow entry works only for its frames', () => {
  assert.deepEqual(matchBan('Contract', rules, allow, 'plan-fixed-detail'), []);
  assert.equal(matchBan('Contract', rules, allow, 'plan-fixed').length, 1);
});
test('an allow match excuses only the span the ban rule matched (F22)', () => {
  assert.deepEqual(matchBan('Contract', rules, allow, 'plan-fixed-detail'), []);
  assert.equal(matchBan('Contracts', rules, allow, 'plan-fixed-detail').length, 1);
  assert.deepEqual(matchBan('Contract, store', rules, allow, 'plan-fixed-detail'), [{ rule: 'store', hint: 'Shop' }]);
});
test('frames "*" allows everywhere', () => {
  assert.deepEqual(matchBan('Subscriptions', [{ id: 'sub', re: 'subscriptions?', hint: 'x' }], [{ re: '^Subscriptions$', frames: '*', why: 'category' }], 'any'), []);
});

test('the shipped allow list lets the contract section through only in its two C1 frames', async () => {
  const fs = await import('node:fs');
  const ban = JSON.parse(fs.readFileSync(new URL('../names-ban.json', import.meta.url), 'utf8'));
  const al = JSON.parse(fs.readFileSync(new URL('../names-allow.json', import.meta.url), 'utf8'));
  for (const f of ['plan-fixed-detail-contract', 'plan-fixed-ending']) assert.deepEqual(matchBan('Contract', ban.en, al, f), [], f);
  assert.equal(matchBan('Contract', ban.en, al, 'plan-fixed').length, 1);
});

test('numbers, amounts, dates and months need no translation', () => {
  for (const t of ['€ 1.234,56', '14:02', '11th', '7 – 13 Sep', '12 Mar 2027', '−€ 80', '3 × € 12', '٣٠']) assert.equal(needsTranslation(t), false, t);
});
test('brand and proper names need no translation', () => {
  for (const t of ['Albert Heijn', 'Coffee Company', 'Kompas 0.1', 'Gym BasicFit', 'iDEAL', 'ING', 'Kompas', 'https://']) assert.equal(needsTranslation(t), false, t);
});
test('plain English words and sentences need translation', () => {
  for (const t of ['Receipt', 'Fixed cost', 'Left to spend', 'Nothing here yet.', 'Albert Heijn receipt']) assert.equal(needsTranslation(t), true, t);
});
test('untranslated lists the texts a language shares with English, and only those that need translating', () => {
  const en = ['Receipt', 'Fixed cost', 'Albert Heijn', '€ 12,00', 'Close'];
  const nl = ['Bon', 'Fixed cost', 'Albert Heijn', '€ 12,00', 'Close'];
  assert.deepEqual(untranslated(en, nl), ['Fixed cost', 'Close']);
});

test('the shipped ban list covers every implementation word of the spec', async () => {
  const fs = await import('node:fs');
  const ban = JSON.parse(fs.readFileSync(new URL('../names-ban.json', import.meta.url), 'utf8'));
  for (const w of ['cycle', 'commitment', 'candidate', 'provision', 'liability', 'alias', 'coverage', 'carrier', 'CAMT', 'PSD2', 'PEM']) {
    assert.equal(matchBan(`the ${w} 83 %`, ban.en, [], 'x').length > 0, true, w);
  }
});
