import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { alerts, commitments, shareSplits, transactions } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { setSetting } from '@/data/repos/settings';
import { setSplit } from '@/data/repos/split';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { EARLY, NOW, on, pair2 } from '@/sharing/testHelpers';
import { evaluateAlerts } from '../evaluateAlerts';
import { answerQuestion } from '../answers';
import { alertCopy } from '../copy';
import * as context from '../context';
import * as settle from '../settle';
import * as planWrite from '@/data/repos/planWrite';
import { log } from '@/lib/log';
import { isAboutRecorded, isPriceRise } from '../priceRise';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('@/sharing/testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('@/sharing/testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('@/sharing/testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

test.each([
  [1399, 1599, true], // +2,00 = 14,3 %
  [1399, 1450, false], // +0,51: under 1 euro
  [10000, 10300, false], // exactly 3 %: not more than 3 %
  [10000, 10301, true], // 3,01 %, 3,01 euro
  [100, 200, true],
  [0, 500, false], // no recorded amount: nothing to compare
  [1399, 1299, false], // cheaper is not a rise
])('recorded %i, paid %i -> %s', (a, b, want) => expect(isPriceRise(a, b)).toBe(want));

type Db = ReturnType<typeof makeTestDb>['db'];
let hashes = 0;
async function world(over: Partial<typeof commitments.$inferInsert> = {}, given?: Db) {
  const db = given ?? makeTestDb().db;
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const categoryId = (await categoryIdByKey(db, CATEGORY_KEY.subscriptions))!;
  const id = (await db.insert(commitments).values({ label: 'Netflix', amountCents: 1399, cadence: 'monthly', dueDay: 10, categoryId, merchantKey: 'name:netflix', confirmed: 1, active: 1, ...over }).returning({ id: commitments.id }))[0].id;
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000000001', provider: 'camt', currency: 'EUR' });
  const debit = async (cents: number, bookingDate = '2026-10-10') => {
    hashes += 1;
    return (await insertTransactions(db, [{ accountId, bookingDate, amountCents: -cents, currency: 'EUR', counterpartyName: 'Netflix', descriptionRaw: 'Netflix', merchantKey: 'name:netflix', displayName: 'Netflix', source: 'camt', dedupeHash: `p${hashes}`, needsReview: 0, createdAt: 't' }])).inserted[0];
  };
  return { db, id, debit };
}
const at = (day: string) => new Date(`${day}T10:00:00+02:00`);
const now = at('2026-10-11');
const rows = (db: Db, kind = 'commitment_price_rise') => db.select().from(alerts).where(eq(alerts.kind, kind));
const open = async (db: Db, kind = 'commitment_price_rise') => (await rows(db, kind)).filter((r) => r.acknowledgedAt == null);
const amount = async (db: Db, id: number) => (await db.select().from(commitments).where(eq(commitments.id, id)))[0].amountCents;
const sync = (db: Db, ids: number[], when = now) => evaluateAlerts(db, when, { newTransactionIds: ids });

test('a new debit well above the recorded amount raises one alert, once, and Update amount changes the fixed cost', async () => {
  const w = await world();
  const tx = await w.debit(1599);
  expect(await sync(w.db, [tx])).toBeGreaterThan(0);
  const [row, ...more] = await rows(w.db);
  expect(more).toEqual([]);
  const payload = JSON.parse(row.payloadJson);
  expect(payload).toMatchObject({ commitmentId: w.id, label: 'Netflix', fromCents: 1399, toCents: 1599, route: `/plan/fixed/${w.id}` });
  expect(row).toMatchObject({ severity: 'warn', scheduledFor: null, dedupeKey: `commitment_price_rise:${w.id}:1599` });
  expect(alertCopy('commitment_price_rise', payload, 'en')).toEqual({ title: 'Netflix went from €13.99 to €15.99', body: 'Update the fixed cost to the new amount.', action: null });
  expect(alertCopy('commitment_price_rise', payload, 'nl').title).toBe('Netflix ging van € 13,99 naar € 15,99');
  expect(alertCopy('commitment_price_rise', payload, 'ar').title).toContain('ارتفع مبلغ');
  await sync(w.db, [tx]);
  expect(await rows(w.db)).toHaveLength(1);
  await answerQuestion(w.db, row.id, true, now);
  expect(await amount(w.db, w.id)).toBe(1599);
  expect((await open(w.db))).toEqual([]);
});

test('the same price, or a small rise, raises nothing', async () => {
  for (const cents of [1399, 1450]) {
    const w = await world();
    await sync(w.db, [await w.debit(cents)]);
    expect(await rows(w.db)).toEqual([]);
  }
});

test('Update amount does not overwrite an amount the owner changed meanwhile', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(1599)]);
  await w.db.update(commitments).set({ amountCents: 1500 }).where(eq(commitments.id, w.id));
  await answerQuestion(w.db, (await rows(w.db))[0].id, true, now);
  expect(await amount(w.db, w.id)).toBe(1500);
  expect(await open(w.db)).toEqual([]);
});

