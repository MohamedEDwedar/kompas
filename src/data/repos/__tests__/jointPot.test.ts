import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, categories, commitments, incomeSources, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { addDays } from '@/lib/dateMath';
import { insertTransactions, upsertAccount } from '../import';
import { setJoint } from '../joint';
import { loadJoint } from '../jointPot';

// The pot from the bank's rows (C8, J-5): the month of the design, on my phone. 200 on it before; on the 25th I put 900 on it and Sara 700; rent 990 on the 1st, energy 160 on the 5th, groceries 15 a day.
const at = (d: string) => new Date(`${d}T10:00:00Z`);
const NOW = at('2026-10-09'), OWN = 'NL00TEST0000000001', JOINT = 'NL00TEST0000000777', SARA = 'NL00TEST0000000011';
const days = (a: string, b: string): string[] => { const out: string[] = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; };
let made = 0;
async function home() {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const [own, savings, joint] = [await upsertAccount(db, { iban: OWN, provider: 'camt', currency: 'EUR' }), await upsertAccount(db, { iban: 'NL00TEST0000000002', provider: 'camt', currency: 'EUR' }), await upsertAccount(db, { iban: JOINT, provider: 'camt', currency: 'EUR', balanceCents: 42500, balanceAsOf: '2026-10-08' })];
  await db.update(accounts).set({ role: 'savings', inBudget: 0 }).where(eq(accounts.id, savings));
  const housing = (await db.select().from(categories).where(eq(categories.key, CATEGORY_KEY.housing)))[0].id;
  const row = async (day: string, euros: number, o: Partial<typeof transactions.$inferInsert> = {}) => (await insertTransactions(db, [{
    accountId: joint, bookingDate: day, amountCents: Math.round(euros * 100), currency: 'EUR', counterpartyName: 'Shop', counterpartyIban: null, descriptionRaw: 'x', merchantKey: 'name:SHOP', displayName: 'Shop', source: 'camt', dedupeHash: `pot${++made}`, needsReview: 0, createdAt: 't', ...o,
  }])).inserted[0];
  const cost = async (o: Partial<typeof commitments.$inferInsert> = {}) => (await db.insert(commitments).values({ label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryId: housing, confirmed: 1, active: 1, onJoint: 1, merchantKey: `name:C${++made}`, ...o }).returning({ id: commitments.id }))[0].id;
  const load = (now = NOW) => loadJoint(db, now);
  return { db, raw, own, savings, joint, row, cost, load };
}
const MINE = { counterpartyIban: OWN, counterpartyName: 'M. Example', merchantKey: 'transfer:own' }, HERS = { counterpartyIban: SARA, counterpartyName: 'S. Example', merchantKey: `iban:${SARA}` };
/** The month of the design, marked on 1 September; the bank has shown all up to 8 October. */
async function month() {
  const h = await home(), rent = await h.cost(), energy = await h.cost({ label: 'Energy', amountCents: 16000, dueDay: 5 });
  for (const m of ['06', '07', '08', '09']) { await h.row(`2026-${m}-25`, 900, MINE); await h.row(`2026-${m}-25`, 700, HERS); }
  for (const m of ['07', '08', '09', '10']) { await h.row(`2026-${m}-01`, -990, { commitmentId: rent }); await h.row(`2026-${m}-05`, -160, { commitmentId: energy }); }
  for (const d of days('2026-06-25', '2026-10-08')) await h.row(d, -15);
  await setJoint(h.db, h.joint, true, at('2026-09-01'));
  return { ...h, rent, energy };
}
const euros = (c: number | null) => (c == null ? null : c / 100);

test('9 October: 425 left, 185 over on the 25th, and what each of us put in', async () => {
  const h = await month();
  const { pot, names, salary } = (await h.load())!;
  expect([euros(pot.leftCents), euros(pot.overCents), pot.perDayCents, pot.start, pot.until, pot.short, pot.notIn, pot.keptCents]).toEqual([425, 185, 1500, '2026-09-25', '2026-10-25', null, [], 0]);
  expect(pot.puts.map((p) => [names[p.who] ?? p.who, p.due, p.inCents, p.agreedCents])).toEqual([['me', '2026-09-25', 90000, 90000], ['S. Example', '2026-09-25', 70000, 70000]]);
  expect(salary).toBe(false);
});

test('one statement, and without a joint account nothing but that one', async () => {
  const h = await month();
  const count = async (d: typeof h) => { const spy = jest.spyOn(d.raw, 'prepare'); const r = await d.load(); const n = spy.mock.calls.length; spy.mockRestore(); return [r === null, n]; };
  expect(await count(h)).toEqual([false, 1]);
  await setJoint(h.db, h.joint, false, NOW);
  expect(await count(h)).toEqual([true, 1]); // the owner's alone now
  const other = await home();
  expect(await count(other as typeof h)).toEqual([true, 1]);
  await setJoint(other.db, other.savings, true, NOW); // a joint savings account is no pot of bills
  expect(await count(other as typeof h)).toEqual([true, 1]);
});

test('the bank\'s balance is of the day on which it was read', async () => {
  const h = await month();
  await h.db.update(accounts).set({ balanceAsOf: '2026-10-08T22:30:00.000Z' }).where(eq(accounts.id, h.joint)); // half past twelve at night here
  expect((await h.load())!.balance).toEqual({ day: '2026-10-09', cents: 42500 });
  await h.db.update(accounts).set({ balanceCents: null }).where(eq(accounts.id, h.joint));
  const { balance, pot } = (await h.load())!;
  expect([balance, pot.leftCents, pot.until]).toEqual([null, null, '2026-10-25']);
});

