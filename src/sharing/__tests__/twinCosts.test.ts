import { eq } from 'drizzle-orm';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { dueTogether, sharedBy } from '@/data/repos/twinCosts';
import { alerts, categories, commitments, settings } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor } from '@/engine/cycle';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { answerQuestion } from '@/services/alerts/answers';
import { alertCopy } from '@/services/alerts/copy';
import type { AlertKind } from '@/services/alerts/types';
import { leaveHousehold } from '../household';
import { loadBalance } from '../settle';
import { settleStep } from '../settleUp';
import { isShared, setShared } from '../shareTarget';
import { bankRow, on, syncBoth, twoPhones, type Phone } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, I-6 (a): one rent that is in the plan of both phones and shared on both. "Me" is a (Sam), who shares it first; b is Sara, who shares hers two days later, before either
// phone has heard of the other. The rent is € 990 on the first: each part is € 495.
const at = (d: string) => new Date(`${d}T10:00:00Z`);
beforeEach(() => { jest.useFakeTimers({ now: at('2027-06-30'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });
type Two = Awaited<ReturnType<typeof twoPhones>>;
const { housing, insurance } = CATEGORY_KEY;
const OCT = cycleFor(24, at('2026-10-04')), RENT = 99000, HALF = 49500;
const fixed = (p: Phone) => on(p, async () => cycleQuantities(await loadCycleInputs(p.db, OCT)).fixedDueCents);
const balance = async (p: Phone, d = '2026-10-04') => (await on(p, () => loadBalance(p.db, at(d))))!.balanceCents;
const figures = async (t: Two) => [await fixed(t.a), await fixed(t.b), await balance(t.a), await balance(t.b)];

async function cost(p: Phone, since: string | null, o: Partial<typeof commitments.$inferInsert> & { category?: string } = {}): Promise<number> {
  const { category = housing, ...rest } = o;
  const categoryId = (await p.db.select().from(categories).where(eq(categories.key, category)))[0].id;
  const [{ id }] = await p.db.insert(commitments).values({ label: 'Rent', amountCents: RENT, cadence: 'monthly', dueDay: 1, categoryId, confirmed: 1, active: 1, ...rest }).returning({ id: commitments.id });
  if (since) await on(p, () => setShared(p.db, { kind: 'commitment', id }, true, {}, at(since)));
  return id;
}
/** Both open the other's file, and each does the step after it; then what that wrote goes round. */
async function meet(t: Two, d = '2026-10-04'): Promise<void> {
  await syncBoth(t.a, t.b, t.carrier, at(d));
  for (const p of [t.a, t.b]) await on(p, () => settleStep(p.db, at(d)));
  await syncBoth(t.a, t.b, t.carrier, at(d));
}
const inbox = async (p: Phone) => (await p.db.select().from(alerts).orderBy(alerts.id)).map((a) => { const c = alertCopy(a.kind as AlertKind, JSON.parse(a.payloadJson), 'en'); return [a.kind, c.title, c.body, a.acknowledgedAt == null]; });
async function answer(p: Phone, yes: boolean, d = '2026-10-04'): Promise<unknown> {
  const [q] = (await p.db.select().from(alerts)).filter((a) => a.kind === 'share_twice_question');
  return on(p, () => answerQuestion(p.db, q.id, yes, at(d)));
}
const shared = (p: Phone, id: number) => on(p, () => isShared(p.db, { kind: 'commitment', id }));
const inPlan = async (p: Phone, id: number) => (await p.db.select().from(commitments).where(eq(commitments.id, id)))[0].active;
/** Two phones that shared their rent on the same day of the month without knowing of each other's. `mine`, `hers`: what is different about them. */
async function twice(mine: Parameters<typeof cost>[2] = {}, hers: Parameters<typeof cost>[2] = {}): Promise<Two & { mine: number; hers: number }> {
  const t = await twoPhones();
  return { ...t, mine: await cost(t.a, '2026-09-24', mine), hers: await cost(t.b, '2026-09-26', hers) };
}

test('both shared it: the later one goes, both phones count one rent, and only its owner is asked', async () => {
  const t = await twice();
  await syncBoth(t.a, t.b, t.carrier, at('2026-10-04'));
  expect(await figures(t)).toEqual([RENT, RENT, 0, 0]); // what it was: a half twice, and nobody owes anybody
  await meet(t);
  expect(await figures(t)).toEqual([HALF, HALF, HALF, -HALF]);
  expect([await shared(t.a, t.mine), await shared(t.b, t.hers), await inPlan(t.a, t.mine), await inPlan(t.b, t.hers)]).toEqual([true, false, 1, 0]);
  expect([await inbox(t.a), await inbox(t.b)]).toEqual([[], [['share_twice_question', '⁨Sam⁩ shares Rent already', 'Yours is out of your plan now. Are they two costs?', true]]]);
  await meet(t, '2026-10-08'); // once is once
  expect([await figures(t), (await inbox(t.b)).length]).toEqual([[HALF, HALF, HALF, -HALF], 1]);
});

test('No, it is the same: hers stays out, and nothing asks again', async () => {
  const t = await twice();
  await meet(t);
  expect(await answer(t.b, false)).toBeUndefined();
  expect(await answer(t.b, true)).toBeUndefined(); // answered is answered
  await meet(t, '2026-10-20');
  expect([await figures(t), await inPlan(t.b, t.hers), (await inbox(t.b)).map((r) => r[3])]).toEqual([[HALF, HALF, HALF, -HALF], 0, [false]]);
});

test('Yes, two costs: hers is in the plan again, shared from the day it was and as it was, and both stay', async () => {
  const t = await twoPhones();
  await cost(t.a, '2026-09-24');
  const hers = await cost(t.b, null);
  await on(t.b, () => setShared(t.b.db, { kind: 'commitment', id: hers }, true, { split: { mode: 'custom', percents: { [t.A]: 40, [t.B]: 60 } } }, at('2026-09-26')));
  await meet(t);
  expect(await figures(t)).toEqual([HALF, HALF, HALF, -HALF]);
  expect(await answer(t.b, true, '2026-10-20')).toBe('saved');
  await meet(t, '2026-10-20');
  expect(await figures(t)).toEqual([HALF + 39600, HALF + 59400, HALF - 39600, 39600 - HALF]); // October's too: it never stopped
  expect([await inPlan(t.b, hers), (await inbox(t.b)).map((r) => r[3])]).toEqual([1, [false]]);
});

test('each pays a half to the landlord: hers has a debit, so it stays in her plan while she is asked', async () => {
  const t = await twice({ amountCents: HALF }, { amountCents: HALF });
  await bankRow(t.b, { day: '2026-10-01', cents: -HALF, category: housing, commitmentId: t.hers });
  await meet(t);
  expect([await shared(t.b, t.hers), await inPlan(t.b, t.hers), await fixed(t.b)]).toEqual([false, 1, HALF + HALF / 2]);
  expect((await inbox(t.b))[0].slice(1, 3)).toEqual(['⁨Sam⁩ shares Rent already', 'Yours is not shared any more. Are they two costs?']);
  await answer(t.b, true);
  await meet(t);
  expect(await figures(t)).toEqual([HALF, HALF, 0, 0]);
});

test('the same rent by another name, or filed elsewhere, is found; another amount, day or frequency is not, nor two things of one price', async () => {
  const found = async (o: Parameters<typeof cost>[2]) => { const t = await twice({}, o); await meet(t); return (await inbox(t.b)).map((r) => r.slice(1, 3)); };
  expect(await found({ label: 'Flat' })).toEqual([['⁨Sam⁩ shares Rent already', 'Flat is out of your plan now. Are they two costs?']]);
  expect(await found({ label: 'rent', category: insurance })).toHaveLength(1);
  expect(await found({ dueDay: 27 })).toHaveLength(1); // four or five days before the first
  expect(await found({ label: 'Policy', category: insurance })).toEqual([]);
  expect(await found({ amountCents: 99100 })).toEqual([]);
  expect(await found({ dueDay: 15 })).toEqual([]);
  expect(await found({ cadence: 'yearly', dueMonth: 10 })).toEqual([]);
});

test('the switch: it knows who shares it already; shared by the owner who knows, both stay; off and on, it is asked again', async () => {
  const t = await twoPhones();
  await cost(t.a, '2026-09-24');
  const hers = await cost(t.b, null, { label: 'Flat' });
  expect(await on(t.b, () => sharedBy(t.b.db, hers))).toBeNull();
  await syncBoth(t.a, t.b, t.carrier, at('2026-10-04'));
  expect(await on(t.b, () => sharedBy(t.b.db, hers))).toEqual({ name: 'Sam', label: 'Rent' });
  await on(t.b, () => setShared(t.b.db, { kind: 'commitment', id: hers }, true, { both: true }, at('2026-10-04')));
  await meet(t);
  expect([await shared(t.b, hers), await inbox(t.b)]).toEqual([true, []]);
  await on(t.b, () => setShared(t.b.db, { kind: 'commitment', id: hers }, false, {}, at('2026-10-05')));
  expect((await t.b.db.select().from(settings)).filter((s) => s.key.startsWith('share.both.'))).toEqual([]);
  expect(await on(t.b, () => sharedBy(t.b.db, hers))).toEqual({ name: 'Sam', label: 'Rent' });
});

test('she leaves the household before she answers: her rent is back in her plan, whole, and nothing is asked', async () => {
  const t = await twice();
  await meet(t);
  await on(t.b, () => leaveHousehold(t.b.db, at('2026-10-05'), t.carrier));
  expect([await inPlan(t.b, t.hers), await fixed(t.b), (await inbox(t.b)).map((r) => r[3])]).toEqual([1, RENT, [false]]);
});

test('due together: within a week, over the end of a month and of a year; a day nobody knows stands in no way', () => {
  const due = (dueDay: number | null, dueMonth: number | null = null, cadence = 'monthly') => ({ cadence, dueDay, dueMonth });
  expect([dueTogether(due(1), due(8)), dueTogether(due(1), due(9)), dueTogether(due(1), due(28)), dueTogether(due(1), due(20)), dueTogether(due(null), due(20))]).toEqual([true, false, true, false, true]);
  const y = (d: number, m: number | null) => due(d, m, 'yearly'), q = (d: number, m: number) => due(d, m, 'quarterly');
  expect([dueTogether(y(30, 12), y(2, 1)), dueTogether(y(1, 3), y(1, 4)), dueTogether(y(1, 3), y(1, null)), dueTogether(q(1, 1), q(3, 10)), dueTogether(q(1, 1), q(1, 2))]).toEqual([true, false, true, true, false]);
});