test('a later purchase in the same sync does not hide the real rise', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(1599, '2026-10-10'), await w.debit(2500, '2026-10-20')], at('2026-10-21'));
  const [row, ...more] = await rows(w.db);
  expect(more).toEqual([]);
  expect(JSON.parse(row.payloadJson)).toMatchObject({ toCents: 1599 });
});

test('of the debits that could say so, only the newest does, and only within 31 days', async () => {
  const history = await world();
  await sync(history.db, [await history.debit(1599, '2026-08-10'), await history.debit(1399, '2026-09-10'), await history.debit(1399, '2026-10-10')]);
  expect(await rows(history.db)).toEqual([]);
  const old = await world();
  await sync(old.db, [await old.debit(1599, '2026-09-10')], at('2026-10-12')); // 32 days ago
  expect(await rows(old.db)).toEqual([]);
  const edge = await world();
  await sync(edge.db, [await edge.debit(1599, '2026-09-10')], now); // 31 days ago
  expect(await rows(edge.db)).toHaveLength(1);
});

test('a debit above three times the recorded amount is another purchase', async () => {
  const over = await world();
  await sync(over.db, [await over.debit(4198)]);
  expect(await rows(over.db)).toEqual([]);
  const top = await world();
  await sync(top.db, [await top.debit(4197)]);
  expect(await rows(top.db)).toHaveLength(1);
});

test('a normal payment on the due day and a larger purchase two days later: nothing', async () => {
  const together = await world();
  await sync(together.db, [await together.debit(1399, '2026-10-10'), await together.debit(2500, '2026-10-12')], at('2026-10-13'));
  expect(await rows(together.db)).toEqual([]);
  const later = await world();
  await sync(later.db, [await later.debit(1399, '2026-10-10')]);
  await sync(later.db, [await later.debit(2500, '2026-10-12')], at('2026-10-13'));
  expect(await rows(later.db)).toEqual([]);
});

test('a larger purchase far from the due day: nothing; seven days from it still counts', async () => {
  for (const [day, want] of [['2026-10-02', 0], ['2026-10-18', 0], ['2026-10-03', 1], ['2026-10-17', 1]] as const) {
    const w = await world();
    await sync(w.db, [await w.debit(2500, day)], at('2026-10-19'));
    expect([day, (await rows(w.db)).length]).toEqual([day, want]);
  }
});

// Ruling T5-g: a quarterly or yearly bill is its own payment up to 14 days from its day.
test('a yearly bill paid twelve days early at a higher price: the rise is said, once', async () => {
  const w = await world({ cadence: 'yearly', dueDay: 20, dueMonth: 3, amountCents: 21200 });
  const tx = await w.debit(23900, '2027-03-08');
  await sync(w.db, [tx], at('2027-03-09'));
  await sync(w.db, [tx], at('2027-03-10'));
  expect((await rows(w.db)).map((r) => r.dedupeKey)).toEqual([`commitment_price_rise:${w.id}:23900`]);
});

test.each([['2027-03-08', '2027-03-18', '2027-03-19'], ['2027-03-07', '2027-04-02', '2027-05-02']])('a quarterly bill paid early on %s and another purchase on %s, read on %s: nothing', async (normal, other, today) => {
  const w = await world({ cadence: 'quarterly', dueDay: 20, dueMonth: 3, amountCents: 9500 });
  await sync(w.db, [await w.debit(9500, normal)], at(normal));
  await sync(w.db, [await w.debit(14000, other)], at(today));
  expect(await rows(w.db)).toEqual([]);
});