describe('its bills', () => {
  const left = async (h: Awaited<ReturnType<typeof month>>, now?: Date) => euros((await h.load(now))!.pot.leftCents);
  test('one that is behind us and was not booked comes off; one that an account of my own paid does not', async () => {
    const h = await month();
    await h.db.delete(transactions).where(eq(transactions.commitmentId, h.energy));
    expect([await left(h), (await h.load())!.bills.map((b) => [b.label, b.day])]).toEqual([265, [['Energy', '2026-10-05'], ['Rent', '2026-11-01'], ['Energy', '2026-11-05']]]);
    await h.row('2026-10-05', -160, { commitmentId: h.energy, accountId: h.own });
    expect(await left(h)).toBe(425);
  });
  test('one typed by hand, which the bank never shows: until the balance is of a later day', async () => {
    const h = await month();
    await h.cost({ label: 'Garage', amountCents: 8000, dueDay: 7, merchantKey: null });
    expect(await left(h)).toBe(425);
    await h.db.update(accounts).set({ balanceAsOf: '2026-10-06' }).where(eq(accounts.id, h.joint));
    expect(await left(h)).toBe(425 - 80 - 30); // the groceries of the 7th and the 8th are not in that balance either
  });
  test('a yearly one: its part is kept back from the month of the mark on; a cost of mine is no bill of it', async () => {
    const h = await month();
    await h.cost({ label: 'Tax', amountCents: 60000, cadence: 'yearly', dueMonth: 6 });
    await h.cost({ label: 'Phone', amountCents: 5000, dueDay: 20, onJoint: 0 });
    const { pot } = (await h.load())!;
    expect([euros(pot.keptCents), euros(pot.leftCents)]).toEqual([100, 325]); // September's month and this one
  });
});

describe('what comes and goes', () => {
  test('from my savings, or to them: no part of what I put in, and no pace', async () => {
    const h = await month(), SAVINGS = { counterpartyIban: 'NL00TEST0000000002', counterpartyName: 'M. Example', merchantKey: 'transfer:own' };
    await h.row('2026-10-02', 1000, SAVINGS);
    await h.row('2026-10-03', -1000);
    await h.row('2026-10-06', -350, SAVINGS);
    const { pot } = (await h.load())!;
    expect([pot.puts[0].inCents, pot.perDayCents]).toEqual([90000, 1500]);
  });
  test('Sara takes 100 out: that is no spending; money back from a shop lowers what was spent', async () => {
    const h = await month();
    await h.row('2026-10-04', -100, HERS);
    expect((await h.load())!.pot.perDayCents).toBe(1500);
    await h.row('2026-10-04', -140);
    expect((await h.load())!.pot.perDayCents).toBe(2500);
    await h.row('2026-10-07', 140);
    expect((await h.load())!.pot.perDayCents).toBe(1500);
  });
  test('a shop that is paid by its account and pays something back is nobody who puts money on it', async () => {
    const h = await month(), SHOP = { counterpartyIban: 'NL00TEST0000000055', counterpartyName: 'Webshop', merchantKey: 'iban:NL00TEST0000000055' };
    await h.row('2026-10-02', -140, SHOP);
    await h.row('2026-10-06', 30, SHOP);
    const { pot } = (await h.load())!;
    expect([pot.puts.length, pot.perDayCents]).toEqual([2, Math.round((14 * 1500 + 11000) / 14)]);
  });
  test('an allowance that comes in on it every month is counted on, until it is there; a salary is said', async () => {
    const h = await month();
    const [{ id }] = await h.db.insert(incomeSources).values({ label: 'Allowance', amountCents: 30000, cadence: 'monthly', dayOfMonth: 20, confirmed: 1, active: 1, onJoint: 1, merchantKey: 'iban:NL00TEST0000000066', detectedJson: '{"kind":"benefit_or_allowance"}' }).returning({ id: incomeSources.id });
    const FIRM = { counterpartyIban: 'NL00TEST0000000066', counterpartyName: 'Example Fund B.V.', merchantKey: 'iban:NL00TEST0000000066', incomeSourceId: id };
    await h.row('2026-08-20', 300, FIRM);
    await h.row('2026-09-20', 300, FIRM);
    const first = (await h.load())!;
    expect([euros(first.pot.leftCents), first.pot.puts.length, first.salary]).toEqual([725, 2, false]);
    await h.row('2026-10-08', 300, FIRM); // twelve days early is another one; ten is this one
    expect(euros((await h.load())!.pot.leftCents)).toBe(725);
    await h.db.update(transactions).set({ bookingDate: '2026-10-10' }).where(eq(transactions.bookingDate, '2026-10-08'));
    expect(euros((await h.load(at('2026-10-10')))!.pot.leftCents)).toBe(410); // in the balance by then, which this test leaves as it is; a day of groceries gone
    await h.db.update(incomeSources).set({ detectedJson: null }); // nothing known: a firm that pays every month pays a salary
    expect((await h.load())!.salary).toBe(true);
  });
  test('two joint accounts are one pot, with the older day; money between them is nothing', async () => {
    const h = await month();
    const second = await upsertAccount(h.db, { iban: 'NL00TEST0000000778', provider: 'camt', currency: 'EUR', balanceCents: 10000, balanceAsOf: '2026-10-07' });
    await setJoint(h.db, second, true, at('2026-09-01'));
    await h.row('2026-10-06', -100, { counterpartyIban: 'NL00TEST0000000778', merchantKey: 'transfer:own', counterpartyName: 'S. Example' });
    await h.row('2026-10-06', 100, { accountId: second, counterpartyIban: JOINT, merchantKey: 'transfer:own', counterpartyName: 'S. Example' });
    const { balance, pot } = (await h.load())!;
    expect([balance, pot.perDayCents, pot.puts.map((p) => p.inCents)]).toEqual([{ day: '2026-10-07', cents: 52500 }, 1500, [90000, 70000]]);
  });
});
