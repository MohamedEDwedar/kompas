import { eq } from 'drizzle-orm';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { alerts, categories, commitments, shareMembers, shareSplits } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor, type Cycle } from '@/engine/cycle';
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

// Clarity C8, 3b point 6 with G-2 and H-3: a shared cost whose contract is over. It never stops by itself without a debit that was linked to it, a monthly one only
// after two missed bills, a yearly one not before its next bill's days have passed; the owner is told, and asked when it is paid after all. "Me" is a (Sam), b is Sara.
const at = (d: string) => new Date(`${d}T10:00:00Z`);
beforeEach(() => { jest.useFakeTimers({ now: at('2027-06-30'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });
type Two = Awaited<ReturnType<typeof twoPhones>>;
type Contract = Two & { id: number };
const { insurance, groceries } = CATEGORY_KEY;
const OCT = cycleFor(24, at('2026-10-04')), NOV = cycleFor(24, at('2026-11-04')), BILL = 12000;
const sync = (t: Two, d: string) => syncBoth(t.a, t.b, t.carrier, at(d));
const quantities = (p: Phone, c: Cycle) => on(p, async () => cycleQuantities(await loadCycleInputs(p.db, c)));
const balance = async (p: Phone, d: string) => (await on(p, () => loadBalance(p.db, at(d))))!.balanceCents;

/** My cost of € 120, shared since 24 September, Sara has 30 percent; its contract ends on `endDate`. `paid`: its debits. `seen`: the last day the bank has shown. */
async function contract(o: { endDate: string; paid: string[]; seen: string; yearly?: boolean }): Promise<Contract> {
  const t = await twoPhones();
  const terms = o.yearly ? { cadence: 'yearly' as const, dueDay: 1, dueMonth: 5 } : { cadence: 'monthly' as const, dueDay: 1 };
  const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, insurance)))[0].id;
  const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Policy', amountCents: BILL, ...terms, categoryId, endDate: o.endDate, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id }, true, { split: { mode: 'custom', percents: { [t.A]: 70, [t.B]: 30 } } }, at('2026-09-24')));
  for (const day of o.paid) await pay({ ...t, id }, day);
  await bankRow(t.a, { day: o.seen, cents: -100, category: groceries });
  await sync(t, '2026-10-04');
  return { ...t, id };
}
const HERS = 3600;
const pay = (t: Contract, day: string) => bankRow(t.a, { day, cents: -BILL, category: insurance, commitmentId: t.id });
/** The step after a sync on my phone; the windows as Sara's phone has them then: the day each ended, null while it is shared. */
async function run(t: Two, d: string): Promise<(string | null)[]> {
  await on(t.a, () => settleStep(t.a.db, at(d)));
  return there(t, d);
}
async function there(t: Two, d: string): Promise<(string | null)[]> { await sync(t, d); return (await t.b.db.select({ until: shareSplits.until }).from(shareSplits)).map((s) => s.until); }
/** What my Inbox says: the kind, the two lines, and whether it is still open. */
const inbox = async (p: Phone) => (await p.db.select().from(alerts).orderBy(alerts.id)).map((a) => { const c = alertCopy(a.kind as AlertKind, JSON.parse(a.payloadJson), 'en'); return [a.kind, c.title, c.body, a.acknowledgedAt == null]; });
async function answer(t: Two, yes: boolean, d: string): Promise<void> {
  const [q] = (await t.a.db.select().from(alerts)).filter((a) => a.acknowledgedAt == null && a.kind !== 'share_ended');
  await on(t.a, () => answerQuestion(t.a.db, q.id, yes, at(d)));
}
const ENDED = ['share_ended', 'Policy is no longer shared', 'It was not paid for two months.', true];
const ASKED = ['share_end_question', 'Has Policy ended?', 'It is still shared.', true];