test.each([['2026-09-10', '2026-10-10'], ['2026-10-10', '2026-11-10']])('normal on %s and higher on %s gives one rise', async (before, after) => {
  for (const dueDay of [10, null]) {
    const w = await world({ dueDay });
    // Without a due day the occurrence rule does not apply; the normal payment last month is outside its 14 days.
    await sync(w.db, [await w.debit(1399, before)], at(before));
    await sync(w.db, [await w.debit(1599, after)], at(after));
    expect(await rows(w.db)).toHaveLength(1);
  }
});

test('without a due day, a normal payment in the 14 days before makes a larger debit another purchase', async () => {
  const near = await world({ dueDay: null });
  await sync(near.db, [await near.debit(1399, '2026-10-01'), await near.debit(2500, '2026-10-15')], at('2026-10-16'));
  expect(await rows(near.db)).toEqual([]);
  const far = await world({ dueDay: null });
  await sync(far.db, [await far.debit(1399, '2026-09-30'), await far.debit(2500, '2026-10-15')], at('2026-10-16'));
  expect(await rows(far.db)).toHaveLength(1);
});

test.each([10, null])('due day %s: the normal payment arriving while the rise is open closes it, with no No kept', async (dueDay) => {
  const w = await world({ dueDay });
  await sync(w.db, [await w.debit(2500, '2026-10-09')], at('2026-10-09'));
  expect(await open(w.db)).toHaveLength(1);
  await sync(w.db, [await w.debit(1399, '2026-10-10')]);
  expect(await open(w.db)).toEqual([]);
  expect(await amount(w.db, w.id)).toBe(1399);
  expect(await w.db.values(sql`select key from settings where key like 'question.no:%'`)).toEqual([]);
});

test.each([10, null])('due day %s: a one-off higher payment, then a normal one next month: the rise closes, with no No kept', async (dueDay) => {
  const w = await world({ dueDay });
  await sync(w.db, [await w.debit(1599)]);
  await sync(w.db, [await w.debit(1399, '2026-11-10')], at('2026-11-11'));
  expect(await open(w.db)).toEqual([]);
  expect(await amount(w.db, w.id)).toBe(1399);
  expect(await w.db.values(sql`select key from settings where key like 'question.no:%'`)).toEqual([]);
});

test('a rise closed by a later normal payment can be told again at the same price; one that a newer rise or the owner closed cannot', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(1599)]);
  await sync(w.db, [await w.debit(1399, '2026-11-10')], at('2026-11-11'));
  expect(await open(w.db)).toEqual([]);
  const again = await w.debit(1599, '2026-12-10');
  await sync(w.db, [again], at('2026-12-11'));
  await sync(w.db, [again], at('2026-12-12')); // the same debit once more says nothing new
  expect((await rows(w.db)).map((r) => [JSON.parse(r.payloadJson).toCents, r.acknowledgedAt == null])).toEqual([[1599, false], [1599, true]]);
  await answerQuestion(w.db, (await open(w.db))[0].id, true, at('2026-12-12'));
  expect(await amount(w.db, w.id)).toBe(1599);

  const newer = await world();
  await sync(newer.db, [await newer.debit(1599)]);
  await sync(newer.db, [await newer.debit(1699, '2026-11-10')], at('2026-11-11'));
  await sync(newer.db, [await newer.debit(1599, '2026-12-10')], at('2026-12-11'));
  expect((await rows(newer.db)).map((r) => [JSON.parse(r.payloadJson).toCents, r.acknowledgedAt == null])).toEqual([[1599, false], [1699, true]]);

  const own = await world();
  await sync(own.db, [await own.debit(1599)]);
  await planWrite.setCommitmentAmount(own.db, own.id, 1450, now);
  await sync(own.db, [await own.debit(1599, '2026-11-10')], at('2026-11-11'));
  expect((await rows(own.db)).map((r) => r.acknowledgedAt == null)).toEqual([false]);
});

