import { makeTestDb } from '@/data/__tests__/testDb';
import { eq } from 'drizzle-orm';
import { seedTaxonomy } from '@/data/seed';
import { accounts, calendarEvents, categories, commitments, incomeSources, liabilities, liabilityPurchases, shareSplits, transactions, wishlist } from '@/data/schema';
import type { CycleQuantities } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';
import { DUE_DAYS, ordinaryPerDayCents } from '@/engine/due';
import { addMember, createHouseholdRow } from '@/sharing/repo';
import { addDays } from '@/lib/dateMath';
import { loadAgenda } from '@/services/agenda/load';
import { addPurchase, setBalance } from '../liabilities';
import { loadDue } from '../payments';
import { setSetting } from '../settings';

const at = (day: string) => new Date(`${day}T12:00:00+02:00`);
const NOW = at('2026-09-13');
// T7-h: the daily allowance of `before` days up to the period's end and `after` days past it, in a period of `days` days (C-17: its own pace; here with the same income and costs).
const allowance = ({ q, cycle }: { q: CycleQuantities; cycle: Cycle }, before: number, after: number, days = cycle.days) => q.perDayCents * before + ordinaryPerDayCents(q, days) * after;

async function setup(payday: number | null = 24) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  if (payday != null) await setSetting(db, 'payday', payday);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 500000, createdAt: 't' }).returning({ id: accounts.id });
  const cost = async (label: string, amountCents: number, cadence: 'monthly' | 'quarterly' | 'yearly', dueDay: number, dueMonth: number | null, o: Partial<typeof commitments.$inferInsert> = {}) =>
    (await db.insert(commitments).values({ label, amountCents, cadence, dueDay, dueMonth, categoryId: cat.wonen, confirmed: 1, active: 1, ...o }).returning({ id: commitments.id }))[0].id;
  let n = 0;
  const booked = async (date: string, cents: number, o: Partial<typeof transactions.$inferInsert> = {}) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate: date, amountCents: cents, descriptionRaw: `t${n}`, merchantKey: `name:t${n}`, source: 'camt', dedupeHash: `h${n}`, createdAt: 't', ...o });
  };
  const income = async (o: Partial<typeof incomeSources.$inferInsert> = {}) =>
    (await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1, ...o }).returning({ id: incomeSources.id }))[0].id;
  return { db, cost, booked, income };
}

