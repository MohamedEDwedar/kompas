import { eq } from 'drizzle-orm';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { moneyTotals } from '@/data/repos/money';
import { relinkSharedPurchases } from '@/data/repos/purchases';
import { setSetting } from '@/data/repos/settings';
import { paymentsInPlan } from '@/data/repos/settleRows';
import { listSettlements, recordSettlement } from '@/data/repos/split';
import { setJoint } from '@/data/repos/joint';
import { listTransactionsLite } from '@/data/repos/transactions';
import { accounts, alerts, categories, commitments, incomeSources, purchases, receipts, shareSettlements, shareSplits, transactions } from '@/data/schema';
import { cycleFor } from '@/engine/cycle';
import type { ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { answerQuestion } from '@/services/alerts/answers';
import { alertCopy } from '@/services/alerts/copy';
import type { AlertKind } from '@/services/alerts/types';
import { beforeJoint, leaveBefore, takeBackBefore } from '../joint';
import { loadBalance } from '../settle';
import { settlementsFor, settleStep } from '../settleUp';
import { canShare, isShared, setShared, type ShareTarget } from '../shareTarget';
import { bankRow, JOINT, jointAccount, on, syncBoth, twoPhones, type Phone } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// The joint account (C8, J-2): what is paid from it is nobody's debt, and what goes onto it settles nothing between us. "Me" is a (Sam), b is Sara; the account is on both
// phones. Worked out by hand on both of them.
const at = (d: string) => new Date(`${d}T10:00:00Z`);
beforeEach(() => { jest.useFakeTimers({ now: at('2027-06-30'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });
type Two = Awaited<ReturnType<typeof twoPhones>>;
type Row = Partial<typeof transactions.$inferInsert> & { category?: string | null };
const { groceries, housing, cash, transfer, other } = CATEGORY_KEY;
const OCT = cycleFor(24, at('2026-10-04'));
const RENT = 99000, HALF = RENT / 2;
const account = (iban: string, name: string) => ({ counterpartyIban: iban, counterpartyName: name, merchantKey: `iban:${iban}` });
const SARA = account('NL00TEST0000000011', 'S. Example'), SAM = account('NL00TEST0000000099', 'Sam');
const tx = (id: number): ShareTarget => ({ kind: 'transaction', id }), bill = (id: number): ShareTarget => ({ kind: 'commitment', id });
const row = (p: Phone, day: string, cents: number, { category = groceries, ...o }: Row = {}) => bankRow(p, { day, cents, category, ...o });
const share = (p: Phone, t: ShareTarget, d: string, to = true) => on(p, () => setShared(p.db, t, to, {}, at(d)));
const may = (p: Phone, t: ShareTarget) => on(p, () => canShare(p.db, t));
const step = (p: Phone, d: string, byItself?: boolean) => on(p, () => settleStep(p.db, at(d), byItself));
const sync = (t: Two, d: string) => syncBoth(t.a, t.b, t.carrier, at(d));
const owed = async (t: Two, d: string) => Promise.all([t.a, t.b].map(async (p) => (await on(p, () => loadBalance(p.db, at(d))))!.balanceCents));
const proposals = async (p: Phone, d: string) => (await on(p, () => loadBalance(p.db, at(d))))!.proposals;
const spent = (p: Phone) => on(p, async () => (await loadCycleInputs(p.db, OCT)).variableSpentCents);
const out = (p: Phone) => on(p, async () => { const w = { start: OCT.start, end: OCT.end, days: 30 }; return (await moneyTotals(p.db, { window: w, compare: w } as ResolvedPeriod)).now.outCents; });
const inbox = async (p: Phone) => (await p.db.select().from(alerts).orderBy(alerts.id)).map((a) => { const c = alertCopy(a.kind as AlertKind, JSON.parse(a.payloadJson), 'en'); return [a.kind, c.title, c.body]; });
const windows = async (p: Phone) => (await p.db.select().from(shareSplits).where(eq(shareSplits.kind, 'commitment'))).map((s) => [s.since, s.until]);
async function cost(p: Phone, o: Partial<typeof commitments.$inferInsert> & { key?: string } = {}): Promise<number> {
  const { key = housing, ...rest } = o;
  const categoryId = (await p.db.select().from(categories).where(eq(categories.key, key)))[0].id;
  return (await p.db.insert(commitments).values({ label: 'Rent', amountCents: RENT, cadence: 'monthly', dueDay: 1, categoryId, confirmed: 1, active: 1, ...rest }).returning({ id: commitments.id }))[0].id;
}
/** Two phones with the joint account on both; marked on `since`, or not marked yet. */
async function home(since?: string): Promise<Two & { ja: number; jb: number }> {
  const t = await twoPhones();
  return { ...t, ja: await jointAccount(t.a, since), jb: await jointAccount(t.b, since) };
}

describe('the switch', () => {
  test('a payment from it has none, on neither phone: it says why', async () => {
    const t = await home('2026-10-01');
    const mine = await row(t.a, '2026-10-03', -10000, { accountId: t.ja }), hers = await row(t.b, '2026-10-03', -10000, { accountId: t.jb });
    expect([await may(t.a, tx(mine)), await may(t.b, tx(hers))]).toEqual(['joint', 'joint']);
    await expect(share(t.a, tx(mine), '2026-10-04')).rejects.toThrow('share: joint');
    expect(await may(t.a, tx(await row(t.a, '2026-10-03', -10000)))).toBe(true); // from my own account, as before
  });

  test('cash and the debit of a fixed cost from it as well; what is no payment says what it is', async () => {
    const t = await home('2026-10-01'), accountId = t.ja;
    const [own] = await t.a.db.select().from(accounts).orderBy(accounts.id).limit(1);
    const of = async (cents: number, o: Row) => may(t.a, tx(await row(t.a, '2026-10-03', cents, { accountId, ...o })));
    expect(await of(-5000, { category: cash, merchantKey: 'atm' })).toBe('joint');
    expect(await of(-RENT, { category: housing, commitmentId: await cost(t.a) })).toBe('joint');
    expect(await of(-5000, { category: transfer, counterpartyIban: own.iban, merchantKey: 'transfer:own' })).toBe('own-transfer');
    expect(await of(5000, {})).toBe('credit');
    expect(await of(-5000, { source: 'manual' })).toBe(true); // booked by the app (an order paid later): it hangs on the first account, whichever that is
  });

  test('a fixed cost: by the account that paid it last', async () => {
    const t = await home('2026-10-01');
    const id = await cost(t.a);
    expect(await may(t.a, bill(id))).toBe(true);
    await row(t.a, '2026-10-01', -RENT, { commitmentId: id });
    expect(await may(t.a, bill(id))).toBe(true);
    await row(t.a, '2026-11-01', -RENT, { commitmentId: id, accountId: t.ja });
    expect(await may(t.a, bill(id))).toBe('joint');
    await row(t.a, '2026-12-01', -RENT, { commitmentId: id });
    expect(await may(t.a, bill(id))).toBe(true);
    expect(await may(t.a, bill(await cost(t.a, { onJoint: 1 })))).toBe('joint'); // typed by hand, no debit yet
  });

  test('what I put on it every month cannot be shared: she would owe half of what we both put in (D-5)', async () => {
    const t = await home('2026-10-01');
    expect(await may(t.a, bill(await cost(t.a, { merchantKey: `iban:${JOINT}`, key: transfer })))).toBe('joint');
    const renamed = await cost(t.a, { merchantKey: 'name:OURS' });
    await row(t.a, '2026-10-25', -90000, { category: housing, commitmentId: renamed, counterpartyIban: JOINT });
    expect(await may(t.a, bill(renamed))).toBe('joint');
  });

  test('an account that nobody marked is an own one', async () => {
    const t = await home();
    const id = await row(t.a, '2026-10-03', -10000, { accountId: t.ja });
    expect(await may(t.a, tx(id))).toBe(true);
    await share(t.a, tx(id), '2026-10-04');
    await sync(t, '2026-10-04');
    expect(await owed(t, '2026-10-04')).toEqual([5000, -5000]);
  });
});

describe('Sara puts 700 on it, and owes me 50', () => {
  const put = (t: Two & { ja: number }, day: string, cents: number) => row(t.a, day, cents, { accountId: t.ja, category: null, ...SARA });
  const owing = async (since?: string) => {
    const t = await home(since);
    await share(t.a, tx(await row(t.a, '2026-10-02', -10000)), '2026-10-02');
    await sync(t, '2026-10-02');
    return t;
  };
  const known = (t: Two) => setSetting(t.a.db, `share.settle.payer.${t.B}`, [{ iban: SARA.counterpartyIban, name: SARA.counterpartyName, by: ['x'] }]);

  test('it is never offered as her payment, of whatever amount; the same to my own account is', async () => {
    const t = await owing('2026-10-01');
    const exact = await put(t, '2026-10-05', 5000);
    expect(await proposals(t.a, '2026-10-06')).toEqual([]);
    await known(t);
    await put(t, '2026-10-06', 70000);
    expect(await proposals(t.a, '2026-10-06')).toEqual([]);
    expect(await step(t.a, '2026-10-06', true)).toEqual({ linked: 0 }); // nor recorded by itself
    expect(await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-05', transactionId: exact }, at('2026-10-06')))).toBeNull();
    expect(await owed(t, '2026-10-06')).toEqual([5000, -5000]);
    const mine = await row(t.a, '2026-10-07', 5000, { category: null, ...SARA });
    expect(await proposals(t.a, '2026-10-07')).toMatchObject([{ memberId: t.B, amountCents: 5000, transactionId: mine }]);
  });

  test('a settle-up that I write down by hand does not take the money on it for hers', async () => {
    const t = await owing('2026-10-01');
    await put(t, '2026-10-05', 5000);
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-05' }, at('2026-10-05')));
    expect(await step(t.a, '2026-10-05')).toEqual({ linked: 0 });
    expect(await listSettlements(t.a.db)).toMatchObject([{ transactionId: null }]);
  });

  test('nor is a payment from it to me found as hers, on her phone', async () => {
    const t = await owing('2026-10-01');
    const debit = await row(t.b, '2026-10-05', -5000, { accountId: t.jb, category: other, ...SAM });
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-05' }, at('2026-10-05')));
    await sync(t, '2026-10-05');
    expect(await step(t.b, '2026-10-05')).toEqual({ linked: 0 });
    expect(await on(t.b, () => settlementsFor(t.b.db, debit))).toEqual([]);
  });

  test('every month, found as an income: it stays in the plan and nothing is asked, also when her account is known', async () => {
    const t = await owing('2026-10-01');
    await known(t);
    const [{ id }] = await t.a.db.insert(incomeSources).values({ label: 'S. Example', amountCents: 70000, cadence: 'monthly', dayOfMonth: 25, confirmed: 1, active: 1, merchantKey: SARA.merchantKey }).returning({ id: incomeSources.id });
    for (const day of ['2026-08-25', '2026-09-25']) await row(t.a, day, 70000, { accountId: t.ja, category: null, incomeSourceId: id, ...SARA });
    expect(await paymentsInPlan(t.a.db)).toEqual([]);
    expect((await loadCycleInputs(t.a.db, OCT)).incomes.map((i) => i.amountCents)).toEqual([70000]);
  });

  test('every month to my own account it is still asked about', async () => {
    const t = await owing('2026-10-01');
    await known(t);
    const [{ id }] = await t.a.db.insert(incomeSources).values({ label: 'S. Example', amountCents: 50000, cadence: 'monthly', dayOfMonth: 25, confirmed: 1, active: 1, merchantKey: SARA.merchantKey }).returning({ id: incomeSources.id });
    await row(t.a, '2026-09-25', 50000, { category: null, incomeSourceId: id, ...SARA });
    expect(await paymentsInPlan(t.a.db)).toMatchObject([{ kind: 'income', amountCents: 50000 }]);
    expect((await loadCycleInputs(t.a.db, OCT)).incomes).toEqual([]);
  });

  test('pocket money from it to her is a fixed cost like another, not a payment between us', async () => {
    const t = await owing('2026-10-01');
    await known(t);
    const id = await cost(t.a, { label: 'S. Example', amountCents: 20000, merchantKey: SARA.merchantKey });
    await row(t.a, '2026-10-01', -20000, { accountId: t.ja, category: other, commitmentId: id, ...SARA });
    expect(await paymentsInPlan(t.a.db)).toEqual([]);
    expect(await may(t.a, bill(id))).toBe('joint');
  });

  test('the search for regular payments sees what she puts on it, and not what she pays me', async () => {
    const t = await owing('2026-10-01');
    await known(t);
    await put(t, '2026-10-05', 70000);
    await row(t.a, '2026-10-06', 5000, { category: null, ...SARA });
    expect((await listTransactionsLite(t.a.db)).filter((r) => r.amountCents > 0).map((r) => r.amountCents)).toEqual([70000]);
  });
});

describe('what was shared and settled on it before it was marked (D-4)', () => {
  test('groceries of 100: no figure of mine is corrected any more, the debt stays until it is taken back', async () => {
    const t = await home();
    const id = await row(t.a, '2026-10-03', -10000, { accountId: t.ja });
    await share(t.a, tx(id), '2026-10-03');
    await sync(t, '2026-10-03');
    expect([await spent(t.a), await out(t.a), await spent(t.b)]).toEqual([5000, 5000, 5000]);
    await jointAccount(t.a, '2026-10-09');
    expect([await spent(t.a), await out(t.a), await owed(t, '2026-10-09')]).toEqual([10000, 10000, [5000, -5000]]);
    expect(await step(t.a, '2026-10-09')).toEqual({ linked: 0 }); // not by itself: the owner is asked
    expect([await on(t.a, () => isShared(t.a.db, tx(id))), await may(t.a, tx(id))]).toEqual([true, true]);
    expect(await on(t.a, () => beforeJoint(t.a.db, at('2026-10-09')))).toEqual({ payments: 1, settled: 0 });
    expect(await on(t.a, () => takeBackBefore(t.a.db, at('2026-10-09')))).toEqual({ payments: 1, settled: 0 });
    await sync(t, '2026-10-09');
    expect([await spent(t.a), await out(t.a), await spent(t.b), await owed(t, '2026-10-09')]).toEqual([10000, 10000, 0, [0, 0]]);
    expect([await on(t.a, () => takeBackBefore(t.a.db, at('2026-10-10'))), await may(t.a, tx(id))]).toEqual([{ payments: 0, settled: 0 }, 'joint']);
  });

  test('700 that she put on it was taken for a settle-up: taken back, she owes it again and it is not offered', async () => {
    const t = await home();
    await share(t.a, tx(await row(t.a, '2026-10-02', -140000)), '2026-10-02');
    await row(t.a, '2026-10-05', 70000, { accountId: t.ja, category: null, ...SARA });
    const [p] = await proposals(t.a, '2026-10-05');
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: p.amountCents, day: p.day, transactionId: p.transactionId }, at('2026-10-05')));
    await sync(t, '2026-10-05');
    expect(await owed(t, '2026-10-05')).toEqual([0, 0]);
    await jointAccount(t.a, '2026-10-09');
    expect(await on(t.a, () => beforeJoint(t.a.db, at('2026-10-09')))).toEqual({ payments: 0, settled: 1 });
    expect(await on(t.a, () => takeBackBefore(t.a.db, at('2026-10-09')))).toEqual({ payments: 0, settled: 1 });
    await sync(t, '2026-10-09');
    expect([await owed(t, '2026-10-09'), await proposals(t.a, '2026-10-09')]).toEqual([[70000, -70000], []]);
  });

  test('50 that came from it to me, before the account was in Kompas', async () => {
    const t = await twoPhones();
    await share(t.a, tx(await row(t.a, '2026-10-02', -10000)), '2026-10-02');
    const credit = await row(t.a, '2026-10-05', 5000, { category: null, ...account(JOINT, 'S. Example en Sam') });
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-05', transactionId: credit }, at('2026-10-05')));
    await jointAccount(t.a, '2026-10-09');
    expect(await on(t.a, () => beforeJoint(t.a.db, at('2026-10-09')))).toEqual({ payments: 0, settled: 1 });
    await on(t.a, () => takeBackBefore(t.a.db, at('2026-10-09')));
    expect((await owed(t, '2026-10-09'))[0]).toBe(5000);
  });

  test('the rent, paid from it twice: shared no longer from the day of the mark; taken back, she owes nothing of it', async () => {
    const t = await home();
    const id = await cost(t.a);
    await share(t.a, bill(id), '2026-09-24');
    for (const day of ['2026-10-01', '2026-11-01']) await row(t.a, day, -RENT, { commitmentId: id, accountId: t.ja, category: housing });
    await sync(t, '2026-11-02');
    await jointAccount(t.a, '2026-11-09');
    expect(await step(t.a, '2026-11-09')).toEqual({ linked: 0, ended: 1, said: 1 });
    await sync(t, '2026-11-09');
    expect([await windows(t.b), await owed(t, '2026-11-09')]).toEqual([[['2026-09-24', '2026-11-09']], [RENT, -RENT]]);
    expect(await on(t.a, () => beforeJoint(t.a.db, at('2026-11-09')))).toEqual({ payments: 2, settled: 0 });
    await on(t.a, () => takeBackBefore(t.a.db, at('2026-11-09')));
    await sync(t, '2026-11-09');
    expect([await windows(t.b), await owed(t, '2026-11-09')]).toEqual([[], [0, 0]]);
    expect(await on(t.a, () => beforeJoint(t.a.db, at('2026-11-09')))).toEqual({ payments: 0, settled: 0 });
  });

  test('the bill that my own account paid before that stays shared', async () => {
    const t = await home();
    const id = await cost(t.a);
    await share(t.a, bill(id), '2026-09-24');
    await row(t.a, '2026-10-01', -RENT, { commitmentId: id, category: housing });
    await row(t.a, '2026-11-01', -RENT, { commitmentId: id, accountId: t.ja, category: housing });
    await jointAccount(t.a, '2026-11-09');
    expect(await on(t.a, () => takeBackBefore(t.a.db, at('2026-11-09')))).toEqual({ payments: 1, settled: 0 }); // asked before the step has run
    await sync(t, '2026-11-09');
    expect([await windows(t.b), await owed(t, '2026-11-09')]).toEqual([[['2026-09-24', '2026-11-01']], [HALF, -HALF]]);
  });

  /** The rent, shared since 24 September, each bill paid by the joint account (true) or by my own; marked on the 9th of the month of the last one. */
  const paidBy = async (joint: boolean[], before: (t: Two) => Promise<unknown> = async () => {}) => {
    const t = await home(), months = ['2026-10', '2026-11', '2026-12'];
    const id = await cost(t.a);
    await share(t.a, bill(id), '2026-09-24');
    for (const [i, by] of joint.entries()) await row(t.a, `${months[i]}-01`, -RENT, { commitmentId: id, category: housing, ...(by && { accountId: t.ja }) });
    await before(t);
    const day = `${months[joint.length - 1]}-09`;
    await sync(t, day);
    await jointAccount(t.a, day);
    return { ...t, id, day };
  };
  test('the joint account paid the first bill, my own the next (M-9): that one goes out, the sharing goes on from mine', async () => {
    const t = await paidBy([true, false]);
    expect([await step(t.a, t.day), await owed(t, t.day)]).toEqual([{ linked: 0 }, [2 * HALF, -2 * HALF]]);
    expect(await on(t.a, () => beforeJoint(t.a.db, at(t.day)))).toEqual({ payments: 1, settled: 0 });
    expect(await on(t.a, () => takeBackBefore(t.a.db, at(t.day)))).toEqual({ payments: 1, settled: 0 });
    await sync(t, t.day);
    expect([await windows(t.b), await owed(t, t.day)]).toEqual([[['2026-11-01', null]], [HALF, -HALF]]);
    expect(await on(t.a, () => beforeJoint(t.a.db, at(t.day)))).toEqual({ payments: 0, settled: 0 });
  });

  test('… or one between two of mine: two times of sharing, without it', async () => {
    const t = await paidBy([false, true, false]);
    expect(await on(t.a, () => takeBackBefore(t.a.db, at(t.day)))).toEqual({ payments: 1, settled: 0 });
    await sync(t, t.day);
    expect([await windows(t.b), await owed(t, t.day)]).toEqual([[['2026-09-24', '2026-11-01'], ['2026-12-01', null]], [2 * HALF, -2 * HALF]]);
    expect(await step(t.a, t.day)).toEqual({ linked: 0 });
  });

  test('it goes on with the same division', async () => {
    const t = await paidBy([true, false]);
    await t.a.db.update(shareSplits).set({ mode: 'custom', percentsJson: JSON.stringify({ [t.A]: 70, [t.B]: 30 }) });
    await on(t.a, () => takeBackBefore(t.a.db, at(t.day)));
    expect((await owed(t, t.day))[0]).toBe(29700);
  });

  test('a debit from before the mark that comes in after the question (M-8): found again, and only that one', async () => {
    const t = await home();
    await share(t.a, tx(await row(t.a, '2026-10-03', -10000, { accountId: t.ja })), '2026-10-03');
    const [{ id }] = await t.a.db.insert(receipts).values({ source: 'photo', merchant: 'Shop', purchasedAt: '2026-10-07', totalCents: 9000, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
    await share(t.a, { kind: 'receipt', id }, '2026-10-07');
    await jointAccount(t.a, '2026-10-09');
    await on(t.a, () => leaveBefore(t.a.db, at('2026-10-09'))); // "Was it a joint account then already?" No
    expect([await on(t.a, () => beforeJoint(t.a.db, at('2026-10-09'))), (await owed(t, '2026-10-09'))[0]]).toEqual([{ payments: 0, settled: 0 }, 9500]);
    const debit = await row(t.a, '2026-10-08', -9000, { accountId: t.ja });
    await t.a.db.update(receipts).set({ transactionId: debit }).where(eq(receipts.id, id));
    expect(await step(t.a, '2026-10-12')).toEqual({ linked: 0 }); // not by itself: it was shared before the mark
    expect(await on(t.a, () => beforeJoint(t.a.db, at('2026-10-12')))).toEqual({ payments: 1, settled: 0 });
    expect(await on(t.a, () => takeBackBefore(t.a.db, at('2026-10-12')))).toEqual({ payments: 1, settled: 0 });
    expect((await owed(t, '2026-10-12'))[0]).toBe(5000);
  });

  test('left as they are: bills and settle-ups too', async () => {
    const t = await paidBy([true, false], async (x) => {
      await share(x.a, tx(await row(x.a, '2026-11-02', -140000)), '2026-11-02');
      await on(x.a, () => recordSettlement(x.a.db, { fromId: x.B, toId: x.A, amountCents: 70000, day: '2026-11-05' }, at('2026-11-05')));
      await x.a.db.update(shareSettlements).set({ transactionId: await row(x.a, '2026-11-05', 70000, { category: null, ...account(JOINT, 'S. Example') }) });
    });
    expect(await on(t.a, () => beforeJoint(t.a.db, at(t.day)))).toEqual({ payments: 1, settled: 1 });
    await on(t.a, () => leaveBefore(t.a.db, at(t.day)));
    expect(await on(t.a, () => beforeJoint(t.a.db, at(t.day)))).toEqual({ payments: 0, settled: 0 });
    expect(await on(t.a, () => takeBackBefore(t.a.db, at(t.day)))).toEqual({ payments: 0, settled: 0 });
    expect([await windows(t.a), (await owed(t, t.day))[0]]).toEqual([[['2026-09-24', null]], 2 * HALF]);
  });
});

describe('a shared cost that the joint account pays from now on', () => {
  /** The rent, shared since 24 September; my own account paid October, the joint one pays November. */
  const moved = async () => {
    const t = await home('2026-10-09');
    const id = await cost(t.a);
    await share(t.a, bill(id), '2026-09-24');
    await row(t.a, '2026-10-01', -RENT, { commitmentId: id, category: housing });
    expect(await step(t.a, '2026-10-20')).toEqual({ linked: 0 });
    await row(t.a, '2026-10-30', -RENT, { commitmentId: id, accountId: t.ja, category: housing });
    expect(await step(t.a, '2026-10-30')).toEqual({ linked: 0, ended: 1, said: 1 });
    await sync(t, '2026-11-02');
    return { ...t, id };
  };
  const pays = (t: Two & { id: number }, day: string, accountId?: number) => row(t.a, day, -RENT, { commitmentId: t.id, category: housing, ...(accountId && { accountId }) });

  test('the sharing ends with that bill, on both phones, and the Inbox says so once', async () => {
    const t = await moved();
    expect([await windows(t.b), await owed(t, '2026-11-02')]).toEqual([[['2026-09-24', '2026-11-01']], [HALF, -HALF]]);
    await pays(t, '2026-12-01', t.ja);
    expect(await step(t.a, '2026-12-02')).toEqual({ linked: 0 }); // nor does it ask whether to share it again
    expect([await inbox(t.a), await inbox(t.b)]).toEqual([[['share_ended', 'Rent is no longer shared', 'Paid from the joint account']], []]);
  });

  test('my own account pays again: asked once, and shared from that bill on', async () => {
    const t = await moved();
    await pays(t, '2026-12-01', t.ja);
    await pays(t, '2027-01-02');
    expect(await step(t.a, '2027-01-03')).toEqual({ linked: 0, said: 1 });
    const [q] = (await t.a.db.select().from(alerts)).filter((a) => a.kind === 'share_again_question');
    expect(JSON.parse(q.payloadJson)).toMatchObject({ commitmentId: t.id, day: '2027-01-02', bill: '2027-01-01' });
    await on(t.a, () => answerQuestion(t.a.db, q.id, true, at('2027-01-03')));
    await sync(t, '2027-01-03');
    expect([await windows(t.b), await owed(t, '2027-01-03')]).toEqual([[['2026-09-24', '2026-11-01'], ['2027-01-01', null]], [2 * HALF, -2 * HALF]]);
  });

  test('found by the bank\'s own rows (J-3): the rent moves with the first bill that the joint account pays', async () => {
    const t = await home('2026-10-09');
    const LANDLORD = account('NL00TEST0000000042', 'Example Homes B.V.');
    const id = await cost(t.a, { merchantKey: LANDLORD.merchantKey });
    await share(t.a, bill(id), '2026-09-24');
    await row(t.a, '2026-10-01', -RENT, { category: housing, ...LANDLORD });
    expect(await step(t.a, '2026-10-20')).toEqual({ linked: 0 });
    await row(t.a, '2026-10-30', -RENT, { category: housing, ...LANDLORD, accountId: t.ja });
    expect(await step(t.a, '2026-10-30')).toEqual({ linked: 0, ended: 1, said: 1 });
    expect([await windows(t.a), (await t.a.db.select().from(commitments))[0].onJoint]).toEqual([[['2026-09-24', '2026-11-01']], 1]);
    expect(await on(t.a, () => beforeJoint(t.a.db, at('2026-10-30')))).toEqual({ payments: 0, settled: 0 }); // October's was mine
  });

  test('one firm, 20 from me and 45 from the joint account: mine stays shared, and can be', async () => {
    const t = await home('2026-10-01');
    const FIRM = account('NL00TEST0000000043', 'Example Firm B.V.');
    const id = await cost(t.a, { label: 'Phone', amountCents: 2000, dueDay: 5, merchantKey: FIRM.merchantKey });
    await share(t.a, bill(id), '2026-09-24');
    await row(t.a, '2026-10-05', -2000, { category: housing, ...FIRM });
    const ours = await row(t.a, '2026-10-28', -4500, { category: housing, ...FIRM, accountId: t.ja });
    expect(await step(t.a, '2026-10-29')).toEqual({ linked: 0 });
    expect([await windows(t.a), (await t.a.db.select().from(transactions).where(eq(transactions.id, ours)))[0].commitmentId]).toEqual([[['2026-09-24', null]], null]);
    await share(t.a, bill(id), '2026-10-29', false);
    expect([await may(t.a, bill(id)), await may(t.a, tx(ours))]).toEqual([true, 'joint']);
  });

  test('the same by the owner\'s own switch: what the joint account paid stays out', async () => {
    const t = await moved();
    await pays(t, '2026-12-01', t.ja);
    await pays(t, '2027-01-02');
    await share(t.a, bill(t.id), '2027-01-03');
    expect(await windows(t.a)).toEqual([['2026-09-24', '2026-11-01'], ['2027-01-01', null]]);
  });
});

test('a shared cost typed by hand and set to "Paid from the joint account" (M-10): its sharing ends that day, and what was shared before is asked about', async () => {
  const t = await home('2026-10-09');
  const id = await cost(t.a);
  await share(t.a, bill(id), '2026-09-24');
  expect(await step(t.a, '2026-10-20')).toEqual({ linked: 0 });
  await t.a.db.update(commitments).set({ onJoint: 1 }).where(eq(commitments.id, id));
  expect(await step(t.a, '2026-10-20')).toEqual({ linked: 0, ended: 1, said: 1 });
  expect([await windows(t.a), (await owed(t, '2026-10-20'))[0]]).toEqual([[['2026-09-24', '2026-10-20']], HALF]);
  expect(await on(t.a, () => beforeJoint(t.a.db, at('2026-10-20')))).toEqual({ payments: 1, settled: 0 });
  await on(t.a, () => takeBackBefore(t.a.db, at('2026-10-20')));
  expect([await windows(t.a), (await owed(t, '2026-10-20'))[0]]).toEqual([[], 0]);
});

describe('we part: the account becomes mine alone (J-14)', () => {
  const PARTED = '2026-12-09';
  const unmark = (t: Two & { ja: number }, d = PARTED, never?: boolean) => on(t.a, () => setJoint(t.a.db, t.ja, false, at(d), { never }));
  /** Joint since 1 October; it pays the rent of November and December, and the sharing of the rent ended with it. Sara put 700 on it on 25 November, and owes me 700 for something else. */
  const parted = async (never?: boolean) => {
    const t = await home('2026-10-01');
    const id = await cost(t.a);
    await share(t.a, bill(id), '2026-09-24');
    await row(t.a, '2026-10-01', -RENT, { commitmentId: id, category: housing });
    await row(t.a, '2026-11-01', -RENT, { commitmentId: id, accountId: t.ja, category: housing });
    await step(t.a, '2026-11-02');
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: HALF, day: '2026-11-03' }, at('2026-11-03')));
    const put = await row(t.a, '2026-11-25', 70000, { accountId: t.ja, category: null, ...SARA });
    const old = await row(t.a, '2026-11-26', -10000, { accountId: t.ja });
    await row(t.a, '2026-12-01', -RENT, { commitmentId: id, accountId: t.ja, category: housing });
    await share(t.a, tx(await row(t.a, '2026-11-20', -140000)), '2026-11-20');
    await step(t.a, '2026-12-02');
    await unmark(t, PARTED, never);
    return { ...t, id, put, old };
  };

  test('nothing it paid or received while it was joint is asked about, offered or shared', async () => {
    const t = await parted();
    const said = await inbox(t.a);
    expect(await step(t.a, PARTED)).toEqual({ linked: 0 });
    expect(await inbox(t.a)).toEqual(said);
    expect([await proposals(t.a, PARTED), (await owed(t, PARTED))[0]]).toEqual([[], 70000]);
    expect(await may(t.a, tx(t.old))).toBe('joint');
    expect(await windows(t.a)).toEqual([['2026-09-24', '2026-11-01']]);
    expect(await on(t.a, () => beforeJoint(t.a.db, at(PARTED)))).toEqual({ payments: 0, settled: 0 });
  });

  test('from that day it is an account like my other one', async () => {
    const t = await parted();
    const mine = await row(t.a, PARTED, -10000, { accountId: t.ja });
    expect(await may(t.a, tx(mine))).toBe(true);
    const paid = await row(t.a, '2026-12-25', 70000, { accountId: t.ja, category: null, ...SARA });
    expect(await proposals(t.a, '2026-12-25')).toMatchObject([{ memberId: t.B, amountCents: 70000, transactionId: paid }]);
    await row(t.a, '2027-01-01', -RENT, { commitmentId: t.id, accountId: t.ja, category: housing });
    expect(await step(t.a, '2027-01-02')).toEqual({ linked: 0, said: 1 });
    const [q] = (await t.a.db.select().from(alerts)).filter((a) => a.kind === 'share_again_question');
    expect(JSON.parse(q.payloadJson)).toMatchObject({ commitmentId: t.id, bill: '2027-01-01' });
  });

  test('the rent can be shared by the switch from that day on, and the next step leaves it shared', async () => {
    const t = await parted();
    expect(await may(t.a, bill(t.id))).toBe(true);
    await share(t.a, bill(t.id), '2026-12-10');
    expect(await step(t.a, '2026-12-11')).toEqual({ linked: 0 });
    expect(await windows(t.a)).toEqual([['2026-09-24', '2026-11-01'], ['2026-12-10', null]]);
  });

  test('it never was a joint account: then what it paid was mine', async () => {
    const t = await parted(true);
    expect(await may(t.a, tx(t.old))).toBe(true);
    expect(await proposals(t.a, PARTED)).toMatchObject([{ memberId: t.B, amountCents: 70000, transactionId: t.put }]);
    expect(await step(t.a, PARTED)).toEqual({ linked: 0, said: 1 }); // "Rent was paid again on 1 Nov. Share it again?"
  });

  test('marked and unmarked on one day: every figure as before', async () => {
    const t = await home();
    const id = await row(t.a, '2026-10-03', -10000, { accountId: t.ja });
    await share(t.a, tx(id), '2026-10-03');
    await jointAccount(t.a, '2026-10-09');
    expect(await spent(t.a)).toBe(10000);
    await unmark(t, '2026-10-09');
    expect([await spent(t.a), await out(t.a), (await owed(t, '2026-10-09'))[0], await may(t.a, tx(id))]).toEqual([5000, 5000, 5000, true]);
  });
});

test('a receipt shared at the till whose debit comes in on the joint account: her part comes back to her', async () => {
  const t = await home('2026-10-01');
  const [{ id }] = await t.a.db.insert(receipts).values({ source: 'photo', merchant: 'Shop', purchasedAt: '2026-10-10', totalCents: 9000, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
  await share(t.a, { kind: 'receipt', id }, '2026-10-10');
  await sync(t, '2026-10-10');
  expect([await spent(t.b), await owed(t, '2026-10-10')]).toEqual([4500, [4500, -4500]]);
  const debit = await row(t.a, '2026-10-12', -9000, { accountId: t.ja });
  await t.a.db.update(receipts).set({ transactionId: debit }).where(eq(receipts.id, id));
  expect(await step(t.a, '2026-10-12')).toEqual({ linked: 0, ended: 1 });
  await sync(t, '2026-10-12');
  expect([await spent(t.b), await owed(t, '2026-10-12'), await may(t.a, tx(debit))]).toEqual([0, [0, 0], 'joint']);
});

test('a payment that a shared bill had taken over is not shared by itself again when the joint account turns out to have paid it', async () => {
  const t = await home();
  const id = await cost(t.a);
  const debit = await row(t.a, '2026-10-01', -RENT, { accountId: t.ja, category: housing });
  await share(t.a, tx(debit), '2026-10-01');
  await t.a.db.update(transactions).set({ commitmentId: id }).where(eq(transactions.id, debit));
  await share(t.a, bill(id), '2026-10-01');
  await jointAccount(t.a, '2026-10-01');
  await share(t.a, bill(id), '2026-10-01', false); // the owner's own switch, on the same day: the bill was never shared
  expect(await on(t.a, () => isShared(t.a.db, tx(debit)))).toBe(false);
});

test('after "Reset transactions" a shared payment finds its row on my own account before an equal one on the joint account', async () => {
  const t = await home('2026-10-01');
  const id = await row(t.a, '2026-10-03', -10000);
  await share(t.a, tx(id), '2026-10-03');
  await t.a.db.update(purchases).set({ transactionId: null });
  await t.a.db.delete(transactions);
  await row(t.a, '2026-10-03', -10000, { accountId: t.ja });
  const mine = await row(t.a, '2026-10-03', -10000);
  expect(await on(t.a, () => relinkSharedPurchases(t.a.db))).toBe(1);
  expect((await t.a.db.select().from(purchases))[0].transactionId).toBe(mine);
});