describe('it was paid, and then no more', () => {
  test('two bills in a row without a debit: shared no longer, from the first of them, and the owner reads it once', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2026-12-20' });
    expect(await run(t, '2026-11-20')).toEqual([null]); // one bill says nothing
    expect(await run(t, '2026-12-08')).toEqual([null]); // a debit may be a week late
    expect(await balance(t.b, '2026-12-08')).toBe(-3 * HERS);
    expect(await inbox(t.a)).toEqual([]);
    expect(await run(t, '2026-12-09')).toEqual(['2026-11-01']);
    expect([await balance(t.a, '2026-12-09'), await balance(t.b, '2026-12-09')]).toEqual([HERS, -HERS]); // October's
    expect([(await quantities(t.b, OCT)).fixedDueCents, (await quantities(t.b, NOV)).fixedDueCents]).toEqual([HERS, 0]);
    expect(await run(t, '2026-12-10')).toEqual(['2026-11-01']);
    expect([await inbox(t.a), await inbox(t.b)]).toEqual([[ENDED], []]);
  });

  // I-1: a bank whose consent ran out, or statements read once in two months: the debits of both bills arrive together, and nothing has linked them to the cost yet.
  test('the debits of two months in one sync or import: linked before anything is looked at, so nothing ends', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2026-10-20' });
    const merchantKey = 'name:policy';
    await t.a.db.update(commitments).set({ merchantKey });
    for (const day of ['2026-11-01', '2026-12-01']) await bankRow(t.a, { day, cents: -BILL, category: insurance, merchantKey });
    await bankRow(t.a, { day: '2026-12-20', cents: -100, category: groceries });
    expect(await run(t, '2026-12-20')).toEqual([null]);
    expect(await balance(t.b, '2026-12-20')).toBe(-3 * HERS);
    expect(await inbox(t.a)).toEqual([]);
  });

  test('the step says when something ended or was asked: the sync refreshes the pages and the Inbox for it', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2026-12-20' });
    const step = (d: string) => on(t.a, () => settleStep(t.a.db, at(d)));
    expect(await step('2026-12-08')).toEqual({ linked: 0 });
    expect(await step('2026-12-09')).toEqual({ linked: 0, ended: 1, said: 1 });
    expect(await step('2026-12-10')).toEqual({ linked: 0 });
  });

  test('it runs on after its date: shared as long as the debits come', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01', '2026-10-31'], seen: '2027-02-20' });
    expect(await run(t, '2026-11-20')).toEqual([null]); // the bill of 1 November was paid a day early
    await pay(t, '2026-12-01');
    expect(await run(t, '2027-02-08')).toEqual([null]);
    expect(await run(t, '2027-02-09')).toEqual(['2027-01-01']);
    expect(await balance(t.b, '2027-02-09')).toBe(-3 * HERS); // October, November and December
  });

  test('a debit that failed and was tried again ten days later has paid its bill', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01', '2026-11-11'], seen: '2027-01-20' });
    expect(await run(t, '2026-12-20')).toEqual([null]);
    expect(await run(t, '2027-01-08')).toEqual([null]);
    expect(await run(t, '2027-01-09')).toEqual(['2026-12-01']);
    expect(await balance(t.b, '2027-01-09')).toBe(-2 * HERS);
  });

  test('a yearly one stays shared until the days of its next bill have passed, and Sara goes on setting aside for it', async () => {
    const t = await contract({ endDate: '2026-10-10', paid: ['2026-05-01'], seen: '2027-05-30', yearly: true });
    expect(await run(t, '2026-10-25')).toEqual([null]);
    expect((await quantities(t.b, NOV)).setAsideCents).toBe(300);
    expect(await run(t, '2027-05-15')).toEqual([null]);
    expect(await balance(t.b, '2027-05-15')).toBe(-HERS);
    expect(await run(t, '2027-05-16')).toEqual([]); // it never fell due while it was shared: gone without a trace
    expect(await balance(t.b, '2027-05-16')).toBe(0);
    expect(await inbox(t.a)).toEqual([['share_ended', 'Policy is no longer shared', 'It was not paid when it was due.', true]]);
  });

  test('a cost without an end date goes on, and one that Sara pays is hers to end', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2026-12-20' });
    await t.a.db.update(commitments).set({ endDate: null });
    expect(await run(t, '2026-12-20')).toEqual([null]);
    await t.a.db.update(commitments).set({ endDate: '2026-10-31' });
    await t.a.db.update(shareSplits).set({ payerId: (await t.a.db.select().from(shareMembers).where(eq(shareMembers.id, t.B)))[0].id });
    expect(await run(t, '2026-12-20')).toEqual([null]);
    expect(await inbox(t.a)).toEqual([]);
  });
});

