import { eq, like } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, alerts, bankConnections, budgets, commitments, transactions } from '@/data/schema';
import { insertAlerts } from '@/data/repos/alerts';
import { insertConnection, setConnectionStatus } from '@/data/repos/bankConnections';
import { categoryIdByKey } from '@/data/repos/categories';
import { setBudgetLimit } from '@/data/repos/planWrite';
import { setSetting } from '@/data/repos/settings';
import { runRepairs } from '@/services/sync/steps/repairs';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { evaluateAlerts } from '../evaluateAlerts';

// C10 final review: a dedupe key holds what the alert is about (which consent, which limit), and an update of the app that
// changes a key neither repeats what was said nor reads it as new.
const at = (day: string) => new Date(`${day}T10:00:00+02:00`);
type Db = ReturnType<typeof makeTestDb>['db'];
const keysOf = async (db: Db, kind: string) => (await db.select({ k: alerts.dedupeKey }).from(alerts).where(like(alerts.dedupeKey, `${kind}:%`)).orderBy(alerts.id)).map((r) => r.k);

describe('the end of a bank consent', () => {
  async function bank(validUntil: string) {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    const id = await insertConnection(db, { aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil, sessionIdRef: 's' });
    // As a sync does: the one-time repairs before the rules.
    const run = async (day: string) => { await runRepairs(db, at(day)); await evaluateAlerts(db, at(day)); return keysOf(db, 'bank_session_expiring'); };
    const renew = (until: string) => db.update(bankConnections).set({ validUntil: until, status: 'active' }).where(eq(bankConnections.id, id));
    const old = (day: string, step: number, days: number) => insertAlerts(db, [{ kind: 'bank_session_expiring', dedupeKey: `bank_session_expiring:${id}:${step}`, severity: 'warn', payload: { provider: 'ABN AMRO', days, expired: step === 0 }, scheduleAt: null, route: null }], at(day));
    return { db, id, run, renew, old };
  }

  test('each consent is announced, also the second and third on the same connection', async () => {
    const t = await bank('2026-10-20');
    expect(await t.run('2026-10-10')).toEqual(['bank_session_expiring:1:2026-10-20:14']);
    expect(await t.run('2026-10-11')).toHaveLength(1);
    await t.renew('2027-04-10');
    expect(await t.run('2026-10-12')).toHaveLength(1);
    expect((await t.run('2027-04-01')).slice(1)).toEqual(['bank_session_expiring:1:2027-04-10:14']);
    expect((await t.run('2027-04-08')).slice(2)).toEqual(['bank_session_expiring:1:2027-04-10:3']);
    expect((await t.run('2027-04-11')).slice(3)).toEqual(['bank_session_expiring:1:2027-04-10:0']);
  });

  test('update of the app: a consent announced under the old key is not announced again, its next step and the next consent are', async () => {
    const t = await bank('2026-10-20');
    await t.old('2026-10-08', 14, 12);
    expect(await t.run('2026-10-10')).toEqual(['bank_session_expiring:1:2026-10-20:14']);
    expect((await t.run('2026-10-18')).slice(1)).toEqual(['bank_session_expiring:1:2026-10-20:3']);
    await t.renew('2027-04-10');
    expect((await t.run('2027-04-01')).slice(2)).toEqual(['bank_session_expiring:1:2027-04-10:14']);
  });

  test('update while the bank is disconnected: not said again', async () => {
    const t = await bank('2026-12-20');
    await t.old('2026-10-08', 0, 0);
    await setConnectionStatus(t.db, t.id, 'expired', 'unauthorized');
    expect(await t.run('2026-10-10')).toEqual(['bank_session_expiring:1:2026-12-20:0']);
  });

  test('update after a renewal: the rows of the first consent do not silence the second', async () => {
    const t = await bank('2026-10-20');
    await t.old('2026-04-08', 14, 12);
    await t.old('2026-04-21', 0, 0);
    expect(await t.run('2026-10-10')).toEqual(['bank_session_expiring:1:14', 'bank_session_expiring:1:0', 'bank_session_expiring:1:2026-10-20:14']);
  });
});

describe('a budget', () => {
  // Payday 24: the period is 24 Sep to 23 Oct. EUR 410 spent.
  async function spent410(limit: number) {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    await setSetting(db, 'payday', 24);
    const categoryId = (await categoryIdByKey(db, CATEGORY_KEY.groceries))!;
    await db.delete(budgets);
    await setBudgetLimit(db, categoryId, limit);
    const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'R', createdAt: 't' }).returning({ id: accounts.id });
    await db.insert(transactions).values({ accountId: a.id, bookingDate: '2026-10-05', amountCents: -41000, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:shop', categoryId, source: 'camt', dedupeHash: 'g1', needsReview: 0, createdAt: 't' });
    const run = async (day = '2026-10-10') => { await evaluateAlerts(db, at(day)); return (await keysOf(db, 'budget_alert')).map((k) => k.replace(`budget_alert:${CATEGORY_KEY.groceries}:2026-09-24:`, '')); };
    return { db, categoryId, run };
  }

  test('a corrected limit speaks again, once; the same limit does not', async () => {
    const t = await spent410(40000);
    expect(await t.run()).toEqual(['40000:100']);
    await setBudgetLimit(t.db, t.categoryId, 50000);
    expect(await t.run()).toEqual(['40000:100', '50000:80']);
    expect(await t.run('2026-10-11')).toHaveLength(2);
    await setBudgetLimit(t.db, t.categoryId, 40000);
    expect(await t.run()).toHaveLength(2);
  });

  test('update of the app: what was said this period under the old key is not said again, a higher step is', async () => {
    const said = await spent410(40000);
    const old = (percent: number) => ({ kind: 'budget_alert', dedupeKey: `budget_alert:${CATEGORY_KEY.groceries}:2026-09-24:${percent}`, severity: 'info' as const, payload: {}, scheduleAt: null, route: null });
    await insertAlerts(said.db, [old(100)], at('2026-10-09'));
    expect(await said.run()).toEqual(['100']);
    const lower = await spent410(40000);
    await insertAlerts(lower.db, [old(80)], at('2026-10-01'));
    expect(await lower.run()).toEqual(['80', '40000:100']);
  });
});

test('a debit that raises a price rise is not also an unusual payment; another large one of that shop still is', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const categoryId = (await categoryIdByKey(db, CATEGORY_KEY.energy))!;
  await db.insert(commitments).values({ label: 'Vattenfall', amountCents: 6000, cadence: 'monthly', dueDay: 10, categoryId, merchantKey: 'name:vattenfall', confirmed: 1, active: 1 });
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'R', createdAt: 't' }).returning({ id: accounts.id });
  const debit = async (cents: number, day: string) => (await db.insert(transactions).values({ accountId: a.id, bookingDate: day, amountCents: -cents, currency: 'EUR', descriptionRaw: 'Vattenfall', merchantKey: 'name:vattenfall', source: 'camt', dedupeHash: day, needsReview: 0, createdAt: 't' }).returning({ id: transactions.id }))[0].id;
  for (const day of ['2026-07-10', '2026-08-10', '2026-09-10']) await debit(6000, day);
  const rise = await debit(13000, '2026-10-10');
  const other = await debit(19000, '2026-10-20'); // above three times the cost: another payment
  await evaluateAlerts(db, at('2026-10-21'), { newTransactionIds: [rise, other] });
  expect([await keysOf(db, 'commitment_price_rise'), await keysOf(db, 'unusual_transaction')]).toEqual([['commitment_price_rise:1:13000'], [`unusual_transaction:${other}`]]);
});
