// Numbers, amounts, dates and times per language (English first, docs/superpowers/specs/2026-09-27-english-first-design.md
// §2.3; plan Task 4). Our own tables (i18n/numbers.json, from prototype/parts/9-i18n.html NUMBER_FORMATS), never Intl.
import { formatCents, splitCents, RULES } from '../money';
import { formatDay, formatTime, monthName } from '../dates';
import { formatNumber, localizeNumbers, sourceNotation } from '../format';
import { isolateAmounts, t, tr } from '@/i18n';
import { deltaVsLastPeriod, itemSumOk, linkedTo, perDay, stepsDone, belowZero, updatedAt } from '@/i18n/compose';
import { useSession } from '@/state/session';
import { arText } from '@/test-utils/arabic';

const LRI = '\u2066';
const PDI = '\u2069';
// Arabic joins its currency word with a no-break space and marks a sign with the Arabic letter mark (U+061C, CLDR's Arabic
// minus), both invisible: A() (src/test-utils/arabic.ts) writes an expected Arabic text the way it reads and adds them.
const NB = '\u00a0';
const ALM = '\u061c';
const A = arText;
afterEach(() => useSession.setState({ lang: 'en', digits: 'auto' }));

describe('amounts', () => {
  test('English: € before the amount, no space, comma groups, point decimals', () => {
    expect(formatCents(119, { lang: 'en' })).toBe('€1.19');
    expect(formatCents(128450, { lang: 'en' })).toBe('€1,284.50');
    expect(formatCents(-1250, { lang: 'en', sign: 'auto' })).toBe('−€12.50');
    expect(formatCents(300, { lang: 'en', sign: 'plus' })).toBe('+€3.00');
  });
  test('Dutch: unchanged, byte for byte', () => {
    expect(formatCents(119, { lang: 'nl' })).toBe('€ 1,19');
    expect(formatCents(128450, { lang: 'nl' })).toBe('€ 1.284,50');
    expect(formatCents(-1250, { lang: 'nl', sign: 'auto' })).toBe('− € 12,50');
    expect(formatCents(300, { lang: 'nl', sign: 'plus' })).toBe('+ € 3,00');
  });
  test('Arabic: Arabic-Indic digits, ٫ and ٬, the amount then يورو', () => {
    expect(formatCents(119, { lang: 'ar' })).toBe(A('١٫١٩ يورو'));
    expect(formatCents(128450, { lang: 'ar' })).toBe(A('١٬٢٨٤٫٥٠ يورو'));
    expect(formatCents(-1250, { lang: 'ar', sign: 'auto' })).toBe(A('−١٢٫٥٠ يورو'));
    expect(formatCents(300, { lang: 'ar', sign: 'plus' })).toBe(A('+٣٫٠٠ يورو'));
  });
  test('Arabic with Latin digits keeps the Arabic layout', () => {
    expect(formatCents(119, { lang: 'ar', digits: 'latn' })).toBe(A('1٫19 يورو'));
    expect(formatCents(128450, { lang: 'ar', digits: 'latn' })).toBe(A('1٬284٫50 يورو'));
  });
  test('the minus is U+2212 in every language, never an ASCII hyphen', () => {
    for (const lang of ['en', 'nl'] as const) expect(formatCents(-1, { lang, sign: 'auto' })).toMatch(/^−/);
    expect(formatCents(-1, { lang: 'ar', sign: 'auto' })).toMatch(new RegExp(`^${ALM}−`));
    for (const lang of ['en', 'nl', 'ar'] as const) expect(formatCents(-1, { lang, sign: 'auto' })).not.toContain('-');
    expect(formatCents(-1250, { lang: 'en' })).toBe('€12.50'); // sign 'none' (the default) shows the size only
  });
  test('whole amounts, zero, one cent and millions', () => {
    expect([formatCents(128400, { lang: 'en', whole: true }), formatCents(128400, { lang: 'nl', whole: true }), formatCents(128400, { lang: 'ar', whole: true })])
      .toEqual(['€1,284', '€ 1.284', A('١٬٢٨٤ يورو')]);
    expect([formatCents(0, { lang: 'en' }), formatCents(0, { lang: 'nl' }), formatCents(0, { lang: 'ar' })]).toEqual(['€0.00', '€ 0,00', A('٠٫٠٠ يورو')]);
    expect(formatCents(0, { lang: 'en', sign: 'plus' })).toBe('€0.00');
    expect([formatCents(1, { lang: 'en' }), formatCents(1, { lang: 'nl' }), formatCents(1, { lang: 'ar' })]).toEqual(['€0.01', '€ 0,01', A('٠٫٠١ يورو')]);
    expect([formatCents(123456789, { lang: 'en' }), formatCents(123456789, { lang: 'nl' }), formatCents(123456789, { lang: 'ar' })])
      .toEqual(['€1,234,567.89', '€ 1.234.567,89', A('١٬٢٣٤٬٥٦٧٫٨٩ يورو')]);
    expect(formatCents(-123456789, { lang: 'en', sign: 'auto', whole: true })).toBe('−€1,234,568');
    expect(formatCents(128450, { lang: 'en', whole: true })).toBe('€1,285'); // whole rounds half up, as before
  });
  test('the currency label per language lives in the table', () => {
    expect(RULES.en.currency).toEqual({ symbol: '€', position: 'before', gap: '' });
    expect(RULES.nl.currency).toEqual({ symbol: '€', position: 'before', gap: ' ' });
    expect(RULES.ar.currency).toEqual({ symbol: 'يورو', position: 'after', gap: NB });
    expect([RULES.en.sign, RULES.nl.sign, RULES.ar.sign]).toEqual([{ gap: '' }, { gap: ' ' }, { gap: '' }]);
    expect([RULES.en.mark, RULES.nl.mark, RULES.ar.mark]).toEqual(['', '', ALM]);
    expect(RULES.ar.digits).toBe('arab');
  });
  test('the digits setting: Arabic-Indic in Arabic unless the owner chose Latin; the choice is Arabic’s own', () => {
    useSession.setState({ digits: 'latn' });
    expect(formatCents(119, { lang: 'ar' })).toBe(A('1٫19 يورو'));
    useSession.setState({ digits: 'arab' });
    expect(formatCents(119, { lang: 'ar' })).toBe(A('١٫١٩ يورو'));
    expect(formatCents(119, { lang: 'en' })).toBe('€1.19');
  });
  test('the hero splits the cents off, the currency word after them in Arabic', () => {
    expect(splitCents(41230, { lang: 'nl' })).toEqual({ euros: '€ 412,', cents: '30' });
    expect(splitCents(41230, { lang: 'en' })).toEqual({ euros: '€412.', cents: '30' });
    expect(splitCents(41230, { lang: 'ar' })).toEqual({ euros: `${ALM}٤١٢٫`, cents: `٣٠${NB}يورو` });
    expect(splitCents(-8410, { lang: 'nl', sign: 'auto' })).toEqual({ euros: '− € 84,', cents: '10' });
    expect(splitCents(-8410, { lang: 'en', sign: 'auto' })).toEqual({ euros: '−€84.', cents: '10' });
    expect(splitCents(-8410, { lang: 'ar', sign: 'auto' })).toEqual({ euros: `${ALM}−٨٤٫`, cents: `١٠${NB}يورو` });
    // euros + cents is the one-piece amount (the hero shows them in one paragraph, review C1)
    for (const lang of ['en', 'nl', 'ar'] as const) for (const c of [41230, -8410]) {
      const p = splitCents(c, { lang, sign: 'auto' });
      expect(p.euros + p.cents).toBe(formatCents(c, { lang, sign: 'auto' }));
    }
  });
});