test('the Due list and the Agenda show the same payments on the same days with the same amounts (without calendar reminders)', async () => {
  const { db, cost, booked, income } = await setup();
  await income();
  const rent = await cost('Huur', 100000, 'monthly', 24, null);
  await cost('Water', 2900, 'quarterly', 1, 10);
  await cost('Opstal', 36000, 'yearly', 5, 11);
  await cost('Oude gym', 2500, 'monthly', 20, null, { endDate: '2026-08-31' }); // ended
  await cost('Energie', 14500, 'monthly', 1, null, { endDate: '2026-11-15', noticeDays: 30 }); // notice 16 Oct
  await cost('Vakantie', 120000, 'yearly', 1, 10, { merchantKey: 'provision:1', detectedJson: '{"origin":"provision"}', reserveCents: 10000 }); // converted
  const paid = await cost('Odido', 2700, 'monthly', 15, null);
  await booked('2026-09-10', -2700, { commitmentId: paid });
  await createHouseholdRow(db, { name: 'Thuis', myMemberId: 'me', now: NOW });
  for (const id of ['me', 'sa']) await addMember(db, { id, name: id, color: 'brand', publicKey: 'AAAA', joinedAt: '2026-01-01T09:00:00.000Z' });
  await db.insert(shareSplits).values({ shareId: 's1', kind: 'commitment', label: 'Internet', amountCents: 5000, payerId: 'sa', mode: 'equal', since: '2026-02-01', cadence: 'monthly', dueDay: 2, dueMonth: null, categoryKey: 'wonen' });
  const [{ id: klarna }] = await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 20600, currentBalanceCents: 20600, updatedAt: 't' }).returning({ id: liabilities.id });
  await db.insert(liabilityPurchases).values({ liabilityId: klarna, merchant: 'Zalando', amountCents: 20600, plan: 'financing', instalments: 2, remainingCents: 20600, source: 'mail', createdAt: 't', scheduleJson: JSON.stringify([{ due: '2026-10-05', amountCents: 10300 }, { due: '2026-12-05', amountCents: 10300 }]) });
  await db.insert(liabilities).values({ label: 'Lening', provider: 'other', openingBalanceCents: 100000, currentBalanceCents: 100000, instalmentCents: 5000, dueDay: 10, updatedAt: 't' });
  await db.insert(calendarEvents).values({ label: 'Aangifte', month: 10, day: 1, kind: 'admin' });

  const agenda = await loadAgenda(db, NOW);
  const until = addDays(agenda.today, DUE_DAYS);
  const rows = (l: { key: string; day: string; amountCents: number | null }[]) => l.map((p) => [p.key, p.day, p.amountCents]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const { items } = await loadDue(db, NOW);
  expect(rows(items)).toEqual(rows(agenda.payments.filter((p) => p.target.type !== 'calendar' && p.day <= until)));
  // not vacuous: every kind of row is there, the ended cost is not, nor the paid day
  expect(agenda.payments.some((p) => p.target.type === 'calendar')).toBe(true);
  expect([...new Set(items.map((x) => x.label))].sort()).toEqual(['Energie', 'Huur', 'Internet', 'Klarna', 'Lening', 'Odido', 'Opstal', 'Vakantie', 'Water']);
  expect(items.find((x) => x.label === 'Odido')!.day).toBe('2026-10-15'); // 15 Sep is paid by the debit of the 10th
  expect(items.some((x) => x.source === 'contract_notice')).toBe(true);
  expect(items.find((x) => x.label === 'Internet')).toMatchObject({ amountCents: 2500, target: { id: expect.any(Number) } });
  expect(items.find((x) => x.label === 'Internet')!.target.id).toBeLessThan(0);
  expect(rent).toBeGreaterThan(0);
});

test('left after counts from the balance and the daily allowance behind Left to spend', async () => {
  const { db, cost, income } = await setup();
  await income();
  await cost('Huur', 100000, 'monthly', 24, null);
  const { items, balanceNowCents, q, cycle } = await loadDue(db, NOW);
  expect(balanceNowCents).toBe(500000);
  expect(cycle).toMatchObject({ start: '2026-08-24', end: '2026-09-23' });
  expect(items.map((x) => x.day)).toEqual(['2026-09-24', '2026-10-24']);
  expect(items[0].leftAfterCents).toBe(500000 + 300000 - 100000 - allowance({ q, cycle }, 11, 0));
});

test('no payday and no balance: a calendar-month period, nothing breaks', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const r = await loadDue(db, NOW);
  expect(r.items).toEqual([]);
  expect(r.cycle.source).toBe('calendar');
  expect(r.balanceNowCents).toBeNull();
});

