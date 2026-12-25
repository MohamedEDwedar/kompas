import { eq } from 'drizzle-orm';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { moneyTotals } from '@/data/repos/money';
import { relinkToCommitment, unlinkFromCommitment } from '@/data/repos/planWrite';
import { categories, commitments, receipts, transactions } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor } from '@/engine/cycle';
import type { ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { loadBalance } from '../settle';
import { settleStep } from '../settleUp';
import { isShared, setShared, type ShareTarget } from '../shareTarget';
import { bankRow, on, syncBoth, twoPhones, type Phone } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, fix round 3 (G-1): one payment has one split. A payment that was shared by itself and pays a bill of a cost that is shared too: Sara owes her half of
// it once, not twice. "Me" is a (Sam), b is Sara. Worked out by hand: the balance, Left to spend and Out, on both phones.
const at = (d: string, hour = 10) => new Date(`${d}T${String(hour).padStart(2, '0')}:00:00Z`);
beforeEach(() => { jest.useFakeTimers({ now: at('2026-10-23'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });
type Two = Awaited<ReturnType<typeof twoPhones>>;
const OCT = cycleFor(24, at('2026-10-04')), { housing, household } = CATEGORY_KEY;
const share = (t: Two, target: ShareTarget, d: string) => on(t.a, () => setShared(t.a.db, target, true, {}, at(d)));
const shared = (t: Two, target: ShareTarget) => on(t.a, () => isShared(t.a.db, target));
const step = (t: Two, d: string) => on(t.a, () => settleStep(t.a.db, at(d)));
const sync = (t: Two, d: string) => syncBoth(t.a, t.b, t.carrier, at(d));
const tx = (id: number): ShareTarget => ({ kind: 'transaction', id });
const bill = (id: number): ShareTarget => ({ kind: 'commitment', id });
const owed = async (t: Two, d: string) => Promise.all([t.a, t.b].map(async (p) => (await on(p, () => loadBalance(p.db, at(d))))!.balanceCents));
const left = (p: Phone) => on(p, async () => cycleQuantities(await loadCycleInputs(p.db, OCT)).safeCents);
const out = (p: Phone) => on(p, async () => { const w = { start: OCT.start, end: OCT.end, days: 30 }; return (await moneyTotals(p.db, { window: w, compare: w } as ResolvedPeriod)).now.outCents; });
/** What a cost of `cents` that I paid and that is halved does: Sara owes half, and each of us spent half. */
async function halved(t: Two, cents: number, d: string): Promise<void> {
  await sync(t, d);
  const h = cents / 2;
  expect({ owed: await owed(t, d), left: [await left(t.a), await left(t.b)], out: [await out(t.a), await out(t.b)] }).toEqual({ owed: [h, -h], left: [-h, -h], out: [h, h] });
}
async function cost(t: Two, o: Partial<typeof commitments.$inferInsert> & { key?: string } = {}): Promise<number> {
  const { key = household, ...rest } = o;
  const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, key)))[0].id;
  return (await t.a.db.insert(commitments).values({ label: 'Cleaning', amountCents: 6000, cadence: 'monthly', dueDay: 4, categoryId, confirmed: 1, active: 1, ...rest }).returning({ id: commitments.id }))[0].id;
}
const debit = (t: Two, day: string, cents: number, o: Partial<typeof transactions.$inferInsert> & { category?: string } = {}) => bankRow(t.a, { day, cents: -cents, category: household, ...o });
const link = (t: Two, id: number, commitmentId: number) => t.a.db.update(transactions).set({ commitmentId }).where(eq(transactions.id, id));

describe('a payment of 60 that is shared, and then its cost', () => {
  test.each([['before Sara\'s phone knew of it', false], ['after it did', true]])('made a fixed cost and shared there on the same day, %s: 30, not 60', async (_when, seen) => {
    const t = await twoPhones();
    const id = await debit(t, '2026-10-04', 6000);
    await share(t, tx(id), '2026-10-04');
    if (seen) await sync(t, '2026-10-04');
    const c = await cost(t);
    await link(t, id, c);
    await share(t, bill(c), '2026-10-04');
    expect([await shared(t, tx(id)), await shared(t, bill(c))]).toEqual([false, true]); // at the switch already, not at the next sync
    await halved(t, 6000, '2026-10-05');
  });

  test('paid the day before its bill falls due', async () => {
    const t = await twoPhones();
    const id = await debit(t, '2026-10-04', 6000);
    await share(t, tx(id), '2026-10-04');
    const c = await cost(t, { dueDay: 5 });
    await link(t, id, c);
    await share(t, bill(c), '2026-10-04');
    await halved(t, 6000, '2026-10-06');
  });

  test('shared through its receipt', async () => {
    const t = await twoPhones();
    const id = await debit(t, '2026-10-04', 6000);
    const [r] = await t.a.db.insert(receipts).values({ source: 'photo', merchant: 'Shop', purchasedAt: '2026-10-04', totalCents: 6000, status: 'confirmed', transactionId: id, createdAt: 't' }).returning({ id: receipts.id });
    await share(t, { kind: 'receipt', id: r.id }, '2026-10-04');
    const c = await cost(t);
    await link(t, id, c);
    await share(t, bill(c), '2026-10-04');
    await halved(t, 6000, '2026-10-05');
  });
});

test('the rent of 990 is shared as a cost and debited from an account the app did not know: shared by itself, it is linked later. Sara owes 495, not 990', async () => {
  const t = await twoPhones();
  const c = await cost(t, { label: 'Rent', amountCents: 99000, dueDay: 1, key: housing });
  await share(t, bill(c), '2026-09-25');
  const id = await debit(t, '2026-10-01', 99000, { category: housing, merchantKey: 'iban:NL00TEST0000000077' });
  await share(t, tx(id), '2026-10-02');
  await sync(t, '2026-10-02');
  expect(await owed(t, '2026-10-02')).toEqual([99000, -99000]); // two things, as far as the app can tell
  await link(t, id, c);
  await step(t, '2026-10-03');
  await halved(t, 99000, '2026-10-03');
  await step(t, '2026-10-04'); // once
  await halved(t, 99000, '2026-10-04');
});

test('"Part of fixed cost" off, the payment shared, and on again', async () => {
  const t = await twoPhones();
  const c = await cost(t, { merchantKey: 'name:CLEANING' });
  await share(t, bill(c), '2026-09-25');
  const id = await debit(t, '2026-10-04', 6000, { merchantKey: 'name:CLEANING', commitmentId: c });
  await on(t.a, () => unlinkFromCommitment(t.a.db, id));
  await share(t, tx(id), '2026-10-05');
  await sync(t, '2026-10-05');
  await on(t.a, () => relinkToCommitment(t.a.db, id));
  await step(t, '2026-10-05');
  await halved(t, 6000, '2026-10-05');
});

// I-3: one rule for the debit of a bill, late and near ones too.
describe('which payment is the bill\'s', () => {
  test('nine days late: the rent of 990 is paid once and halved once, on every page', async () => {
    const t = await twoPhones();
    const c = await cost(t, { label: 'Rent', amountCents: 99000, dueDay: 26, key: housing });
    await share(t, bill(c), '2026-09-25');
    const id = await debit(t, '2026-10-05', 99000, { category: housing });
    await share(t, tx(id), '2026-10-05');
    await link(t, id, c);
    await step(t, '2026-10-06');
    expect(await shared(t, tx(id))).toBe(false);
    await halved(t, 99000, '2026-10-06');
  });

  test('15 to the same firm on the due day itself, the 60 a day before: the 60 is the bill, and the 15 keeps its own split', async () => {
    const t = await twoPhones();
    const c = await cost(t);
    const id = await debit(t, '2026-10-03', 6000), extra = await debit(t, '2026-10-04', 1500);
    for (const x of [id, extra]) { await share(t, tx(x), '2026-10-04'); await link(t, x, c); }
    await share(t, bill(c), '2026-10-04');
    expect([await shared(t, tx(id)), await shared(t, tx(extra))]).toEqual([false, true]);
    await sync(t, '2026-10-05');
    expect(await owed(t, '2026-10-05')).toEqual([3750, -3750]);
    expect([await out(t.a), await out(t.b)]).toEqual([3750, 3750]);
  });
});

// I-4: the switch of a cost on and off again leaves the payment as it was before the two taps.
describe('the cost is shared no longer: its payment has its own split again', () => {
  const stop = (t: Two, c: number, d: string) => on(t.a, () => setShared(t.a.db, bill(c), false, {}, at(d)));

  test.each([['before Sara\'s phone knew of it', false], ['after it did', true]])('on and off on the same day, %s: divided as the payment was, not as the cost', async (_when, seen) => {
    const t = await twoPhones();
    const id = await debit(t, '2026-10-04', 6000);
    await on(t.a, () => setShared(t.a.db, tx(id), true, { split: { mode: 'custom', percents: { [t.A]: 75, [t.B]: 25 } } }, at('2026-10-04')));
    if (seen) await sync(t, '2026-10-04');
    const c = await cost(t);
    await link(t, id, c);
    await share(t, bill(c), '2026-10-04');
    expect(await shared(t, tx(id))).toBe(false);
    if (seen) await sync(t, '2026-10-04');
    await stop(t, c, '2026-10-04');
    expect([await shared(t, tx(id)), await shared(t, bill(c))]).toEqual([true, false]);
    await sync(t, '2026-10-05');
    expect(await owed(t, '2026-10-05')).toEqual([1500, -1500]);
    expect([await left(t.a), await left(t.b)]).toEqual([-4500, -1500]);
    await share(t, bill(c), '2026-10-05'); // and once more: the cost starts after its bill now, so the payment keeps its split
    await sync(t, '2026-10-05');
    expect(await owed(t, '2026-10-06')).toEqual([1500, -1500]);
  });

  test('the rent is paid on the 31st for the 1st, and sharing stops on the 1st: Sara owes her half of that payment', async () => {
    const t = await twoPhones();
    const id = await debit(t, '2026-10-31', 99000, { category: housing });
    await share(t, tx(id), '2026-10-31');
    const c = await cost(t, { label: 'Rent', amountCents: 99000, dueDay: 1, key: housing });
    await link(t, id, c);
    await share(t, bill(c), '2026-10-31');
    await sync(t, '2026-10-31');
    await stop(t, c, '2026-11-01');
    await sync(t, '2026-11-02');
    expect(await owed(t, '2026-11-02')).toEqual([49500, -49500]);
  });

  test('a bill that fell due while the cost was shared stays the cost\'s', async () => {
    const t = await twoPhones();
    const id = await debit(t, '2026-10-04', 6000);
    await share(t, tx(id), '2026-10-04');
    const c = await cost(t);
    await link(t, id, c);
    await share(t, bill(c), '2026-10-04');
    await stop(t, c, '2026-10-06');
    expect(await shared(t, tx(id))).toBe(false);
    await halved(t, 6000, '2026-10-06');
  });

  test('a payment that never had a split of its own gets none', async () => {
    const t = await twoPhones();
    const c = await cost(t);
    const id = await debit(t, '2026-10-04', 6000, { commitmentId: c });
    await share(t, bill(c), '2026-10-04');
    await stop(t, c, '2026-10-04');
    expect(await shared(t, tx(id))).toBe(false);
    await sync(t, '2026-10-05');
    expect(await owed(t, '2026-10-05')).toEqual([0, 0]);
  });
});

describe('what keeps its own split', () => {
  test('the payment of a cost that nobody shares (case 17)', async () => {
    const t = await twoPhones();
    const id = await debit(t, '2026-10-04', 6000);
    await share(t, tx(id), '2026-10-04');
    await link(t, id, await cost(t));
    await step(t, '2026-10-05');
    expect(await shared(t, tx(id))).toBe(true);
    await halved(t, 6000, '2026-10-05');
  });

  test('the payment of a bill from before the cost was shared', async () => {
    const t = await twoPhones();
    const c = await cost(t, { dueDay: 1 });
    const id = await debit(t, '2026-10-01', 6000);
    await share(t, tx(id), '2026-10-04');
    await link(t, id, c);
    await share(t, bill(c), '2026-10-04');
    await step(t, '2026-10-05');
    expect(await shared(t, tx(id))).toBe(true);
    await halved(t, 6000, '2026-10-05');
  });

  test('something else that was paid to the same firm in the same week: only the payment of the bill is the bill\'s', async () => {
    const t = await twoPhones();
    const c = await cost(t);
    const extra = await debit(t, '2026-10-04', 1500), id = await debit(t, '2026-10-04', 6000);
    for (const x of [extra, id]) await share(t, tx(x), '2026-10-04');
    await link(t, extra, c); await link(t, id, c);
    await share(t, bill(c), '2026-10-04');
    await step(t, '2026-10-05');
    expect([await shared(t, tx(extra)), await shared(t, tx(id))]).toEqual([true, false]);
    await sync(t, '2026-10-05');
    expect(await owed(t, '2026-10-05')).toEqual([3750, -3750]);
  });
});