// Review I1: with Latin digits, an Arabic amount without a sign drew يورو on the far side from a signed one (the letter mark
// went before a sign only). Every Arabic amount now starts with the mark, so the bidi algorithm sees one right-to-left run
// either way: the number, then يورو to its left.
describe('review I1: every Arabic amount starts with the Arabic letter mark', () => {
  test.each(['arab', 'latn'] as const)('signed or not, the mark comes first (%s digits)', (digits) => {
    const d = (s: string) => (digits === 'arab' ? s.replace(/[0-9]/g, (x) => '٠١٢٣٤٥٦٧٨٩'[Number(x)]) : s);
    expect(formatCents(1250, { lang: 'ar', digits })).toBe(`${ALM}${d('12')}٫${d('50')}${NB}يورو`);
    expect(formatCents(-1250, { lang: 'ar', digits, sign: 'auto' })).toBe(`${ALM}−${d('12')}٫${d('50')}${NB}يورو`);
    expect(formatCents(1250, { lang: 'ar', digits, sign: 'plus' })).toBe(`${ALM}+${d('12')}٫${d('50')}${NB}يورو`);
    expect(splitCents(41230, { lang: 'ar', digits }).euros.startsWith(ALM)).toBe(true);
    expect(localizeNumbers('x € 12,50 y', 'ar', digits)).toBe(`x ${LRI}${ALM}${d('12')}٫${d('50')}${NB}يورو${PDI} y`);
    expect(localizeNumbers('x − € 12,50 y', 'ar', digits)).toBe(`x ${LRI}${ALM}−${d('12')}٫${d('50')}${NB}يورو${PDI} y`);
  });
  test('isolateAmounts and sourceNotation take the leading mark', () => {
    expect(isolateAmounts(`x ${ALM}12٫50${NB}يورو y`, 'ar')).toBe(`x ${LRI}${ALM}12٫50${NB}يورو${PDI} y`);
    expect(sourceNotation(`Item sum ${ALM}12٫50${NB}يورو ✓`)).toBe('Item sum € 12,50 ✓');
  });
  test('English and Dutch carry no mark', () => {
    expect(formatCents(1250, { lang: 'en' })).toBe('€12.50');
    expect(formatCents(1250, { lang: 'nl' })).toBe('€ 12,50');
  });
});

