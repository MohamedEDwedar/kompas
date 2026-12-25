import { eq } from 'drizzle-orm';
import { loadCycleInputsMany } from '@/data/repos/cycleBatch';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { moneyTotals } from '@/data/repos/money';
import { setSetting } from '@/data/repos/settings';
import { syncCommitmentSplit } from '@/data/repos/split';
import { categories, commitments, shareSplits } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor, type Cycle } from '@/engine/cycle';
import type { ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { loadBalance } from '../settle';
import { settleStep } from '../settleUp';
import { setShared } from '../shareTarget';
import { bankRow, on, syncBoth, twoPhones, type Phone } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, I-2: a shared fixed cost that is heard of late. "Me" is a (Sam), who pays; b is Sara, whose phone opens the file weeks later. Her part of the bills that fell due in
// periods she had closed by then counts on the day the file is opened, as a purchase does (D-2): a closed period stays as she saw it, and no bill is lost.
// Payday 24, so "Dec" is 24 Nov to 23 Dec.
const at = (d: string) => new Date(`${d}T10:00:00Z`);
beforeEach(() => { jest.useFakeTimers({ now: at('2027-06-30'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });
type Two = Awaited<ReturnType<typeof twoPhones>>;
const { housing, groceries } = CATEGORY_KEY;
const OCT = cycleFor(24, at('2026-10-04')), NOV = cycleFor(24, at('2026-11-04')), DEC = cycleFor(24, at('2026-12-04')), JAN = cycleFor(24, at('2027-01-04')), FEB = cycleFor(24, at('2027-02-04'));
const ALL = [OCT, NOV, DEC, JAN, FEB];
const quantities = (p: Phone, c: Cycle) => on(p, async () => cycleQuantities(await loadCycleInputs(p.db, c)));
/** What the shared costs take off Left to spend: the bills, and what is set aside for a yearly one. */
const taken = (p: Phone, c: Cycle) => quantities(p, c).then((q) => 0 - q.safeCents);
const each = async (p: Phone, cs = ALL) => { const out = []; for (const c of cs) out.push(await taken(p, c)); return out; };
const out = (p: Phone, c: Cycle) => on(p, async () => { const w = { start: c.start, end: c.end, days: 30 }; return (await moneyTotals(p.db, { window: w, compare: w } as ResolvedPeriod)).now.outCents; });
const balance = async (p: Phone, d: string) => (await on(p, () => loadBalance(p.db, at(d))))!.balanceCents;
const sync = (t: Two, d: string) => syncBoth(t.a, t.b, t.carrier, at(d));

async function phones(): Promise<Two> {
  const t = await twoPhones();
  for (const p of [t.a, t.b]) await on(p, () => setSetting(p.db, 'payday', 24));
  return t;
}
/** A cost of mine, halved since `since`. */
async function cost(t: Two, since: string, o: Partial<typeof commitments.$inferInsert> = {}): Promise<number> {
  const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, housing)))[0].id;
  const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryId, confirmed: 1, active: 1, ...o }).returning({ id: commitments.id });
  await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id }, true, {}, at(since)));
  return id;
}

test('a rent of 990 shared in September, and the file opened on 27 December: the three bills behind her count that day, and in no closed period', async () => {
  const t = await phones();
  await cost(t, '2026-09-03');
  await sync(t, '2026-12-27');
  expect(await balance(t.b, '2026-12-27')).toBe(-148500);
  expect(await each(t.b)).toEqual([0, 0, 0, 148500 + 49500, 49500]);
  expect(await each(t.a)).toEqual([49500, 49500, 49500, 49500, 49500]); // my phone knew all along
  // Every reader has the same: the many periods at once, Money, and the page of what is still to pay, which has the bill of January and no more.
  const many = await on(t.b, () => loadCycleInputsMany(t.b.db, ALL));
  expect(many.map((i) => 0 - cycleQuantities(i).safeCents)).toEqual(await each(t.b));
  jest.setSystemTime(at('2026-12-28'));
  expect(await Promise.all([OCT, NOV, DEC, JAN].map((c) => out(t.b, c)))).toEqual([0, 0, 0, 148500]);
  expect((await quantities(t.b, JAN)).remaining).toMatchObject([{ label: 'Rent', amountCents: 49500, dueDate: '2027-01-01' }]);
  // Once is once: the next file changes nothing.
  await sync(t, '2027-02-26');
  expect(await each(t.b)).toEqual([0, 0, 0, 148500 + 49500, 49500]);
});

test('heard of in the period of its bill it counts on its own day', async () => {
  const t = await phones();
  await cost(t, '2026-09-25');
  await sync(t, '2026-10-20');
  expect(await each(t.b)).toEqual([49500, 49500, 49500, 49500, 49500]);
});

test('stopped before she heard of it: the bills that were shared, once', async () => {
  const t = await phones();
  const id = await cost(t, '2026-09-03');
  await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id }, false, {}, at('2026-11-20')));
  await sync(t, '2026-12-27');
  expect(await each(t.b)).toEqual([0, 0, 0, 99000, 0]);
  expect((await quantities(t.b, JAN)).remaining).toEqual([]);
});

test('a yearly bill: due in a closed period it counts whole on that day; still to come it is set aside for from then on', async () => {
  const t = await phones();
  await cost(t, '2026-09-03', { label: 'Tax', amountCents: 24000, cadence: 'yearly', dueDay: 5, dueMonth: 10 });
  await sync(t, '2026-10-27');
  expect(await each(t.b, [OCT, NOV, DEC])).toEqual([0, 12000 + 1000, 1000]);

  const u = await phones();
  await cost(u, '2026-09-03', { label: 'Tax', amountCents: 24000, cadence: 'yearly', dueDay: 1, dueMonth: 12 });
  await sync(u, '2026-10-27');
  const seen = await each(u.b, [OCT, NOV, DEC]);
  expect(seen).toEqual([0, 1000, 11000]);
  expect(seen.reduce((a, c) => a + c)).toBe(12000);
});

test('another amount: she had the old one all along, so its bills stay where she saw them', async () => {
  const t = await phones();
  const id = await cost(t, '2026-09-25');
  await sync(t, '2026-10-01');
  await t.a.db.update(commitments).set({ amountCents: 100000 }).where(eq(commitments.id, id));
  await on(t.a, () => syncCommitmentSplit(t.a.db, id, at('2026-10-28')));
  await sync(t, '2026-11-27');
  expect(await t.b.db.select({ since: shareSplits.since }).from(shareSplits)).toHaveLength(2);
  expect(await each(t.b)).toEqual([49500, 50000, 50000, 50000, 50000]);
});

test('ended by the app and shared again two periods later: the bills in between count on that day, and what she saw before it ended stays', async () => {
  const t = await phones();
  const id = await cost(t, '2026-09-25', { endDate: '2026-10-31' });
  await bankRow(t.a, { day: '2026-10-01', cents: -99000, category: housing, commitmentId: id });
  await bankRow(t.a, { day: '2027-02-20', cents: -100, category: groceries, merchantKey: 'name:OTHER' });
  await sync(t, '2026-10-01');
  await on(t.a, () => settleStep(t.a.db, at('2026-12-09')));
  await sync(t, '2026-12-09');
  expect(await each(t.b)).toEqual([49500, 0, 0, 0, 0]); // the end reached her in December, after she had closed November with 495
  await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id }, true, {}, at('2027-02-10')));
  await sync(t, '2027-02-10');
  // She had closed November with her part in it, before anybody knew that it had ended. December and January she had not: they count in February.
  expect(await each(t.b)).toEqual([49500, 49500, 0, 0, 3 * 49500]);
});