// T6-a: a salary that came early is in the balance already, so "Left after" does not add its payday again.
describe('an early salary', () => {
  const rent = async (s: Awaited<ReturnType<typeof setup>>) => { await s.cost('Huur', 100000, 'monthly', 1, null); };
  const left = async (db: Awaited<ReturnType<typeof setup>>['db'], today: string) => {
    const r = await loadDue(db, at(today));
    return { first: r.items[0].leftAfterCents, second: r.items[1].leftAfterCents, days: r.items.map((x) => x.day), allowance: (before: number, after = 0, of?: number) => allowance(r, before, after, of) };
  };

  test.each([['2026-09-22', 9], ['2026-09-23', 8], ['2026-09-24', 7]])('booked on the 22nd, today %s: the salary of the 24th adds nothing, the next one counts', async (today, days) => {
    const s = await setup();
    const id = await s.income();
    await rent(s);
    await s.booked('2026-09-22', 300000, { incomeSourceId: id });
    const r = await left(s.db, today);
    expect(r.days.slice(0, 2)).toEqual(['2026-10-01', '2026-11-01']);
    expect(r.first).toBe(500000 - 100000 - r.allowance(days));
    expect(r.second).toBe(500000 + 300000 - 200000 - r.allowance(days + 23, 8, 31)); // the period ends 23 October
  });

  test('not early: last month\'s salary on its day, this one not in: the payday counts', async () => {
    const s = await setup();
    const id = await s.income();
    await rent(s);
    await s.booked('2026-08-24', 300000, { incomeSourceId: id });
    const r = await left(s.db, '2026-09-22');
    expect(r.first).toBe(500000 + 300000 - 100000 - r.allowance(2, 7, 30));
  });

  test('not the main income: it is in the balance too (C-13)', async () => {
    const s = await setup();
    const id = await s.income({ isPrimary: 0 });
    await rent(s);
    await s.booked('2026-09-22', 300000, { incomeSourceId: id });
    const r = await left(s.db, '2026-09-22');
    expect(r.first).toBe(500000 - 100000 - r.allowance(2, 7, 30));
  });

  test('a calendar-month period: the income of the 2nd that came on the 1st is in the balance (C-13)', async () => {
    const s = await setup(null);
    const id = await s.income({ dayOfMonth: 2 });
    await rent(s);
    await s.booked('2026-09-01', 300000, { incomeSourceId: id });
    const { items, q } = await loadDue(s.db, at('2026-09-01'));
    expect(items[0].day).toBe('2026-09-01');
    expect(items[1].leftAfterCents).toBe(500000 - 200000 - q.perDayCents * 30);
  });
});

// T6-d: a debit pays the due day it is near, not every day of its period (payday 24).
describe('a fixed cost paid around payday', () => {
  const days = async (s: Awaited<ReturnType<typeof setup>>, today: string) => (await loadDue(s.db, at(today))).items.map((x) => x.day);
  const paid = async (s: Awaited<ReturnType<typeof setup>>, dueDay: number, ...debits: string[]) => {
    const id = await s.cost('Huur', 100000, 'monthly', dueDay, null, { merchantKey: 'name:huur' });
    for (const d of debits) await s.booked(d, -100000, { commitmentId: id });
  };

  test('due the 24th, debited the 23rd: the 24th is not listed, on the 23rd nor on the 24th', async () => {
    const s = await setup();
    await paid(s, 24, '2026-09-23');
    for (const today of ['2026-09-23', '2026-09-24']) expect((await days(s, today))[0]).toBe('2026-10-24');
  });
  test('due Saturday 23 January, booked Monday the 25th: 23 February is listed', async () => {
    const s = await setup();
    await paid(s, 23, '2027-01-25');
    expect((await days(s, '2027-01-26'))[0]).toBe('2027-02-23');
  });
  test('salary early on Friday 22 January: one debit hides 23 January, not 23 February too', async () => {
    const s = await setup();
    await s.booked('2027-01-22', 300000, { incomeSourceId: await s.income() });
    await paid(s, 23, '2027-01-22');
    const { cycle, items } = await loadDue(s.db, at('2027-01-22'));
    expect(cycle).toMatchObject({ start: '2027-01-22', end: '2027-02-23' });
    expect(items.map((x) => x.day)).toEqual(['2027-02-23', '2027-03-23']);
  });
  test('two debits pay their two days', async () => {
    const s = await setup();
    await paid(s, 23, '2027-01-25', '2027-02-22');
    expect((await days(s, '2027-02-22'))[0]).toBe('2027-03-23');
  });
});