describe('it is paid after all', () => {
  /** Ended from 1 November; then a debit on 3 January. */
  async function again(): Promise<Contract> {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2026-12-20' });
    await run(t, '2026-12-09');
    await pay(t, '2027-01-03');
    expect(await run(t, '2027-01-10')).toEqual(['2026-11-01']); // never by itself
    expect((await inbox(t.a))[1]).toEqual(['share_again_question', 'Policy was paid again on 3 Jan', 'Share it again, from that bill on?', true]);
    return t;
  }

  test('Yes: shared from that bill on and not from today, divided as it was; pressed twice it is one', async () => {
    const t = await again();
    const [q] = (await t.a.db.select().from(alerts)).filter((a) => a.kind === 'share_again_question');
    await Promise.all([1, 2].map(() => on(t.a, () => answerQuestion(t.a.db, q.id, true, at('2027-01-10')))));
    expect(await there(t, '2027-01-10')).toEqual(['2026-11-01', null]);
    expect((await t.b.db.select().from(shareSplits))[1]).toMatchObject({ since: '2027-01-01', amountCents: BILL, mode: 'custom', cadence: 'monthly', dueDay: 1 });
    expect([await balance(t.a, '2027-01-10'), await balance(t.b, '2027-01-10')]).toEqual([2 * HERS, -2 * HERS]); // October and January
    expect((await inbox(t.a))[1][3]).toBe(false);
  });

  test('No: it stays mine, and the next debit does not ask again', async () => {
    const t = await again();
    await answer(t, false, '2027-01-10');
    await pay(t, '2027-02-01');
    expect(await run(t, '2027-02-10')).toEqual(['2026-11-01']);
    expect((await inbox(t.a)).map((r) => [r[0], r[3]])).toEqual([['share_ended', true], ['share_again_question', false]]);
  });

  test('shared again on its own page: the question goes', async () => {
    const t = await again();
    await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id: t.id }, true, {}, at('2027-01-10')));
    expect(await run(t, '2027-01-11')).toEqual(['2026-11-01', null]);
    expect((await inbox(t.a))[1][3]).toBe(false);
  });

  // I-5: paid from an account that Kompas does not know. The bank cannot tell this from a contract that is over; the owner can, and says so with the switch.
  test('shared again by its own switch, without a debit: from the day it ended, divided as it was, and the app ends it no more', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2027-02-20' });
    expect(await run(t, '2026-12-09')).toEqual(['2026-11-01']);
    await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id: t.id }, true, {}, at('2026-12-10')));
    expect(await there(t, '2026-12-10')).toEqual(['2026-11-01', null]);
    expect((await t.b.db.select().from(shareSplits))[1]).toMatchObject({ since: '2026-11-01', mode: 'custom', percentsJson: JSON.stringify({ [t.A]: 70, [t.B]: 30 }) });
    expect([await balance(t.a, '2026-12-10'), await balance(t.b, '2026-12-10')]).toEqual([3 * HERS, -3 * HERS]); // October, November and December
    expect(await run(t, '2027-02-09')).toEqual(['2026-11-01', null]);
    expect((await inbox(t.a)).map((r) => r[0])).toEqual(['share_ended']);
  });

  test('the owner may divide it anew then', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2027-02-20' });
    await run(t, '2026-12-09');
    await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id: t.id }, true, { split: { mode: 'equal' } }, at('2026-12-10')));
    await there(t, '2026-12-10');
    expect(await balance(t.b, '2026-12-10')).toBe(-HERS - 2 * (BILL / 2));
  });

  test('a policy that was renewed and debited late: from its bill of May', async () => {
    const t = await contract({ endDate: '2026-12-31', paid: ['2026-05-01'], seen: '2027-05-30', yearly: true });
    expect(await run(t, '2027-05-16')).toEqual([]);
    await pay(t, '2027-05-20');
    await run(t, '2027-05-21');
    await answer(t, true, '2027-05-21');
    expect(await there(t, '2027-05-21')).toEqual([null]);
    expect([await balance(t.a, '2027-05-21'), await balance(t.b, '2027-05-21')]).toEqual([HERS, -HERS]);
  });
});

