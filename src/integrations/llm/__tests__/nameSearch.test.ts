import { CYCLE, NOW, storeDb } from '@/test-utils/storeFixture';
import { runTool } from '../tools';
import '../tools/read';

// I-3 (the privacy review of K-1, K-22): the model reads a code in place of a name, so it cannot leave out the rows it did not mean. The phone does: rows that hold the word
// as a word come alone; only without them those that hold it inside another word, and then the answer says so. The people are made up.
const RANGE = { from: CYCLE.start, to: CYCLE.end };
type Fixture = Awaited<ReturnType<typeof storeDb>>;
const call = async (db: Fixture['db'], name: string, args: object) => {
  const r = await runTool(name, JSON.stringify(args), { db, now: NOW, payday: 24, lang: 'nl' });
  if (!r.ok) throw new Error(r.error);
  return JSON.parse(r.json);
};

describe('the payments to somebody', () => {
  async function payees() {
    const s = await storeDb();
    const names = ['Jan de Boer', 'L. Jansen', 'Janneke Mus', 'Lisa Anker', 'Elisabeth de Wit', 'Bas Smit', 'Sebastiaan Mus', 'Zoë Bloem', 'M. Zeldenrust', 'Hr J de Wit', 'محمد السيد'];
    for (const [n, name] of names.entries()) {
      await s.bank(`iban:NL${10 + n}TEST0000000001`, `2026-09-0${1 + (n % 9)}`, -(1 + n), { descriptionRaw: `SEPA Overboeking   Naam: ${name}`, displayName: name === 'M. Zeldenrust' ? 'Mama' : name, counterpartyName: name });
    }
    return s;
  }
  const cents = (r: { rows: { amount_cents: number }[] }) => r.rows.map((x) => -x.amount_cents).sort((a, b) => a - b);

  test.each<[asked: string, cents: number[], loose: boolean]>([
    ['jan', [1], false],
    ['Lisa', [4], false],
    ['bas', [6], false],
    ['zoe', [8], false], // accents aside
    ['ZOË', [8], false],
    ['J. de Wit', [10], false], // the points too
    ['de wit', [5, 10], false],
    ['Mama', [9], false],
    ['M. Zeldenrust', [9], false], // the bank's name, where the app shows another
    ['محمد', [11], false],
    ['jans', [2], true],
    ['basti', [7], true],
    ['nobody', [], false],
  ])('%s', async (merchant, expected, loose) => {
    const { db } = await payees();
    const r = await call(db, 'query_transactions', { ...RANGE, merchant });
    expect([cents(r), r.loose_match]).toEqual([expected, loose ? true : undefined]);
  });

  test('with the other filters: a word is looked for inside them, and the newest come first', async () => {
    const { db, bank } = await payees();
    for (const day of ['11', '12', '13']) await bank('iban:NL10TEST0000000001', `2026-09-${day}`, -100, { displayName: 'Jan de Boer', counterpartyName: 'Jan de Boer' });
    expect((await call(db, 'query_transactions', { ...RANGE, merchant: 'jan', limit: 2 })).rows.map((x: { date: string }) => x.date)).toEqual(['2026-09-13', '2026-09-12']);
    expect(cents(await call(db, 'query_transactions', { ...RANGE, merchant: 'jan', max_cents: 50 }))).toEqual([1]);
    expect((await call(db, 'query_transactions', { ...RANGE, merchant: 'jan', to: '2026-08-31' })).rows).toEqual([]);
  });
});

test('the lines of the receipts of a shop', async () => {
  const { db, receipt } = await storeDb();
  await receipt('Jan Kaas', '2026-09-10', 100, { lines: 1 });
  await receipt('Jansen Fietsen', '2026-09-11', 200, { lines: 2 });
  const shops = async (merchant: string) => { const r = await call(db, 'get_receipt_items', { ...RANGE, merchant }); return [r.items.map((x: { merchant: string }) => x.merchant), r.loose_match]; };
  expect(await shops('jan')).toEqual([['Jan Kaas'], undefined]);
  expect(await shops('jans')).toEqual([['Jansen Fietsen', 'Jansen Fietsen'], true]);
  expect(await shops('nobody')).toEqual([[], undefined]);
});

test('the spend at a shop: a word of its name before a part of another, however much was spent there', async () => {
  const { db, bank, rule } = await storeDb();
  for (const [name, spent] of [['Jan Kaas', 100], ['Jansen Fietsen', 90000]] as const) {
    await rule(`name:${name.toUpperCase()}`, name, 'boodschappen');
    await bank(`name:${name.toUpperCase()}`, '2026-09-10', -spent, { displayName: name });
  }
  const spend = async (store: string) => { const r = await call(db, 'store_spend', { store }); return [r.store?.name, r.total_cents, r.loose_match]; };
  expect(await spend('jan')).toEqual(['Jan Kaas', 100, undefined]);
  expect(await spend('fietsen')).toEqual(['Jansen Fietsen', 90000, undefined]);
  expect(await spend('jans')).toEqual(['Jansen Fietsen', 90000, true]);
});