// T6-e: a bill of the last 7 days that is not booked yet is still in the balance: every "Left after" takes it off.
describe('a bill that has passed and is not booked yet', () => {
  // Rent due Saturday 24 October 2026. The next row is 24 November, with one salary before it.
  const rent = async (today: string, o: Partial<typeof commitments.$inferInsert> = { merchantKey: 'name:huur' }, debit?: string) => {
    const s = await setup();
    await s.income();
    const id = await s.cost('Huur', 100000, 'monthly', 24, null, o);
    if (debit) await s.booked(debit, -100000, { commitmentId: id });
    const r = await loadDue(s.db, at(today));
    expect(r.items[0].day).toBe('2026-11-24');
    return { left: r.items[0].leftAfterCents, allowance: (before: number) => allowance(r, before, 0) };
  };

  test('booked on Monday, seen on Sunday: taken off', async () => {
    const r = await rent('2026-10-25');
    expect(r.left).toBe(500000 + 300000 - 200000 - r.allowance(30));
  });
  test('once booked it is not taken off again', async () => {
    const r = await rent('2026-10-26', { merchantKey: 'name:huur' }, '2026-10-26');
    expect(r.left).toBe(500000 + 300000 - 100000 - r.allowance(29));
  });
  test('after 8 days: nothing, the app asks about it then', async () => {
    const r = await rent('2026-11-01');
    expect(r.left).toBe(500000 + 300000 - 100000 - r.allowance(23));
  });
  test('a cost typed by hand never gets a debit: nothing', async () => {
    const r = await rent('2026-10-25', {});
    expect(r.left).toBe(500000 + 300000 - 100000 - r.allowance(30));
  });
  test('an estimate: nothing', async () => {
    const r = await rent('2026-10-25', { merchantKey: 'provision:1', detectedJson: '{"origin":"provision"}' });
    expect(r.left).toBe(500000 + 300000 - 100000 - r.allowance(30));
  });
});

// T5-f with T6-e: a quarterly or yearly bill that is not booked comes off for 14 days.
describe('an unbooked quarterly or yearly bill', () => {
  const left = async (cadence: 'quarterly' | 'yearly', today: string) => {
    const s = await setup();
    await s.cost('Water', 100000, cadence, 24, 10, { merchantKey: 'name:water' });
    await s.cost('Sport', 2900, 'monthly', 1, null);
    const { items, q } = await loadDue(s.db, at(today));
    expect(items[0].day).toBe('2026-12-01');
    return { left: items[0].leftAfterCents, perDay: q.perDayCents };
  };

  test.each(['quarterly', 'yearly'] as const)('%s: still taken off 14 days after its day, not 15', async (cadence) => {
    const last = await left(cadence, '2026-11-07');
    expect(last.left).toBe(500000 - 100000 - 2900 - last.perDay * 24);
    const out = await left(cadence, '2026-11-08');
    expect(out.left).toBe(500000 - 2900 - out.perDay * 23);
  });
});

// T5-f, in the list itself: a quarterly bill of 24 October and its debit.
test.each([['13 days before: paid, nothing open', '2026-10-11', '2027-01-24', 0], ['15 days before: not its debit', '2026-10-09', '2026-10-24', 100000]] as const)('a quarterly debit %s', async (_name, debit, first, open) => {
  const s = await setup();
  const id = await s.cost('Water', 100000, 'quarterly', 24, 10, { merchantKey: 'name:water' });
  await s.booked(debit, -100000, { commitmentId: id });
  const before = await loadDue(s.db, at('2026-10-20'), 120);
  expect(before.items[0].day).toBe(first);
  const after = await loadDue(s.db, at('2026-10-25'), 120);
  expect(after.openCents).toBe(open);
});