describe('the app cannot know: it asks, once, and ends nothing by itself', () => {
  test('no debit was ever linked: asked on the day after its last one', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: [], seen: '2027-02-20' });
    expect(await run(t, '2026-10-31')).toEqual([null]);
    expect(await inbox(t.a)).toEqual([]);
    expect(await run(t, '2026-11-01')).toEqual([null]);
    expect(await inbox(t.a)).toEqual([ASKED]);
    expect(await run(t, '2027-02-20')).toEqual([null]);
    expect(await inbox(t.a)).toEqual([ASKED]);
  });

  test('"Stop sharing": from the first bill after its last day, so nobody owes a part of a bill that never came', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: [], seen: '2026-12-20' });
    await run(t, '2026-11-01');
    await answer(t, true, '2026-12-05');
    expect(await there(t, '2026-12-05')).toEqual(['2026-11-01']);
    expect([await balance(t.a, '2026-12-05'), await balance(t.b, '2026-12-05')]).toEqual([HERS, -HERS]);
    expect((await inbox(t.a)).map((r) => r[3])).toEqual([false]);
  });

  test('"Stop sharing" of a yearly one before its next bill: Sara sets nothing aside for it any more', async () => {
    const t = await contract({ endDate: '2026-10-10', paid: [], seen: '2026-11-20', yearly: true });
    await run(t, '2026-10-11');
    expect((await quantities(t.b, NOV)).setAsideCents).toBe(300);
    await answer(t, true, '2026-10-12');
    expect(await there(t, '2026-10-12')).toEqual([]);
    expect((await quantities(t.b, NOV)).setAsideCents).toBe(0);
  });

  test('"Keep": it goes on, and is not asked about again until its end date is another one', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: [], seen: '2027-04-20' });
    await run(t, '2026-11-01');
    await answer(t, false, '2026-11-02');
    expect(await run(t, '2027-02-20')).toEqual([null]);
    expect((await inbox(t.a)).map((r) => [r[0], r[3]])).toEqual([['share_end_question', false]]);
    await t.a.db.update(commitments).set({ endDate: '2027-03-31' });
    expect(await run(t, '2027-04-01')).toEqual([null]);
    expect((await inbox(t.a)).map((r) => r[3])).toEqual([false, true]);
  });

  test('its account shows nothing any more: a bank that is a little behind is waited for, then it is asked', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2026-11-06' });
    expect(await run(t, '2027-01-08')).toEqual([null]);
    expect(await inbox(t.a)).toEqual([]);
    expect(await run(t, '2027-01-09')).toEqual([null]); // a month after both bills had passed
    expect(await inbox(t.a)).toEqual([ASKED]);
    await answer(t, false, '2027-01-10');
    await bankRow(t.a, { day: '2027-01-20', cents: -100, category: groceries }); // connected again: the owner has said that it goes on
    expect(await run(t, '2027-01-21')).toEqual([null]);
  });

  test('it was paid after all, and then its account shows nothing again: it is asked again', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: ['2026-10-01'], seen: '2026-11-06' });
    await run(t, '2027-01-09');
    await pay(t, '2027-01-12');
    expect(await run(t, '2027-01-13')).toEqual([null]);
    expect((await inbox(t.a)).map((r) => r[3])).toEqual([false]);
    expect(await run(t, '2027-04-20')).toEqual([null]);
    expect((await inbox(t.a)).map((r) => [r[0], r[3]])).toEqual([['share_end_question', false], ['share_end_question', true]]);
  });

  test('the question goes when its cost is shared no longer, and with the household', async () => {
    const t = await contract({ endDate: '2026-10-31', paid: [], seen: '2026-12-20' });
    await run(t, '2026-11-01');
    await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id: t.id }, false, {}, at('2026-11-02')));
    await run(t, '2026-11-02');
    expect((await inbox(t.a)).map((r) => r[3])).toEqual([false]);

    const u = await contract({ endDate: '2026-10-31', paid: [], seen: '2026-12-20' });
    await run(u, '2026-11-01');
    await on(u.a, () => leaveHousehold(u.a.db, at('2026-11-02')));
    expect((await inbox(u.a)).map((r) => r[3])).toEqual([false]);
    expect(await on(u.a, () => isShared(u.a.db, { kind: 'commitment', id: u.id }))).toBe(false);
  });
});
