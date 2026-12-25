import { eq } from 'drizzle-orm';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { moneyTotals } from '@/data/repos/money';
import { linkRecurringTransactions } from '@/data/repos/planWrite';
import { paymentsInPlan } from '@/data/repos/settleRows';
import { setSetting } from '@/data/repos/settings';
import { listSettlements, recordSettlement, setSplit } from '@/data/repos/split';
import { categories, commitments, incomeSources, transactions } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor, type Cycle } from '@/engine/cycle';
import type { ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { detectRecurringCandidates } from '@/services/sync/steps/detectRecurring';
import { loadToday } from '@/hooks/useToday';
import { loadBalance } from '../settle';
import { keepInPlan, settlesUp, settleStep } from '../settleUp';
import { canShare, setShared } from '../shareTarget';
import { bankRow, on, syncBoth, twoPhones, type Phone } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, 3b point 5: what members pay each other every month, and the plan. "Me" is a (Sam), b is Sara.
const at = (d: string) => new Date(`${d}T10:00:00Z`);
beforeEach(() => { jest.useFakeTimers({ now: at('2026-12-31'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });
const account = (iban: string, name: string) => ({ counterpartyIban: iban, counterpartyName: name, displayName: name, merchantKey: `iban:${iban}` });
const SARA = account('NL00TEST0000000011', 'S. Example'), SAM = account('NL00TEST0000000099', 'Sam'), JOB = account('NL00TEST0000000055', 'Example B.V.');
const { income, housing } = CATEGORY_KEY;
type Two = Awaited<ReturnType<typeof twoPhones>>;
const sync = (t: Two, d: string) => syncBoth(t.a, t.b, t.carrier, at(d));
const OCT = cycleFor(24, at('2026-10-04'));
const MONTHS = ['2026-07-02', '2026-08-02', '2026-09-02', '2026-10-02'];
const quantities = (p: Phone, c: Cycle) => on(p, async () => cycleQuantities(await loadCycleInputs(p.db, c)));
const moneyIn = (p: Phone, c: Cycle) => on(p, async () => { const w = { start: c.start, end: c.end, days: 30 }; return (await moneyTotals(p.db, { window: w, compare: w } as ResolvedPeriod)).now.inCents; });
const proposals = async (t: Two, d: string) => (await on(t.a, () => loadBalance(t.a.db, at(d))))!.proposals;
const balance = async (p: Phone, d: string) => (await on(p, () => loadBalance(p.db, at(d))))!.balanceCents;
const detect = (p: Phone, d: string) => on(p, () => detectRecurringCandidates(p.db, at(d)));
const sources = async (p: Phone) => (await p.db.select().from(incomeSources)).map((s) => s.label).sort();

async function cost(p: Phone, o: Partial<typeof commitments.$inferInsert> & { key?: string } = {}): Promise<number> {
  const { key = housing, ...rest } = o;
  const categoryId = (await p.db.select().from(categories).where(eq(categories.key, key)))[0].id;
  return (await p.db.insert(commitments).values({ label: 'Rent', amountCents: 100000, cadence: 'monthly', dueDay: 1, categoryId, confirmed: 1, active: 1, ...rest }).returning({ id: commitments.id }))[0].id;
}
const share = (p: Phone, id: number, o: Partial<Parameters<typeof setSplit>[1]> = {}, d = '2026-09-25') =>
  on(p, () => setSplit(p.db, { kind: 'commitment', attachedId: id, label: 'Rent', amountCents: 100000, payerId: p.memberId!, mode: 'equal', since: '2026-09-24', cadence: 'monthly', dueDay: 1, categoryKey: housing, ...o }, at(d)));
/** I pay the rent of € 1.000 on the 1st and Sara owes half of it; she sends € 500 on the 2nd, for months already. */
async function rent(): Promise<Two & { cost: number; credits: number[] }> {
  const t = await twoPhones();
  for (const p of [t.a, t.b]) await setSetting(p.db, 'payday', 24); // the owner's own: a first income found does not become the main one
  const id = await cost(t.a);
  await share(t.a, id);
  await bankRow(t.a, { day: '2026-10-01', cents: -100000, category: housing, commitmentId: id });
  const credits = [];
  for (const day of MONTHS) credits.push(await bankRow(t.a, { day, cents: 50000, category: income, ...SARA }));
  await sync(t, '2026-10-04');
  return { ...t, cost: id, credits };
}
const confirm = async (t: Two, d: string) => { const [p] = await proposals(t, d); return on(t.a, () => recordSettlement(t.a.db, { fromId: p.memberId, toId: t.A, amountCents: p.amountCents, day: p.day, transactionId: p.transactionId }, at(d))); };

describe('what Sara sends every month', () => {
  test('from an account I confirmed as hers it is never found as income; the salary beside it is', async () => {
    const t = await rent();
    for (const day of ['2026-07-24', '2026-08-24', '2026-09-24']) await bankRow(t.a, { day, cents: 300000, category: income, ...JOB });
    await confirm(t, '2026-10-04');
    await detect(t.a, '2026-10-03');
    expect(await sources(t.a)).toEqual(['Example B.V.']);
    expect(await on(t.a, () => paymentsInPlan(t.a.db))).toEqual([]);
  });

  test('a payment service has no account of hers: the rows that are settle-ups are left out', async () => {
    const t = await twoPhones();
    for (const day of MONTHS) {
      const id = await bankRow(t.a, { day, cents: 50000, category: null, merchantKey: 'name:PAYREQUEST', displayName: 'Payrequest' });
      await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 50000, day, transactionId: id }, at(day)));
    }
    await detect(t.a, '2026-10-03');
    expect(await sources(t.a)).toEqual([]);
  });

  /** Found before there was a household, and linked, as a first import does it. */
  async function found() {
    const t = await rent();
    await detect(t.a, '2026-10-02');
    expect(await sources(t.a)).toEqual(['S. Example']);
    await t.a.db.update(incomeSources).set({ isPrimary: 0 });
    const [{ id }] = await t.a.db.select({ id: incomeSources.id }).from(incomeSources);
    return { ...t, source: id };
  }

  test('found as income before that: the app asks whose it is all the same, and then says that it is in the plan', async () => {
    const t = await found();
    expect((await t.a.db.select().from(transactions).where(eq(transactions.incomeSourceId, t.source)))).toHaveLength(4);
    expect(await on(t.a, () => settleStep(t.a.db, at('2026-10-04')))).toMatchObject({ linked: 0 }); // never by itself
    expect(await proposals(t, '2026-10-04')).toMatchObject([{ memberId: t.B, amountCents: 50000, transactionId: t.credits[3] }]);
    await confirm(t, '2026-10-04');
    expect(await balance(t.a, '2026-10-04')).toBe(0);
    expect(await on(t.a, () => paymentsInPlan(t.a.db))).toEqual([{ kind: 'income', id: t.source, label: 'S. Example', amountCents: 50000, cadence: 'monthly', members: [{ id: t.B, name: 'Sara' }] }]);
    const q = await quantities(t.a, OCT);
    expect([q.incomeExpectedCents, q.incomeReceivedCents, q.safeCents]).toEqual([0, 0, -50000]); // not counted on until the owner has answered (G-4): my half of the rent is all there is
    const today = () => on(t.a, () => loadToday(t.a.db, { now: at('2026-10-04'), lang: 'en', demo: false, state: null }));
    expect((await today()).banners.map((b) => b.route)).toContain('/plan/shared');
    expect((await today()).explain!.asked).toEqual([{ name: 'Sara', cents: 50000 }]);
    await on(t.a, () => keepInPlan(t.a.db, { kind: 'income', id: t.source }));
    expect((await today()).explain!.asked).toBeUndefined();
  });

  test('the main income is never asked about: whoever lives on what Sara sends has it in Left to spend, and nothing takes it out of the plan', async () => {
    const t = await found();
    await confirm(t, '2026-10-04');
    await t.a.db.update(incomeSources).set({ isPrimary: 1 });
    expect(await on(t.a, () => paymentsInPlan(t.a.db))).toEqual([]);
    expect((await quantities(t.a, OCT)).incomeExpectedCents).toBe(50000);
    expect(await on(t.a, () => settlesUp(t.a.db, { kind: 'income', id: t.source }, at('2026-10-04')))).toBe(false);
  });

  test('"It settles up": out of the plan for good, the 500 is in no figure, and next month\'s is offered as any other', async () => {
    const t = await found();
    await confirm(t, '2026-10-04');
    expect(await on(t.a, () => settlesUp(t.a.db, { kind: 'income', id: t.source }, at('2026-10-04')))).toBe(true);
    expect(await sources(t.a)).toEqual([]);
    const q = await quantities(t.a, OCT);
    expect([q.incomeExpectedCents, q.incomeReceivedCents, q.safeCents, await moneyIn(t.a, OCT)]).toEqual([0, 0, -50000, 0]);
    await detect(t.a, '2026-10-20');
    expect(await sources(t.a)).toEqual([]);
    const next = await bankRow(t.a, { day: '2026-11-02', cents: 50000, category: income, ...SARA });
    expect(await proposals(t, '2026-11-02')).toMatchObject([{ memberId: t.B, transactionId: next }]);
    expect(await on(t.a, () => settlesUp(t.a.db, { kind: 'income', id: t.source }, at('2026-10-04')))).toBe(false); // gone already
  });

  test('"Keep": not asked again, detection goes on with it, and what comes in from now on is no settle-up', async () => {
    const t = await found();
    await confirm(t, '2026-10-04');
    await on(t.a, () => keepInPlan(t.a.db, { kind: 'income', id: t.source }));
    expect(await on(t.a, () => paymentsInPlan(t.a.db))).toEqual([]);
    expect((await quantities(t.a, OCT)).incomeExpectedCents).toBe(50000);
    await bankRow(t.a, { day: '2026-11-02', cents: 50000, category: income, ...SARA });
    await on(t.a, () => linkRecurringTransactions(t.a.db));
    await detect(t.a, '2026-11-02');
    expect((await t.a.db.select().from(incomeSources))[0].lastSeen).toBe('2026-11-02');
    expect(await proposals(t, '2026-11-02')).toEqual([]);
  });

  test('a salary or a payment of a firm that is exactly what she owes is not offered', async () => {
    const t = await rent();
    await t.a.db.delete(transactions).where(eq(transactions.merchantKey, SARA.merchantKey));
    const source = async (isPrimary: number, who: typeof JOB) => (await t.a.db.insert(incomeSources).values({ label: who.displayName, amountCents: 50000, cadence: 'monthly', isPrimary, confirmed: 1, active: 1, merchantKey: who.merchantKey }).returning({ id: incomeSources.id }))[0].id;
    const PERSON = account('NL00TEST0000000066', 'P. Example');
    await bankRow(t.a, { day: '2026-10-02', cents: 50000, category: income, ...PERSON, incomeSourceId: await source(1, PERSON) });
    await bankRow(t.a, { day: '2026-10-02', cents: 50000, category: income, ...JOB, incomeSourceId: await source(0, JOB) });
    expect(await proposals(t, '2026-10-04')).toEqual([]);
  });
});

describe('what Sara\'s phone made of the same money', () => {
  /** Her transfers to me were found there as a fixed cost. */
  async function hers() {
    const t = await rent();
    const debits: number[] = [];
    for (const day of MONTHS) debits.push(await bankRow(t.b, { day, cents: -50000, category: housing, ...SAM }));
    await detect(t.b, '2026-10-02');
    const [{ id }] = await t.b.db.select({ id: commitments.id }).from(commitments);
    expect((await quantities(t.b, OCT)).fixedDueCents).toBe(100000); // her half of the rent, and the transfer that pays it
    return { ...t, debits, transfer: id };
  }

  test('once I recorded her payment she is told that it is in her plan; "It settles up": her half counts once, on every page', async () => {
    const t = await hers();
    expect(await on(t.b, () => paymentsInPlan(t.b.db))).toEqual([]);
    await confirm(t, '2026-10-04');
    await sync(t, '2026-10-04');
    expect(await on(t.b, () => settleStep(t.b.db, at('2026-10-04')))).toEqual({ linked: 0 }); // the debit belongs to that cost
    expect(await on(t.b, () => paymentsInPlan(t.b.db))).toMatchObject([{ kind: 'commitment', id: t.transfer, amountCents: 50000, members: [{ id: t.A, name: 'Sam' }] }]);
    expect(await on(t.b, () => settlesUp(t.b.db, { kind: 'commitment', id: t.transfer }, at('2026-10-04')))).toBe(true);
    expect((await listSettlements(t.b.db)).map((s) => s.transactionId)).toEqual([t.debits[3]]);
    expect((await quantities(t.b, OCT)).fixedDueCents).toBe(50000);
    await detect(t.b, '2026-10-20');
    expect(await t.b.db.select().from(commitments)).toEqual([]);
    expect([await balance(t.a, '2026-10-04'), await balance(t.b, '2026-10-04')]).toEqual([0, 0]);
  });

  // I-6: a payment between members settles what one owes: shared as a cost, she would be owed a part of what she owed.
  test('its Shared switch is not there, also after "Keep"', async () => {
    const t = await hers();
    await confirm(t, '2026-10-04');
    await sync(t, '2026-10-04');
    const cost = { kind: 'commitment' as const, id: t.transfer };
    expect(await on(t.b, () => canShare(t.b.db, cost))).toBe('settle-up');
    await expect(on(t.b, () => setShared(t.b.db, cost, true, {}, at('2026-10-04')))).rejects.toThrow('settle-up');
    await on(t.b, () => keepInPlan(t.b.db, cost));
    expect(await on(t.b, () => canShare(t.b.db, cost))).toBe('settle-up');
  });

  test('a firm that debits that amount on that day is not her payment to me; what she keeps is not asked again', async () => {
    const t = await rent();
    const id = await cost(t.b, { label: 'Lease', amountCents: 50000, dueDay: 2, merchantKey: JOB.merchantKey });
    await bankRow(t.b, { day: '2026-10-02', cents: -50000, category: housing, ...JOB, commitmentId: id });
    await confirm(t, '2026-10-04');
    await sync(t, '2026-10-04');
    expect(await on(t.b, () => paymentsInPlan(t.b.db))).toEqual([]);
    const person = await cost(t.b, { label: 'Sam', amountCents: 50000, dueDay: 2, merchantKey: SAM.merchantKey });
    await bankRow(t.b, { day: '2026-10-02', cents: -50000, category: housing, ...SAM, commitmentId: person });
    expect(await on(t.b, () => paymentsInPlan(t.b.db))).toMatchObject([{ kind: 'commitment', id: person }]);
    await on(t.b, () => keepInPlan(t.b.db, { kind: 'commitment', id: person }));
    expect(await on(t.b, () => paymentsInPlan(t.b.db))).toEqual([]);
  });
});
