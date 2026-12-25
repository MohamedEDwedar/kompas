import { asc, eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categoryIdByKey } from '@/data/repos/categories';
import { saveCommitment } from '@/data/repos/planWrite';
import { ensurePurchaseForTransaction } from '@/data/repos/purchases';
import { listSettlements, listSplits, recordSettlement, setSplit } from '@/data/repos/split';
import { purchases, shareOutbox, shareSplits, transactions } from '@/data/schema';
import { loadSharedSwitch } from '@/hooks/useSharedSwitch';
import { addMember, createHouseholdRow } from '@/sharing/repo';
import { loadBalance } from '@/sharing/settle';
import { settleStep } from '@/sharing/settleUp';
import { freezeClock, mailWorld, NOW, type MailWorld, type TestRow } from '@/test-utils/mailFixture';
import { resetArea } from '../reset';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock(); // 20 Nov 2026

// Clarity C8, Task 3b points 1 and 2: what a reset does to the household's shared costs, purchases and settle-ups.
const ME = 'a'.repeat(32), SARA = 'b'.repeat(32);
const EARLY = new Date('2026-09-01T09:00:00Z');

async function household(): Promise<MailWorld> {
  const t = await mailWorld();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: ME, now: EARLY });
  for (const [id, name] of [[ME, 'Sam'], [SARA, 'Sara']] as const) await addMember(t.db, { id, name, color: 'brand', publicKey: 'x', joinedAt: EARLY.toISOString() });
  return t;
}
const saraOwes = async (db: Db, now = NOW) => (await loadBalance(db, now))!.rows[0].cents;
const waiting = async (db: Db) => (await db.select().from(shareOutbox).orderBy(sql`rowid`)).map((r) => { const x = JSON.parse(r.record) as { entity: { type: string; shareId: string }; field: string; value: unknown }; return [x.entity.type, x.entity.shareId, x.field, x.value]; });