test('a second higher payment, another purchase or an old normal payment read late leaves the rise open', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(1599)]);
  await sync(w.db, [await w.debit(1599, '2026-11-10'), await w.debit(500, '2026-11-12'), await w.debit(1399, '2026-09-10')], at('2026-11-13'));
  expect(await open(w.db)).toHaveLength(1);
});

test('Update amount marks the cost as the owner\'s: detection does not withdraw it', async () => {
  const w = await world({ detectedJson: '{"seen":3,"lastSeen":"2026-10-10","sure":true}' });
  await sync(w.db, [await w.debit(1599)]);
  await answerQuestion(w.db, (await rows(w.db))[0].id, true, now);
  expect(await planWrite.withdrawCandidates(w.db, [{ merchantKey: 'name:netflix' }])).toBe(0);
  expect(await amount(w.db, w.id)).toBe(1599);
});

test('a shared cost is judged on the full amount, and Update amount moves its split', async () => {
  const { a } = await pair2([], EARLY);
  const w = await world({ label: 'Rent' }, a.db);
  const input = { kind: 'commitment' as const, attachedId: w.id, label: 'Rent', amountCents: 1399, payerId: a.memberId!, mode: 'equal' as const, since: '2026-10-01', cadence: 'monthly' as const, dueDay: 10, dueMonth: null, categoryKey: CATEGORY_KEY.subscriptions };
  await on(a, () => setSplit(a.db, input, NOW));
  await sync(a.db, [await w.debit(1399)]); // twice the owner's half
  expect(await rows(a.db)).toEqual([]);
  await sync(a.db, [await w.debit(1599, '2026-11-10')], at('2026-11-11'));
  await on(a, async () => answerQuestion(a.db, (await rows(a.db))[0].id, true, at('2026-11-11')));
  expect((await a.db.select().from(shareSplits)).filter((s) => s.until == null).map((s) => s.amountCents)).toEqual([1599]);
});

test('a run with nothing new after linking and closing still returns early', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(2500, '2026-10-09')], at('2026-10-09'));
  const tx = await w.debit(1399);
  await sync(w.db, [tx]); // links and closes
  const build = jest.spyOn(context, 'buildAlertContext');
  expect(await evaluateAlerts(w.db, now)).toBe(0);
  expect(build).not.toHaveBeenCalled();
  expect((await w.db.select().from(transactions).where(eq(transactions.id, tx)))[0].commitmentId).toBe(w.id);
  build.mockRestore();
});

test('an open "did not come through" question closes when the debit arrives, and the cost stays', async () => {
  const w = await world();
  const other = await w.debit(500, '2026-10-15'); // bank data reaches day 5
  await w.db.update(transactions).set({ merchantKey: 'name:shop' }).where(eq(transactions.id, other));
  await evaluateAlerts(w.db, at('2026-10-15'));
  expect(await open(w.db, 'commitment_missing')).toHaveLength(1);
  await sync(w.db, [await w.debit(1399, '2026-10-16')], at('2026-10-16'));
  expect(await open(w.db, 'commitment_missing')).toEqual([]);
  expect((await w.db.select().from(commitments).where(eq(commitments.id, w.id)))[0].active).toBe(1);
  expect(await w.db.values(sql`select key from settings where key like 'question.no:%'`)).toEqual([]);
});

test('an earlier month\'s debit does not close the question', async () => {
  const w = await world();
  const other = await w.debit(500, '2026-10-15');
  await w.db.update(transactions).set({ merchantKey: 'name:shop' }).where(eq(transactions.id, other));
  await evaluateAlerts(w.db, at('2026-10-15'));
  await sync(w.db, [await w.debit(1399, '2026-09-10')], at('2026-10-16'));
  expect(await open(w.db, 'commitment_missing')).toHaveLength(1);
});

test.each([
  [1399, 1399, true],
  [1399, 1300, true], // 99 cents under
  [1399, 1498, true], // 99 cents over
  [1399, 1299, false], // 1 euro under, 7 %
  [1399, 99, false],
  [10000, 9700, true], // exactly 3 % under
  [10000, 9699, false],
  [10000, 10300, true],
  [10000, 10301, false],
  [0, 0, false],
])('about the recorded %i: %i -> %s', (a, b, want) => expect(isAboutRecorded(a, b)).toBe(want));