// T7-d through the database: the balance says nothing about a new order.
describe('pay-later orders', () => {
  const order = async (s: Awaited<ReturnType<typeof setup>>, merchant: string, firstDue: string) =>
    addPurchase(s.db, { provider: 'klarna', merchant, amountCents: 10000, plan: 'pay_later_30', categoryId: null, firstDue, date: '2026-10-08' });
  const owed = async (s: Awaited<ReturnType<typeof setup>>, today: string) => (await loadDue(s.db, at(today))).items.filter((x) => x.source === 'outstanding').map((x) => [x.day, x.amountCents]);

  test('the owner typed a balance of 0 and a new order comes: listed', async () => {
    const s = await setup();
    await order(s, 'Coolblue', '2026-09-20');
    const [l] = await s.db.select().from(liabilities);
    await setBalance(s.db, l.id, 0, null, null);
    await order(s, 'Zalando', '2026-11-07');
    expect(await owed(s, '2026-10-08')).toContainEqual(['2026-11-07', 10000]);
  });

  // T7-e: rows after it still take it off while its order is open. Due Saturday 24 October.
  const saturday = async (remainingCents: number) => {
    const s = await setup();
    await s.cost('Sport', 2900, 'monthly', 1, null);
    const [{ id }] = await s.db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 10000, currentBalanceCents: remainingCents, updatedAt: 't' }).returning({ id: liabilities.id });
    await s.db.insert(liabilityPurchases).values({ liabilityId: id, merchant: 'Zalando', amountCents: 10000, plan: 'pay_later_30', firstDue: '2026-10-24', instalments: 1, remainingCents, source: 'mail', createdAt: 't' });
    const { items, q, openCents } = await loadDue(s.db, at('2026-10-25'));
    return { days: items.map((x) => x.day).slice(0, 1), left: items[0].leftAfterCents, openCents, perDay: q.perDayCents };
  };
  test('a part due Saturday, seen on Sunday: off every left after', async () => {
    const r = await saturday(10000);
    expect(r.days).toEqual(['2026-11-01']);
    expect([r.openCents, r.left]).toEqual([10000, 500000 - 10000 - 2900 - r.perDay * 7]);
  });
  test('paid on Monday: its order is closed, nothing comes off', async () => {
    const r = await saturday(0);
    expect([r.openCents, r.left]).toEqual([0, 500000 - 2900 - r.perDay * 7]);
  });
});

// T7-h: 22 October with € 255 left and 2 days to go: the rows of the next period, of 31 days, take that period's own amount per day (C-17).
describe('the daily allowance past the period', () => {
  const run = async (spent: number) => {
    const s = await setup();
    await s.income({ amountCents: 330000 });
    await s.cost('Huur', 100000, 'monthly', 1, null);
    const [cat] = await s.db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'boodschappen'));
    await s.booked('2026-10-05', -spent, { categoryId: cat.id });
    const { items, q } = await loadDue(s.db, at('2026-10-22'));
    expect(items[0].day).toBe('2026-11-01');
    return { q, left: items[0].leftAfterCents };
  };

  test('€ 255 left: 127,50 for today and the 23rd, then 74,19', async () => {
    const r = await run(204500);
    expect([r.q.safeCents, r.q.perDayCents]).toEqual([25500, 12750]);
    expect(r.left).toBe(500000 + 330000 - 100000 - 25500 - 7419 * 8);
  });
  test('overspent: nothing for this period, the ordinary amount after it', async () => {
    const r = await run(300000);
    expect([r.q.safeCents < 0, r.q.perDayCents]).toEqual([true, 0]);
    expect(r.left).toBe(500000 + 330000 - 100000 - 7419 * 8);
  });
});

// T7-l: what is late at one provider is at most what the provider is known to be owed.
test('a late part comes off no more than the known balance: a typed 0 ends it', async () => {
  const s = await setup();
  await s.cost('Sport', 2900, 'monthly', 1, null);
  const id = await addPurchase(s.db, { provider: 'klarna', merchant: 'Zalando', amountCents: 10000, plan: 'pay_later_30', categoryId: null, firstDue: '2026-10-24', date: '2026-10-01' });
  expect(id).toBeGreaterThan(0);
  const [l] = await s.db.select().from(liabilities);
  const open = async () => (await loadDue(s.db, at('2026-10-25'))).openCents;
  await setBalance(s.db, l.id, 4000, null, null);
  expect(await open()).toBe(4000);
  await setBalance(s.db, l.id, 0, null, null);
  expect(await open()).toBe(0);
});