// Review M1: the sign pattern took a brand's "+" for a sign ("Disney+ € 9" became "Disney+€9"). A sign right after a letter or
// a digit belongs to the word before it.
describe('review M1: a "+" after a letter or digit is not a sign', () => {
  test('the number pass', () => {
    expect(localizeNumbers('Disney+ € 9,99 per month', 'en')).toBe('Disney+ €9.99 per month');
    expect(localizeNumbers('Disney+ € 9,99', 'ar', 'arab')).toBe(`Disney+ ${LRI}${ALM}٩٫٩٩${NB}يورو${PDI}`);
    expect(localizeNumbers('C+ € 9 · 3+ € 2', 'en')).toBe('C+ €9 · 3+ €2');
    // a sign after a space, a bracket or at the start still is one
    expect(localizeNumbers('Netflix + € 6 (− € 2)', 'en')).toBe('Netflix +€6 (−€2)');
    expect(localizeNumbers('+ € 6', 'en')).toBe('+€6');
  });
  test('isolation', () => {
    expect(isolateAmounts(`Disney+ ${ALM}٩٫٩٩${NB}يورو`, 'ar')).toBe(`Disney+ ${LRI}${ALM}٩٫٩٩${NB}يورو${PDI}`);
    expect(isolateAmounts('Disney+ € 9,99', 'ar')).toBe(`Disney+ ${LRI}€ 9,99${PDI}`);
    expect(isolateAmounts('x + € 9,99', 'ar')).toBe(`x ${LRI}+ € 9,99${PDI}`);
  });
});