test('no amount is both about the recorded one and a rise', () => {
  for (const r of [1, 99, 1399, 3333, 10000, 115000]) for (let c = 0; c <= r + 5000; c++) if (isAboutRecorded(r, c) && isPriceRise(r, c)) throw new Error(`${r} ${c}`);
});

test('a small purchase at the same merchant does not hide the real rise', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(99, '2026-10-08'), await w.debit(1599, '2026-10-10')]);
  expect((await rows(w.db)).map((r) => JSON.parse(r.payloadJson).toCents)).toEqual([1599]);
});

test('a small purchase while a rise is open leaves it open', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(1599)]);
  await sync(w.db, [await w.debit(99, '2026-10-11')]);
  expect(await open(w.db)).toHaveLength(1);
});

test('a newer rise closes the older open one of the same cost only', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(1599)]);
  await w.db.insert(alerts).values({ kind: 'commitment_price_rise', dedupeKey: 'commitment_price_rise:999:500', severity: 'warn', payloadJson: JSON.stringify({ commitmentId: 999 }), createdAt: 't' });
  await sync(w.db, [await w.debit(1699, '2026-11-10')], at('2026-11-11'));
  expect((await open(w.db)).map((r) => r.dedupeKey).sort()).toEqual(['commitment_price_rise:999:500', `commitment_price_rise:${w.id}:1699`].sort());
});

test('Update amount closes the cost\'s other open rises', async () => {
  const w = await world();
  await sync(w.db, [await w.debit(1599)]);
  await w.db.insert(alerts).values({ kind: 'commitment_price_rise', dedupeKey: `commitment_price_rise:${w.id}:1500`, severity: 'warn', payloadJson: JSON.stringify({ commitmentId: w.id, fromCents: 1399, toCents: 1500 }), createdAt: 't' });
  const row = (await open(w.db)).find((r) => r.dedupeKey.endsWith(':1599'))!;
  await answerQuestion(w.db, row.id, true, now);
  expect(await open(w.db)).toEqual([]);
});

test('closed rows are reported, and only when something closed', async () => {
  const w = await world();
  const onClosed = jest.fn();
  await evaluateAlerts(w.db, at('2026-10-09'), { newTransactionIds: [await w.debit(2500, '2026-10-09')], onClosed });
  expect(onClosed).not.toHaveBeenCalled();
  await evaluateAlerts(w.db, now, { newTransactionIds: [await w.debit(1399)], onClosed });
  expect(onClosed).toHaveBeenCalledTimes(1);
});

test.each([
  ['linking', () => jest.spyOn(planWrite, 'linkRecurringTransactions')],
  ['settling', () => jest.spyOn(settle, 'settleFixedCostAlerts')],
])('the rules still run when %s throws, and the log holds no contents', async (_name, spy) => {
  const w = await world();
  const tx = await w.debit(30000);
  await w.db.update(transactions).set({ merchantKey: 'name:shop' }).where(eq(transactions.id, tx));
  const thrown = spy().mockRejectedValue(new SyntaxError('Unexpected token in "Netflix secret"'));
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => {});
  expect(await sync(w.db, [tx])).toBeGreaterThan(0);
  expect(await rows(w.db, 'large_transaction')).toHaveLength(1);
  expect(warn).toHaveBeenCalled();
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret|Netflix/);
  thrown.mockRestore();
  warn.mockRestore();
});

test('a linked debit above three times the recorded amount is still a large expense; an ordinary linked one is not', async () => {
  const large = await world({ amountCents: 9000 });
  await sync(large.db, [await large.debit(27001)]);
  expect(await rows(large.db, 'large_transaction')).toHaveLength(1);
  for (const cents of [27000, 115000]) {
    const ordinary = await world({ amountCents: cents === 27000 ? 9000 : 115000 });
    await sync(ordinary.db, [await ordinary.debit(cents)]);
    expect(await rows(ordinary.db, 'large_transaction')).toEqual([]);
  }
  const old = await world({ amountCents: 9000 }); // booked long ago: still above three times
  await sync(old.db, [await old.debit(30000, '2026-07-10')]);
  expect(await rows(old.db, 'large_transaction')).toHaveLength(1);
});