// T7-m: a yearly income and a second four-weekly payment belong to this period only, not to the amount per day of a later one.
describe('the ordinary amount per day leaves out what only this period has', () => {
  // From the row of 24 December to the one of 24 January: both past the period that ends on 23 December.
  const between = async (extra?: Partial<typeof incomeSources.$inferInsert>) => {
    const s = await setup();
    await s.income({ amountCents: 330000 });
    if (extra) await s.income({ isPrimary: 0, ...extra });
    await s.cost('Huur', 100000, 'monthly', 24, null);
    const { items } = await loadDue(s.db, at('2026-12-01'));
    expect(items.map((x) => x.day)).toEqual(['2026-12-24', '2027-01-24']);
    return items[1].leftAfterCents! - items[0].leftAfterCents!;
  };

  test('a 13th month of € 2.450 in December does not change the row of 24 January', async () => {
    expect(await between({ label: '13e maand', amountCents: 245000, cadence: 'yearly', month: 12, dayOfMonth: 20 })).toBe(await between());
  });
  test('four-weekly, twice in this period: the second payment is not in a later day\'s amount', async () => {
    const s = await setup();
    await s.income({ amountCents: 200000, cadence: 'fourweekly', anchorDate: '2026-11-25', dayOfMonth: null });
    await s.cost('Huur', 100000, 'monthly', 24, null);
    const { items, q } = await loadDue(s.db, at('2026-12-01'));
    expect(q.incomeExpectedCents).toBe(400000); // 25 November and 23 December
    const next = Math.round((q.safeCents + q.variableSpentCents - 200000) / 31); // the days of the next one (C-17)
    // 24 December to 23 January brings one payment (20 January).
    expect(items[1].leftAfterCents! - items[0].leftAfterCents!).toBe(200000 - 100000 - next * 31);
  });
});

// Clarity C7, P-11: a thing marked bought is still on the account until its debit comes.
test('a thing marked bought and not debited comes off every left after; once its debit is linked it does not', async () => {
  const s = await setup();
  await s.cost('Sport', 2900, 'monthly', 1, null);
  const read = async () => { const { items, q, openCents } = await loadDue(s.db, at('2026-10-25')); return [openCents, items[0].leftAfterCents! + q.perDayCents * 7]; };
  expect(await read()).toEqual([0, 500000 - 2900]);
  const [{ id }] = await s.db.insert(wishlist).values({ label: 'Jas', amountCents: 40000, createdAt: '2026-10-01T10:00:00.000Z', decideAfter: '2026-10-08', status: 'bought', decidedAt: '2026-10-24T10:00:00.000Z' }).returning({ id: wishlist.id });
  expect(await read()).toEqual([40000, 500000 - 40000 - 2900]);
  await s.booked('2026-10-25', -40000);
  const [tx] = await s.db.select({ id: transactions.id }).from(transactions);
  await s.db.update(wishlist).set({ transactionId: tx.id }).where(eq(wishlist.id, id));
  expect((await read())[0]).toBe(0);
});

// C-18: payday starts a new period, and the debit is still not in.
test('a thing marked bought comes off for fourteen days whatever the period, and as long as its own period lasts', async () => {
  const s = await setup();
  const open = async (today: string) => (await loadDue(s.db, at(today))).openCents;
  await s.db.insert(wishlist).values({ label: 'Bank', amountCents: 80000, createdAt: '2026-10-01T10:00:00.000Z', decideAfter: '2026-10-08', status: 'bought', decidedAt: '2026-10-23T10:00:00.000Z' });
  expect([await open('2026-10-23'), await open('2026-10-24'), await open('2026-11-06'), await open('2026-11-07')]).toEqual([80000, 80000, 80000, 0]);
  await s.db.update(wishlist).set({ decidedAt: '2026-10-25T10:00:00.000Z' });
  expect([await open('2026-11-20'), await open('2026-11-24')]).toEqual([80000, 0]);
});
