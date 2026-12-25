import { arText } from '@/test-utils/arabic';
import { owesYou, owesYouAmount, youOweAmount, sharedWithShare } from '../compose';
import { t } from '../index';
import ar from '@i18n/ar.json';
import patterns from '@i18n/patterns.json';
import { sourceCents } from '@/lib/money';

const amt = sourceCents(8640); // "€ 86,40" in the source notation, as the prototype writes it

test('owes you: one sentence per language, the name where the language puts it', () => {
  expect(owesYou('Sara', 'en')).toBe('⁨Sara⁩ owes you');
  expect(owesYou('Sara', 'nl')).toBe('⁨Sara⁩ is je schuldig');
  expect(owesYou('Sara', 'ar')).toBe('لك عند ⁨Sara⁩');
});

test('owes you with the amount: the amount sits inside the sentence in the language\'s own notation', () => {
  expect(owesYouAmount('Sara', amt, 'en')).toBe('⁨Sara⁩ owes you €86.40');
  expect(owesYouAmount('Sara', amt, 'nl')).toBe('⁨Sara⁩ is je € 86,40 schuldig');
  expect(owesYouAmount('Sara', amt, 'ar')).toContain(arText('٨٦٫٤٠ يورو'));
  expect(owesYouAmount('Sara', amt, 'ar')).toMatch(/^لك عند ⁨Sara⁩ مبلغ ⁦/);
  expect(youOweAmount('Sara', amt, 'nl')).toBe('Je bent ⁨Sara⁩ € 86,40 schuldig');
  expect(youOweAmount('Sara', amt, 'en')).toBe('You owe ⁨Sara⁩ €86.40');
  expect(youOweAmount('Sara', amt, 'ar')).toMatch(/^عليك لـ ⁨Sara⁩ مبلغ ⁦/);
});

test('a name that is itself "owes you" text cannot turn the longer rules into the shorter one', () => {
  expect(owesYou('Mo owes you', 'nl')).toBe('⁨Mo owes you⁩ is je schuldig');
});

test('shared-with label: one named member, or a count for three or more', () => {
  expect(sharedWithShare('Sara', 1, amt, 'en')).toBe('shared with ⁨Sara⁩, your share €86.40');
  expect(sharedWithShare('Sara', 1, amt, 'nl')).toBe('gedeeld met ⁨Sara⁩, jouw deel € 86,40');
  expect(sharedWithShare('', 3, amt, 'en')).toBe('shared with 3 members, your share €86.40');
  expect(sharedWithShare('', 3, amt, 'nl')).toBe('gedeeld met 3 leden, jouw deel € 86,40');
});

test('a household of one has its own line', () => {
  expect(t('no-one-else-is-in-the-household', 'nl')).toBe('Er is niemand anders in het huishouden');
  expect(t('no-one-else-is-in-the-household', 'en')).toBe('No one else is in the household');
});

test('Arabic says nothing about the gender of the other member: no verb, adjective or pronoun of theirs in any sentence about them (H-1)', () => {
  const gendered = /مدينة لك|يدين|هاتفها|لديها|أضافه|حدّده|دفعتها|دفعها|انضمت|ليست على|(?:ترى|تمسح) (?:Sara|\$1)|يمسحه|على هاتفهم/;
  const all = [...Object.values(ar as Record<string, string>), ...patterns.flatMap((p) => p.ar ?? [])];
  expect(all.filter((s) => gendered.test(s))).toEqual([]);
  expect(patterns.filter((p) => p.source.startsWith('/^last seen')).map((p) => p.ar)).toEqual([expect.stringMatching(/^آخر ظهور/), expect.stringMatching(/^آخر ظهور/), expect.stringMatching(/^آخر ظهور/)]);
});
