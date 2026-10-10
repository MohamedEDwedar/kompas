// Review I2 (ruling T4: identifiers keep Latin digits). The number pass read identifiers and owner data as numbers:
// "PSD٢", "in٣", "CAMT.٠٥٣", "MT٩٤٠", "Kompas.Api ٠.٨", "NL•• •••• ١٢٣٤", "#٨٨٢١٣" in Arabic, a bank line's IBAN through
// trName ("NL٩١ABNA٠٤١٧…"), and a goal the owner called "Trip 1,500" became "Trip 1.500" in English and "Trip ١٫٥٠٠" in
// Arabic — a different number. Now:
//   - data (trStored, trName, verbatim values) is never reinterpreted: no separator swap, no digit swap, isolation only;
//   - in dictionary and composed text a digit run that belongs to an identifier keeps its notation and Latin digits:
//     digits after Latin letters (PSD2, in3, MT940, an IBAN), after "#" or "•" (an order number, a masked account), in a
//     dotted Latin token (CAMT.053) and in a dotted run that is not a source-notation number (a version, 0.8);
//   - a translation can mark a run to stay as written with a first-strong isolate (FSI U+2068 … PDI U+2069, the text form of
//     <bdi>), the dictionary's translate="no" — the Arabic of the bol.com order number uses it. (An LTR isolate is bidi
//     only: a rule's LRI $2 PDI time still takes the language's digits.)
import ar from '@i18n/ar.json';
import { t, tr, trStored, trName } from '../index';
import { verbatim as verbatimValue } from '../compose';
import { localizeNumbers } from '@/lib/format';
import { useSession } from '@/state/session';

afterEach(() => useSession.setState({ lang: 'en', digits: 'auto' }));

// Found with a script over i18n/ar.json (every value with a digit run next to a Latin letter, "#", "•", or in a dotted run
// that is not a source-notation number), plus the order number the pattern rules cannot tell from a count.
const IDENTIFIERS: Record<string, string[]> = {
  'download-a-camt-053-file-in-the-abn-amro-app-ove': ['CAMT.053'],
  'yesterday-debit-card-current-account-nl-1234': ['NL•• •••• 1234'],
  'nl-1234-updated-14-02': ['NL•• •••• 1234'],
  'nl-5678-updated-14-02': ['NL•• •••• 5678'],
  'this-file-is-not-a-camt-053-statement': ['CAMT.053'],
  '24-aug-transfer-current-account-nl-1234': ['NL•• •••• 1234'],
  'bank-e-mail-psd2': ['PSD2'],
  'chat-id-4812-last-message-today-08-00': ['•••• 4812'],
  'kompas-api-0-8-last-sync-14-02': ['Kompas.Api 0.8'],
  'nl-1234-updated-14-02-eur-1-812-40': ['NL•• •••• 1234'],
  'nl-5678-updated-14-02-eur-960-00-goal-buffer': ['NL•• •••• 5678'],
  'nl-5678-savings-goal-buffer': ['NL•• •••• 5678'],
  'no-reply-thuisbezorgd-nl-order-confirmation-8821': ['#88213'],
  'no-reply-thuisbezorgd-nl-confirmation-88213-9-se': ['#88213'],
  'riverty-in3': ['in3'],
  'savings-account-nl-5678': ['NL•• 5678'],
  'camt-053-or-mt940-from-your-bank': ['CAMT.053', 'MT940'],
  'kompas-0-1': ['0.1'],
  'noreply-bol-com-your-order-12345-11-sep': ['12345'],
};

test('the list is every Arabic dictionary value with an identifier', () => {
  const ID = /[A-Za-z][A-Za-z0-9]*[0-9]|[A-Za-z]+\.[0-9]+|#[0-9]+|•+[ \u00a0]?[0-9]+|(?<![0-9.])[0-9]+(?:\.[0-9]+)+(?![0-9])/g;
  const found = Object.entries(ar as Record<string, string>)
    .filter(([, v]) => (v.replace(/\u2068[^\u2069]*\u2069/g, 'LITERAL').match(ID) ?? []).some((m) => !/^\d{1,3}(?:\.\d{3})+$/.test(m)))
    .map(([k]) => k);
  expect(found.sort()).toEqual(Object.keys(IDENTIFIERS).filter((k) => k !== 'noreply-bol-com-your-order-12345-11-sep').sort());
});

describe.each(['arab', 'latn'] as const)('Arabic (%s digits)', (digits) => {
  test.each(Object.entries(IDENTIFIERS))('%s keeps its identifiers as written', (id, runs) => {
    useSession.setState({ digits });
    const out = t(id, 'ar');
    for (const run of runs) expect(out).toContain(run);
  });
});