describe('numbers', () => {
  test('plain numbers per language', () => {
    expect([formatNumber(2.13, { lang: 'en', decimals: 2 }), formatNumber(2.13, { lang: 'nl', decimals: 2 }), formatNumber(2.13, { lang: 'ar', decimals: 2 })]).toEqual(['2.13', '2,13', '٢٫١٣']);
    expect([formatNumber(1842, { lang: 'en' }), formatNumber(1842, { lang: 'nl' }), formatNumber(1842, { lang: 'ar' })]).toEqual(['1,842', '1.842', '١٬٨٤٢']);
  });
  test('text in the source notation takes each language’s own; Dutch is the source notation and never changes', () => {
    const src = '12 months · € 1.100 → € 1.150 since July (+ 4,5 %), − € 84,10, 1.842 new, € 2.000–2.750';
    expect(localizeNumbers(src, 'nl', 'latn')).toBe(src);
    expect(localizeNumbers(src, 'en', 'latn')).toBe('12 months · €1,100 → €1,150 since July (+ 4.5 %), −€84.10, 1,842 new, €2,000–2,750');
    expect(localizeNumbers('من € 480 · 3 من 4', 'ar', 'arab')).toBe(A(`من ${LRI}٤٨٠ يورو${PDI} · ٣ من ٤`));
  });
  test('a number already in its language’s notation is left as it is (the pass runs twice safely)', () => {
    for (const lang of ['en', 'ar'] as const) {
      const once = localizeNumbers('Item sum € 1.284,50 ✓ · 2,8 s · 14:02', lang, lang === 'ar' ? 'arab' : 'latn');
      expect(localizeNumbers(once, lang, lang === 'ar' ? 'arab' : 'latn')).toBe(once);
    }
  });
  test('sourceNotation reads every language’s amounts and digits back', () => {
    expect(sourceNotation('Item sum €1,284.50 ✓')).toBe('Item sum € 1.284,50 ✓');
    expect(sourceNotation(`Item sum ${LRI}${A('−١٬٢٨٤٫٥٠ يورو')}${PDI} ✓`)).toBe('Item sum − € 1.284,50 ✓');
    expect(sourceNotation('Item sum −12٫50 يورو ✓')).toBe('Item sum − € 12,50 ✓');
    expect(sourceNotation('last sync ١٤:٠٢ · 1٫5 s')).toBe('last sync 14:02 · 1,5 s');
  });
});

describe('dates and times', () => {
  test('days per language', () => {
    expect([formatDay('2026-09-24', 'en', { year: true }), formatDay('2026-09-24', 'nl', { year: true }), formatDay('2026-09-24', 'ar', { year: true })])
      .toEqual(['24 Sep 2026', '24 sep 2026', '٢٤ سبتمبر ٢٠٢٦']);
    expect([formatDay('2026-09-24', 'en'), formatDay('2026-09-24', 'nl'), formatDay('2026-09-24', 'ar')]).toEqual(['24 Sep', '24 sep', '٢٤ سبتمبر']);
    expect(formatDay('2026-09-24', 'ar', { year: true, digits: 'latn' })).toBe('24 سبتمبر 2026');
  });
  test('times per language (Europe/Amsterdam)', () => {
    const iso = '2026-09-24T12:02:00Z';
    expect([formatTime(iso, 'en'), formatTime(iso, 'nl'), formatTime(iso, 'ar'), formatTime(iso, 'ar', 'latn')]).toEqual(['14:02', '14:02', '١٤:٠٢', '14:02']);
  });
  test('month names follow the language (GoalEdit’s deadline field)', () => {
    expect([monthName(6, 'en'), monthName(6, 'nl'), monthName(6, 'ar')]).toEqual(['June', 'juni', 'يونيو']);
  });
});

