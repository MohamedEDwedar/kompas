import { asc, eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { categories, commitments, incomeSources, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { detectRecurringCandidates } from '@/services/sync/steps/detectRecurring';
import { setAccountInBudget } from '../bankConnections';
import { insertTransactions, upsertAccount } from '../import';
import { setJoint } from '../joint';
import { candidateFromTransaction, deleteCommitment, linkRecurringTransactions, relinkToCommitment, saveCommitment, saveIncome, setPrimaryIncome, unlinkFromCommitment, unlinkedCommitment } from '../planWrite';
import { getSetting, setSetting } from '../settings';
import { PAYEE_TYPE_PREFIX } from '../stores';

// The plan with a joint account in it (C8, J-3): what it pays and what my own accounts pay are looked at apart, a cost moves with the account that pays it, and an income that comes in on it does
// not move my period. Everything goes the way of a sync: rows come in, they are linked, detection looks at them.
const at = (d: string) => new Date(`${d}T10:00:00Z`);
beforeEach(() => { jest.useFakeTimers({ now: at('2026-12-20'), doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });
interface Home { db: Db; own: number; joint: number }
/** An account of my own and one that is joint since `since`, or not marked yet. */
async function home(since?: string): Promise<Home> {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [own, joint] = [await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' }), await upsertAccount(db, { iban: 'NL00TEST0000000777', provider: 'camt', currency: 'EUR' })];
  if (since) await setJoint(db, joint, true, at(since));
  return { db, own, joint };
}
let made = 0;
const FIRM = 'iban:NL00TEST0000000042', SARA = 'iban:NL00TEST0000000011';
/** Rows of the bank: money out, or in when `euros` is above zero. */
const rows = (h: Home, on: 'own' | 'joint', days: readonly string[], euros: number, key = FIRM, name = 'Example Firm B.V.') => insertTransactions(h.db, days.map((bookingDate) => ({
  accountId: h[on], bookingDate, amountCents: Math.round(euros * 100), currency: 'EUR', counterpartyName: name, counterpartyIban: key.slice(5), descriptionRaw: name, merchantKey: key, displayName: name, source: 'camt', dedupeHash: `jp${++made}`, needsReview: 0, createdAt: 't',
})));
const on = (day: string, ...months: string[]) => months.map((m) => `2026-${m}-${day}`);
const detect = (h: Home) => detectRecurringCandidates(h.db, new Date());
const costs = async (h: Home) => (await h.db.select().from(commitments).orderBy(asc(commitments.id))).map((c) => [c.amountCents / 100, c.onJoint]);
const incomes = async (h: Home) => (await h.db.select().from(incomeSources).orderBy(asc(incomeSources.id))).map((i) => [i.label, i.amountCents / 100, i.onJoint, i.isPrimary]);
/** The rows, by day: the amount of the cost or the income that each belongs to, 0 for none. */
const linked = async (h: Home) => {
  const cost = new Map((await h.db.select().from(commitments)).map((c) => [c.id, c.amountCents / 100])), income = new Map((await h.db.select().from(incomeSources)).map((i) => [i.id, i.amountCents / 100]));
  return (await h.db.select().from(transactions).orderBy(asc(transactions.bookingDate), asc(transactions.id))).map((t) => [t.bookingDate.slice(5), (t.commitmentId && cost.get(t.commitmentId)) || (t.incomeSourceId && income.get(t.incomeSourceId)) || 0]);
};

describe('one firm that both kinds of account pay', () => {
  const both = async (since?: string) => {
    const h = await home(since);
    await rows(h, 'own', on('05', '07', '08', '09', '10'), -20);
    await rows(h, 'joint', on('28', '07', '08', '09', '10'), -45);
    return h;
  };
  test('two fixed costs, each with its own payments', async () => {
    const h = await both('2026-07-01');
    await detect(h);
    expect(await costs(h)).toEqual([[20, 0], [45, 1]]);
    expect(await linked(h)).toEqual([['07-05', 20], ['07-28', 45], ['08-05', 20], ['08-28', 45], ['09-05', 20], ['09-28', 45], ['10-05', 20], ['10-28', 45]]);
    await rows(h, 'own', on('05', '11'), -20);
    await rows(h, 'joint', on('28', '11'), -45);
    expect(await linkRecurringTransactions(h.db)).toBe(2);
    expect([(await linked(h)).slice(-2), await costs(h)]).toEqual([[['11-05', 20], ['11-28', 45]], [[20, 0], [45, 1]]]);
    expect(await detect(h)).toMatchObject({ inserted: 0 });
  });

  test('found as one cost before the account was marked: taken apart by the amount', async () => {
    const h = await both();
    const id = await saveCommitment(h.db, { label: 'Example Firm', amountCents: 2000, cadence: 'monthly', dueDay: 5, dueMonth: null, categoryId: (await h.db.select().from(categories).where(eq(categories.key, CATEGORY_KEY.other)))[0].id });
    await h.db.update(commitments).set({ merchantKey: FIRM }).where(eq(commitments.id, id));
    await linkRecurringTransactions(h.db);
    expect((await linked(h)).every(([, cost]) => cost === 20)).toBe(true);
    await setJoint(h.db, h.joint, true, at('2026-11-01'));
    expect((await linked(h)).map(([, cost]) => cost)).toEqual([20, 0, 20, 0, 20, 0, 20, 0]);
    await detect(h);
    expect([await costs(h), (await linked(h)).map(([, cost]) => cost)]).toEqual([[[20, 0], [45, 1]], [20, 45, 20, 45, 20, 45, 20, 45]]);
  });

  test('the one of the joint account is deleted: mine stays, and that one is not found again', async () => {
    const h = await both('2026-07-01');
    await detect(h);
    await deleteCommitment(h.db, 2);
    expect([await detect(h), await costs(h)]).toEqual([expect.objectContaining({ inserted: 0 }), [[20, 0]]]);
    expect((await linked(h)).map(([, cost]) => cost)).toEqual([20, 0, 20, 0, 20, 0, 20, 0]);
  });

  test('"Mark as fixed cost" on a payment of the joint account makes one of its own, though I pay that firm too', async () => {
    const h = await home('2026-07-01');
    const [mine] = (await rows(h, 'own', on('05', '10'), -20)).inserted, [ours] = (await rows(h, 'joint', on('28', '10'), -45)).inserted;
    const first = await candidateFromTransaction(h.db, mine, 'commitment'), second = await candidateFromTransaction(h.db, ours, 'commitment');
    expect(await candidateFromTransaction(h.db, ours, 'commitment')).toBe(second);
    expect([first === second, await costs(h), await linked(h)]).toEqual([false, [[20, 0], [45, 1]], [['10-05', 20], ['10-28', 45]]]);
    await unlinkFromCommitment(h.db, ours);
    expect((await unlinkedCommitment(h.db, ours))?.id).toBe(second);
    await relinkToCommitment(h.db, ours);
    expect(await linked(h)).toEqual([['10-05', 20], ['10-28', 45]]);
  });
});

describe('a cost that moves', () => {
  const rent = async () => {
    const h = await home('2026-07-01');
    await rows(h, 'own', on('01', '08', '09', '10'), -990);
    await detect(h);
    expect(await costs(h)).toEqual([[990, 0]]);
    return h;
  };
  test('to the joint account, with the first bill that it pays; the older ones stay with it, and it is not found twice', async () => {
    const h = await rent();
    await rows(h, 'joint', on('01', '11', '12'), -990);
    expect(await linkRecurringTransactions(h.db)).toBe(2);
    expect([await costs(h), (await linked(h)).map(([, c]) => c)]).toEqual([[[990, 1]], [990, 990, 990, 990, 990]]);
    expect(await detect(h)).toMatchObject({ inserted: 0 });
    expect(await costs(h)).toEqual([[990, 1]]);
  });

  test('and back', async () => {
    const h = await rent();
    await rows(h, 'joint', on('01', '11'), -990);
    await linkRecurringTransactions(h.db);
    await rows(h, 'own', on('01', '12'), -990);
    await linkRecurringTransactions(h.db);
    expect(await costs(h)).toEqual([[990, 0]]);
  });

  test('deleted after it moved: neither its old payments nor the new ones bring it back', async () => {
    const h = await rent();
    await rows(h, 'joint', on('01', '11', '12'), -990);
    await linkRecurringTransactions(h.db);
    await deleteCommitment(h.db, 1);
    await rows(h, 'joint', ['2027-01-01'], -990);
    expect([await detect(h), await costs(h)]).toEqual([expect.objectContaining({ inserted: 0 }), []]);
  });

  test('at another amount: once my own account has missed a bill, and then with the first payment of the joint one', async () => {
    const h = await rent();
    await rows(h, 'joint', on('01', '11'), -1250);
    expect([await linkRecurringTransactions(h.db), await costs(h)]).toEqual([0, [[990, 0]]]);
    await rows(h, 'joint', on('01', '12'), -1250);
    expect([await linkRecurringTransactions(h.db), await costs(h)]).toEqual([2, [[990, 1]]]);
  });

  test('a payment of the joint account from before mine, in a statement that is read later: linked, and it stays my cost', async () => {
    const h = await rent();
    await rows(h, 'joint', on('01', '07'), -990);
    expect([await linkRecurringTransactions(h.db), await costs(h)]).toEqual([1, [[990, 0]]]);
  });

  test('typed by hand and never paid: it goes by the account that pays it first', async () => {
    const h = await home('2026-07-01');
    const categoryId = (await h.db.select().from(categories).where(eq(categories.key, CATEGORY_KEY.other)))[0].id;
    await saveCommitment(h.db, { label: 'Example Firm', amountCents: 99000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId });
    await rows(h, 'joint', on('01', '09', '10', '11'), -990);
    await detect(h);
    expect(await costs(h)).toEqual([[990, 1]]);
    const typed = await saveCommitment(h.db, { label: 'Garage', amountCents: 8000, cadence: 'monthly', dueDay: 3, dueMonth: null, categoryId, onJoint: true }); // "Paid from the joint account"
    expect((await h.db.select().from(commitments).where(eq(commitments.id, typed)))[0].onJoint).toBe(1);
    await saveCommitment(h.db, { id: typed, label: 'Garage', amountCents: 8500, cadence: 'monthly', dueDay: 3, dueMonth: null, categoryId });
    expect((await h.db.select().from(commitments).where(eq(commitments.id, typed)))[0].onJoint).toBe(1); // a save that says nothing of it leaves it
  });
});

describe('money that comes in', () => {
  const EMPLOYER = 'iban:NL00TEST0000000091', HERS = 'iban:NL00TEST0000000092';
  const main = async (h: Home) => [(await incomes(h)).filter((i) => i[3]).map((i) => i[0]), await getSetting(h.db, 'payday')];
  const salaries = async (since?: string) => {
    const h = await home(since);
    await rows(h, 'joint', on('24', '08', '09', '10', '11'), 2600, HERS, 'Other Works B.V.');
    await rows(h, 'own', on('26', '08', '09', '10', '11'), 2100, EMPLOYER, 'Example Works B.V.');
    return h;
  };

  test('Sara puts 700 on it every month and pays me 50 now and then: the 700 is money of the joint account, the 50 is no income', async () => {
    const h = await home('2026-07-01');
    await rows(h, 'joint', on('25', '08', '09', '10', '11'), 700, SARA, 'S. Example');
    await rows(h, 'own', ['2026-08-03', '2026-10-12'], 50, SARA, 'S. Example');
    await detect(h);
    expect([await incomes(h), await getSetting(h.db, 'payday')]).toEqual([[['S. Example', 700, 1, 0]], null]);
    expect((await linked(h)).filter(([, i]) => i === 0).map(([d]) => d)).toEqual(['08-03', '10-12']);
  });

  test('found as one income of mine before the mark: the same after it', async () => {
    const h = await home();
    await rows(h, 'joint', on('25', '08', '09', '10', '11'), 700, SARA, 'S. Example');
    await detect(h);
    await rows(h, 'own', ['2026-12-03'], 50, SARA, 'S. Example');
    await linkRecurringTransactions(h.db);
    await setJoint(h.db, h.joint, true, at('2026-12-09'), { counts: false });
    expect([await incomes(h), (await linked(h)).at(-1)]).toEqual([[['S. Example', 700, 1, 1]], ['12-03', 0]]);
  });

  test('a larger salary that comes in on it is not my main income while it does not count', async () => {
    const h = await salaries('2026-07-01');
    await detect(h);
    expect([await incomes(h), await main(h)]).toEqual([expect.arrayContaining([['Other Works B.V.', 2600, 1, 0], ['Example Works B.V.', 2100, 0, 1]]), [['Example Works B.V.'], 26]]);
  });

  test('it was my main income before the mark: my own salary is, and my payday is its day; Count on gives it back, and off again takes it', async () => {
    const h = await salaries();
    await detect(h);
    expect(await main(h)).toEqual([['Other Works B.V.'], 24]);
    await setJoint(h.db, h.joint, true, at('2026-12-09'));
    expect(await main(h)).toEqual([['Example Works B.V.'], 26]);
    await setAccountInBudget(h.db, h.joint, true);
    expect(await main(h)).toEqual([['Other Works B.V.'], 24]);
    await setAccountInBudget(h.db, h.joint, false);
    expect(await main(h)).toEqual([['Example Works B.V.'], 26]);
    await setJoint(h.db, h.joint, false, at('2026-12-09'));
    expect(await main(h)).toEqual([['Other Works B.V.'], 24]);
  });

  test('a payday that I chose myself is never moved', async () => {
    const h = await salaries();
    await detect(h);
    await setPrimaryIncome(h.db, (await h.db.select().from(incomeSources).where(eq(incomeSources.label, 'Other Works B.V.')))[0].id);
    await setJoint(h.db, h.joint, true, at('2026-12-09'), { counts: false });
    expect(await main(h)).toEqual([['Other Works B.V.'], 24]);
  });

  test('no salary of my own is known: the period stays as it is until one is found', async () => {
    const h = await home();
    await rows(h, 'joint', on('24', '08', '09', '10', '11'), 2600, HERS, 'Other Works B.V.');
    await rows(h, 'own', on('02', '08', '09', '10', '11'), 300, 'iban:NL00TEST0000000093', 'Kinderbijslag');
    await detect(h);
    await setJoint(h.db, h.joint, true, at('2026-12-09'), { counts: false });
    expect(await main(h)).toEqual([['Other Works B.V.'], 24]); // an allowance is no salary
    await rows(h, 'own', on('26', '08', '09', '10', '11'), 2100, EMPLOYER, 'Example Works B.V.');
    await detect(h);
    expect(await main(h)).toEqual([['Example Works B.V.'], 26]);
  });

  test('an income typed by hand is of the account that the owner says', async () => {
    const h = await home('2026-07-01');
    const id = await saveIncome(h.db, { label: 'Allowance', amountCents: 30000, cadence: 'monthly', dayOfMonth: 2, month: null, onJoint: true });
    await saveIncome(h.db, { id, label: 'Allowance', amountCents: 31000, cadence: 'monthly', dayOfMonth: 2, month: null });
    expect(await incomes(h)).toEqual([['Allowance', 310, 1, 0]]);
  });
});

describe('the mark goes off', () => {
  /** The rent, a cost typed by hand and what Sara puts in, all of the joint account. */
  const full = async () => {
    const h = await home('2026-07-01');
    await rows(h, 'joint', on('01', '09', '10', '11', '12'), -990);
    await rows(h, 'joint', on('25', '08', '09', '10', '11'), 700, SARA, 'S. Example');
    await detect(h);
    await saveCommitment(h.db, { label: 'Garage', amountCents: 8000, cadence: 'monthly', dueDay: 3, dueMonth: null, categoryId: (await h.db.select().from(categories))[0].id, onJoint: true });
    expect([await costs(h), await incomes(h)]).toEqual([[[990, 1], [80, 1]], [['S. Example', 700, 1, 0]]]);
    return h;
  };
  const flags = async (h: Home) => [(await costs(h)).map((c) => c[1]), (await incomes(h)).map((i) => i[2])];

  test('its bills are mine from now on; what Sara put in every month is not counted on, until it comes again', async () => {
    const h = await full();
    await setJoint(h.db, h.joint, false, at('2026-12-09'));
    expect(await flags(h)).toEqual([[0, 0], [1]]);
    await rows(h, 'joint', ['2026-12-25'], 700, SARA, 'S. Example');
    await linkRecurringTransactions(h.db);
    expect(await flags(h)).toEqual([[0, 0], [0]]);
  });

  test('marked again on that day: as if it had never been off, also what I had typed', async () => {
    const h = await full();
    await setJoint(h.db, h.joint, false, at('2026-12-09'));
    await setJoint(h.db, h.joint, true, at('2026-12-09'));
    expect(await flags(h)).toEqual([[1, 1], [1]]);
  });

  test('it never was one: all of it is mine, as before the mark', async () => {
    const h = await full();
    await setJoint(h.db, h.joint, false, at('2026-12-09'), { never: true });
    expect(await flags(h)).toEqual([[0, 0], [0]]);
  });

  test('another joint account goes on: what that one pays stays its own', async () => {
    const h = await full();
    const second = await upsertAccount(h.db, { iban: 'NL00TEST0000000778', provider: 'camt', currency: 'EUR' });
    await setJoint(h.db, second, true, at('2026-08-01'));
    await rows({ ...h, joint: second }, 'joint', on('10', '09', '10', '11'), -60, 'iban:NL00TEST0000000043', 'Second Firm B.V.');
    await detect(h);
    await setJoint(h.db, h.joint, false, at('2026-12-09'));
    expect(await costs(h)).toEqual([[990, 0], [80, 1], [60, 1]]); // nobody can tell which of the two pays the typed one
  });
});

test('money that I put on it is a cost of mine, whatever name the account has: it is not taken out as a payment to a person', async () => {
  const h = await home('2026-07-01');
  const JOINT = 'iban:NL00TEST0000000777'; // rows from before the account was in Kompas: known by its number
  await rows(h, 'own', on('25', '08', '09', '10', '11'), -900, JOINT, 'S. Example');
  await rows(h, 'own', on('20', '08', '09', '10', '11'), -100, SARA, 'S. Example');
  for (const key of [JOINT, SARA]) await setSetting(h.db, PAYEE_TYPE_PREFIX + key, { type: 'person', confidence: 0.99 });
  await detect(h);
  expect(await costs(h)).toEqual([[900, 0]]);
});