test('the same identifiers read the same in English', () => {
  expect(t('kompas-api-0-8-last-sync-14-02', 'en')).toBe('Kompas.Api 0.8 · last sync 14:02');
  expect(t('camt-053-or-mt940-from-your-bank', 'en')).toBe('CAMT.053 or MT940 from your bank');
  expect(t('noreply-bol-com-your-order-12345-11-sep', 'nl')).toBe("noreply@bol.com · 'Je bestelling 12345' · 11 sep");
});

test('numbers around identifiers still take the language’s notation', () => {
  const out = t('nl-1234-updated-14-02-eur-1-812-40', 'ar', 'arab');
  expect(out).toContain('NL•• •••• 1234');
  expect(out).toContain('١٤:٠٢');
  expect(out).toContain('١٬٨١٢٫٤٠');
  expect(localizeNumbers('PSD2 · 3 van 4 · € 1.234,50', 'en')).toBe('PSD2 · 3 van 4 · €1,234.50');
  expect(localizeNumbers('Step 2 of 4, NL91 ABNA 0417 1643 00', 'ar', 'arab')).toBe('Step ٢ of ٤, NL91 ABNA 0417 1643 00');
  expect(localizeNumbers('version 1.2.3, 12.03.26, 1.842 new', 'ar', 'arab')).toBe('version 1.2.3, 12.03.26, ١٬٨٤٢ new');
  // English ordinals and units are numbers, not identifiers
  expect(localizeNumbers('Semi-skimmed milk 1,5L · the 24th', 'en')).toBe('Semi-skimmed milk 1.5L · the 24th');
  expect(localizeNumbers('Chicken fillet 500g', 'ar', 'arab')).toBe('Chicken fillet ٥٠٠g');
});

test('a translation marks a run to stay as written with a first-strong isolate', () => {
  expect(localizeNumbers('order \u206812345, € 1.234,5\u2069 · 1.234,5', 'ar', 'arab')).toBe('order \u206812345, € 1.234,5\u2069 · ١٬٢٣٤٫٥');
  expect(localizeNumbers('order \u20681.234,5\u2069 · 1.234,5', 'en')).toBe('order \u20681.234,5\u2069 · 1,234.5');
  // an LTR isolate is bidi only: its digits still follow the language
  expect(localizeNumbers('at \u206610:30\u2069', 'ar', 'arab')).toBe('at \u2066١٠:٣٠\u2069');
});

describe('data is shown as the owner or the bank wrote it', () => {
  test.each(['en', 'nl', 'ar'] as const)('a goal "Trip 1,500" through trStored (%s)', (lang) => {
    useSession.setState({ digits: 'auto' });
    expect(trStored('Trip 1,500', lang)).toBe('Trip 1,500');
    expect(trStored('Trip 1.500', lang)).toBe('Trip 1.500');
    expect(trStored('Reis ١٫٥٠٠', lang)).toBe('Reis ١٫٥٠٠');
  });
  test.each(['en', 'nl', 'ar'] as const)('a raw bank line with an IBAN through trName (%s)', (lang) => {
    const raw = 'SEPA Overboeking IBAN: NL91ABNA0417164300 BIC: ABNANL2A Naam: J. de Vries Omschrijving: 12,50 terug 3';
    expect(trName(raw, lang)).toBe(raw);
    expect(trName('NL91 ABNA 0417 1643 00', lang)).toBe('NL91 ABNA 0417 1643 00');
  });
  test('stored data still gets its amounts isolated in Arabic, nothing else', () => {
    expect(trStored('Trip € 1.500', 'ar')).toBe('Trip \u2066€ 1.500\u2069');
    expect(trName('Lidl 1234', 'ar')).toBe('Lidl 1234');
  });
  test('a verbatim value keeps its digits', () => {
    expect(verbatimValue('VALUE', 'Order 12345, 1,5 kg', 'ar')).toBe('Order 12345, 1,5 kg');
  });
  test('app-made source text (an analytics delta, a health value) goes through tr() and takes the notation', () => {
    expect(tr('+ € 3,10 vs last period · rising', 'en')).toBe('+€3.10 vs last period · rising');
    expect(tr('1,2 mo', 'en')).toBe('1.2 mo');
  });
  test('a Dutch dictionary value stored as data still translates (it is dictionary text)', () => {
    expect(trStored('Boodschappen', 'en')).toBe('Groceries');
    expect(tr('3 to confirm', 'ar')).toContain('٣');
  });
});
