// English first (Task 3): the pattern rules never mangle plain English copy. The prototype once had fragment rules
// (/\bpaid\b/g, /\btoday\b/g, the category names) that rewrote a word wherever it stood; every rule the app runs is
// now anchored to a whole sentence shape, so a sentence with a dictionary entry translates from its entry and any
// other sentence is left to the token pass (whole word runs only).
import { tr, t } from '../index';
import patterns from '@i18n/patterns.json';
import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import { arText } from '@/test-utils/arabic';

const EN = en as Record<string, string>, NL = nl as Record<string, string>, AR = ar as Record<string, string>;
const RULES = (patterns as { source: string; nl: unknown; ar: unknown }[]).filter((p) => p.nl !== '(function)' && p.ar !== '(function)');

test('every rule the app runs is anchored to a whole sentence', () => {
  const loose = RULES.filter((p) => !/^\/\^[\s\S]*\$\/[a-z]*$/.test(p.source)).map((p) => p.source);
  expect(loose).toEqual([]);
});

test('the only unanchored prototype rules left are the date formats, which the app does not run', () => {
  const loose = (patterns as { source: string; nl: unknown }[]).filter((p) => !/^\/\^[\s\S]*\$\/[a-z]*$/.test(p.source));
  expect(loose.map((p) => [p.source, p.nl])).toEqual([
    ["/\\b(\\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\b/g", '(function)'],
    ["/\\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) '(\\d\\d)\\b/g", '(function)'],
  ]);
});

// The first id of an English text (a collided "@2" variant is reached through t(), never through tr()).
const firstId = new Map<string, string>();
for (const [id, v] of Object.entries(EN)) if (!firstId.has(v)) firstId.set(v, id);

const WORDS = /\b(Other|Income|today|paid)\b/;
const withEntry = [...firstId].filter(([v]) => WORDS.test(v));

test('there are dictionary sentences with each word to check', () => {
  for (const w of ['Other', 'Income', 'today', 'paid']) expect(withEntry.some(([v]) => new RegExp(`\\b${w}\\b`).test(v))).toBe(true);
});

// English shows the entry as written, its numbers in English notation ("€ 23 today" reads "€23 today", Task 4).
test.each(withEntry)('"%s" stays itself in English and reads its own entry in Dutch and Arabic', (english, id) => {
  expect(tr(english, 'en')).toBe(t(id, 'en'));
  expect(tr(english, 'nl')).toBe(NL[id]);
  expect(tr(english, 'ar')).toBe(t(id, 'ar'));
  expect(AR[id]).toBeTruthy();
});

// Ordinary sentences with no entry and no rule of their own: no rule fires, the words are not swapped one by one.
test.each([
  'Other income was paid today',
  'The rent was paid',
  'Income from other sources arrives today',
  'We paid the Other costs today, not the Income',
])('"%s" is never rewritten word by word', (english) => {
  expect(tr(english, 'en')).toBe(english);
  expect(tr(english, 'nl')).toBe(english);
  expect(tr(english, 'ar')).toBe(english);
});

// The words the fragment rules used to rewrite, where they do belong: a whole dictionary value or its own rule.
// Each row: the English source, how English shows it (numbers in English notation), its Dutch and its Arabic.
test.each([
  ['Other', 'Other', 'Overig', 'أخرى'],
  ['Income', 'Income', 'Inkomen', 'الدخل'],
  ['today', 'today', 'vandaag', 'اليوم'],
  ['paid', 'paid', 'betaald', 'مدفوع'],
  ['paid 3 Sep', 'paid 3 Sep', 'betaald 3 sep', 'مدفوع ٣ سبتمبر'],
  ['€ 12 today', '€12 today', '€ 12 vandaag', arText('⁦١٢ يورو⁩ اليوم')],
  ['Albert Heijn, yesterday', 'Albert Heijn, yesterday', 'Albert Heijn, gisteren', 'Albert Heijn, أمس'],
  ['monthly · seen 3×, last 11 Sep', 'monthly · seen 3×, last 11 Sep', 'maandelijks · gezien 3×, laatste 11 sep', 'شهريًا · شوهد ٣×، آخر مرة ١١ سبتمبر'],
])('"%s" translates in its own place', (english, shown, dutch, arabic) => {
  expect(tr(english, 'en')).toBe(shown);
  expect(tr(english, 'nl')).toBe(dutch);
  expect(tr(english, 'ar')).toBe(arabic);
});