describe('composed sentences and dictionary strings', () => {
  test('dictionary strings show their numbers in the language’s notation', () => {
    expect(t('eur-1-120-per-period', 'en')).toBe('€1,120 per period');
    expect(t('eur-1-120-per-period', 'nl')).toBe('€ 1.120 per periode');
    expect(t('eur-1-120-per-period', 'ar')).toContain(A(`${LRI}١٬١٢٠ يورو${PDI}`));
    expect(stepsDone(3, 4, 'ar')).toBe('٣ من ٤');
    expect(stepsDone(3, 4, 'en')).toBe('3 of 4');
  });
  test('Review Focus 3: an amount in an Arabic composed sentence gets Arabic-Indic digits and يورو in one isolate', () => {
    const out = itemSumOk(1234, 'ar');
    expect(out).toContain(A(`${LRI}١٢٫٣٤ يورو${PDI}`));
    expect(out).not.toMatch(/[0-9€]/);
    // a demo sentence that is a dictionary entry keeps its dictionary wording
    const linked = linkedTo('Lidl', 3418, 'yesterday', 'ar');
    expect(linked).toContain(A(`${LRI}٣٤٫١٨ يورو${PDI}`));
    expect(linked).toBe(t('linked-to-lidl-eur-34-18-yesterday', 'ar'));
    expect(linkedTo('Lidl', 3418, 'yesterday', 'en')).toBe('Linked to: Lidl €34.18 yesterday');
    expect(linkedTo('Lidl', 3418, 'yesterday', 'nl')).toBe(t('linked-to-lidl-eur-34-18-yesterday', 'nl'));
    expect(perDay(formatCents(3700, { lang: 'ar', whole: true }), 'ar')).toContain(A(`${LRI}٣٧ يورو${PDI}`));
    expect(belowZero(8400, 'ar')).toContain(A(`${LRI}٨٤ يورو${PDI}`));
    expect(updatedAt(formatTime('2026-09-24T12:02:00Z', 'ar'), 'ar')).toContain('١٤:٠٢');
  });
  test('Review Focus 4: a negative amount keeps its sign with the number', () => {
    expect(deltaVsLastPeriod(formatCents(-1250, { lang: 'en', sign: 'auto' }), 'en')).toBe('−€12.50 compared with last period');
    const ar = deltaVsLastPeriod(formatCents(-1250, { lang: 'ar', sign: 'auto' }), 'ar');
    expect(ar).toContain(A(`${LRI}−١٢٫٥٠ يورو${PDI}`));
    expect(isolateAmounts('بقي −١٢٫٥٠ يورو اليوم', 'ar')).toBe(`بقي ${LRI}−١٢٫٥٠ يورو${PDI} اليوم`);
    expect(isolateAmounts('بقي −12٫50 يورو اليوم', 'ar')).toBe(`بقي ${LRI}−12٫50 يورو${PDI} اليوم`);
  });
  test('isolateAmounts matches each language’s amount shape and never nests', () => {
    for (const a of ['€1.19', '€ 1,19', '١٫١٩ يورو', A('1٫19 يورو'), '+ € 6', '−€12.50', A('−١٢٫٥٠ يورو')])
      expect(isolateAmounts(`x ${a} y`, 'ar')).toBe(`x ${LRI}${a}${PDI} y`);
    const once = isolateAmounts('x ١٫١٩ يورو y', 'ar');
    expect(isolateAmounts(once, 'ar')).toBe(once);
    expect(isolateAmounts('x €1.19 y', 'en')).toBe('x €1.19 y');
  });
  test('with Latin digits chosen, Arabic text keeps Latin digits in the Arabic layout', () => {
    useSession.setState({ digits: 'latn' });
    expect(itemSumOk(1234, 'ar')).toContain(A(`${LRI}12٫34 يورو${PDI}`));
    expect(stepsDone(3, 4, 'ar')).toBe('3 من 4');
  });
  test('tr() reads an amount in any language’s notation', () => {
    expect(tr(`Item sum ${formatCents(1234, { lang: 'nl' })} ✓`, 'nl')).toBe(tr('Item sum € 12,34 ✓', 'nl'));
    expect(tr(`Item sum ${formatCents(1234, { lang: 'ar' })} ✓`, 'ar')).toBe(tr('Item sum € 12,34 ✓', 'ar'));
  });
});