describe('"Reset plan" and the fixed costs that are shared', () => {
  async function shared() {
    const t = await household();
    const categoryId = (await categoryIdByKey(t.db, 'wonen'))!;
    const share = async (label: string, amountCents: number, o: { cadence: 'monthly' | 'yearly'; dueDay: number; dueMonth: number | null; since: string }) => {
      const id = await saveCommitment(t.db, { label, amountCents, cadence: o.cadence, dueDay: o.dueDay, dueMonth: o.dueMonth, categoryId });
      await setSplit(t.db, { kind: 'commitment', attachedId: id, label, amountCents, payerId: ME, mode: 'equal', since: o.since, cadence: o.cadence, dueDay: o.dueDay, dueMonth: o.dueMonth, categoryKey: 'wonen' }, new Date(`${o.since}T10:00:00Z`));
      return (await listSplits(t.db)).find((s) => s.attachedId === id)!.shareId!;
    };
    const rent = await share('Rent', 120000, { cadence: 'monthly', dueDay: 1, dueMonth: null, since: '2026-09-15' }); // due 1 Oct and 1 Nov
    const levy = await share('Water levy', 24000, { cadence: 'yearly', dueDay: 15, dueMonth: 3, since: '2026-11-10' }); // never due yet
    await t.db.delete(shareOutbox); // all of that was sent
    return { ...t, rent, levy };
  }

  test('the splits end that day: the partner owes what was due and nothing after it', async () => {
    const { db, rent, levy } = await shared();
    expect(await saraOwes(db)).toBe(120000);
    await resetArea(db, 'plan');
    expect((await listSplits(db)).map((s) => [s.shareId, s.until])).toEqual([[rent, '2026-11-20']]);
    expect(await waiting(db)).toEqual([['split', rent, 'until', '2026-11-20'], ['split', levy, '_deleted', true]]);
    expect(await saraOwes(db)).toBe(120000);
    expect(await saraOwes(db, new Date('2027-05-20T10:00:00Z'))).toBe(120000);
  });

  test('a cost the partner pays is theirs: it goes on', async () => {
    const { db } = await shared();
    await db.insert(shareSplits).values({ shareId: 'c'.repeat(32), kind: 'commitment', attachedId: null, label: 'Internet', amountCents: 5000, payerId: SARA, mode: 'equal', since: '2026-10-15', cadence: 'monthly', dueDay: 10, categoryKey: 'wonen', updatedAt: NOW.toISOString() });
    await resetArea(db, 'plan');
    expect((await listSplits(db)).find((s) => s.payerId === SARA)!.until).toBeNull();
    expect(await saraOwes(db)).toBe(120000 - 2500);
  });

  test('shared again after the reset it counts once', async () => {
    const { db } = await shared();
    await resetArea(db, 'plan');
    const id = await saveCommitment(db, { label: 'Rent', amountCents: 120000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: (await categoryIdByKey(db, 'wonen'))! });
    await setSplit(db, { kind: 'commitment', attachedId: id, label: 'Rent', amountCents: 120000, payerId: ME, mode: 'equal', since: '2026-11-20', cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' }, NOW);
    expect(await saraOwes(db, new Date('2026-12-05T10:00:00Z'))).toBe(180000); // 1 Oct, 1 Nov, 1 Dec
  });
});

describe('"Reset transactions" and the rows a purchase and a settle-up stand for', () => {
  const SHOP: TestRow = { day: '2026-11-03', cents: -10000, name: 'Shop' };
  const PAID: TestRow = { day: '2026-11-10', cents: 5000, name: 'S. Example' };
  /** The ids of the rows of that amount, oldest first. */
  const ids = async (db: Db, cents: number) => (await db.select({ id: transactions.id }).from(transactions).where(eq(transactions.amountCents, cents)).orderBy(asc(transactions.id))).map((r) => r.id);
  async function share(db: Db, tx: number): Promise<number> {
    const attachedId = await ensurePurchaseForTransaction(db, tx, NOW);
    await setSplit(db, { kind: 'purchase', attachedId, label: 'Shop', amountCents: 10000, payerId: ME, mode: 'equal', shares: { [ME]: 5000, [SARA]: 5000 }, purchaseShareId: String(attachedId).padStart(32, '0'), since: '2026-11-03' }, NOW);
    return attachedId;
  }
  const rowOf = async (db: Db, purchaseId: number) => (await db.select().from(purchases).where(eq(purchases.id, purchaseId)))[0].transactionId;

  test('the links go with the rows, and the same statement read again brings them back', async () => {
    const t = await household();
    await t.sync([SHOP, PAID], []);
    const [before] = await ids(t.db, -10000);
    const purchase = await share(t.db, before);
    await recordSettlement(t.db, { fromId: SARA, toId: ME, amountCents: 5000, day: '2026-11-10' }, NOW);
    expect(await settleStep(t.db, NOW)).toEqual({ linked: 1 });
    expect(await saraOwes(t.db)).toBe(0);

    await resetArea(t.db, 'transactions');
    expect(await rowOf(t.db, purchase)).toBeNull();
    expect((await listSettlements(t.db)).map((s) => s.transactionId)).toEqual([null]);
    expect(await saraOwes(t.db)).toBe(0);

    await t.sync([SHOP, PAID], []);
    const [after] = await ids(t.db, -10000);
    expect(after).not.toBe(before);
    expect(await rowOf(t.db, purchase)).toBe(after);
    expect(await loadSharedSwitch(t.db, { kind: 'transaction', id: after })).toMatchObject({ on: true, share: { cents: 5000, ratio: '50 / 50' } });
    expect(await settleStep(t.db, NOW)).toEqual({ linked: 1 });
    expect((await listSettlements(t.db)).map((s) => s.transactionId)).toEqual(await ids(t.db, 5000));
    expect(await saraOwes(t.db)).toBe(0); // no second debt, no second settle-up
  });

  test('two payments that look the same, one of them shared: the first of the two has the split again, the other is not shared', async () => {
    const t = await household();
    await t.sync([SHOP, SHOP], []);
    const purchase = await share(t.db, (await ids(t.db, -10000))[0]);
    await resetArea(t.db, 'transactions');
    await t.sync([SHOP, SHOP], []);
    const [one, two] = await ids(t.db, -10000);
    expect(await rowOf(t.db, purchase)).toBe(one);
    expect(await loadSharedSwitch(t.db, { kind: 'transaction', id: one })).toMatchObject({ on: true });
    expect(await loadSharedSwitch(t.db, { kind: 'transaction', id: two })).toMatchObject({ on: false });
    expect(await saraOwes(t.db)).toBe(5000); // and nobody is led to share it a second time
  });

  test('two shared purchases and one row that fits both: the first takes it, the second the row that comes later', async () => {
    const t = await household();
    await t.sync([SHOP, SHOP], []);
    const both: number[] = [];
    for (const id of await ids(t.db, -10000)) both.push(await share(t.db, id));
    await resetArea(t.db, 'transactions');
    await t.sync([SHOP], []);
    const [one] = await ids(t.db, -10000);
    expect([await rowOf(t.db, both[0]), await rowOf(t.db, both[1])]).toEqual([one, null]);
    await t.sync([SHOP], []);
    expect([await rowOf(t.db, both[0]), await rowOf(t.db, both[1])]).toEqual(await ids(t.db, -10000));
  });

  test('a row that another shared purchase holds is not taken: the equal one beside it is', async () => {
    const t = await household();
    await t.sync([SHOP], []);
    const cut = await share(t.db, (await ids(t.db, -10000))[0]);
    await resetArea(t.db, 'transactions');
    await t.bankRows([{ ...SHOP, named: true }, { ...SHOP, named: true }]);
    const [one, two] = await ids(t.db, -10000);
    const again = await share(t.db, one); // shared before the import was worked through
    await t.sync([], []);
    expect([await rowOf(t.db, again), await rowOf(t.db, cut)]).toEqual([one, two]);
  });

  test.each<[string, TestRow]>([
    ['another day', { ...SHOP, day: '2026-11-04' }], ['another amount', { ...SHOP, cents: -10001 }], ['another shop', { ...SHOP, name: 'Elders' }],
  ])('%s is another payment', async (_what, row) => {
    const t = await household();
    await t.sync([SHOP], []);
    const purchase = await share(t.db, (await ids(t.db, -10000))[0]);
    await resetArea(t.db, 'transactions');
    await t.sync([row], []);
    expect(await rowOf(t.db, purchase)).toBeNull();
  });

  test('a purchase that is not shared is left alone', async () => {
    const t = await household();
    await t.sync([SHOP], []);
    const purchase = await ensurePurchaseForTransaction(t.db, (await ids(t.db, -10000))[0], NOW);
    await resetArea(t.db, 'transactions');
    await t.sync([SHOP], []);
    expect(await rowOf(t.db, purchase)).toBeNull();
  });
});
