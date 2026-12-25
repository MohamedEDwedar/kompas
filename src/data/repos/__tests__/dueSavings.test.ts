import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, categories, commitments, goals, incomeSources, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { loadDue } from '../payments';
import { setSetting } from '../settings';

// C6 M-3: the savings amount comes off Left to spend, and Kompas asks to move it on payday; "Left after" kept it on the account, so on the page that must say
// "Not enough" every row was a month's savings too high after this period's transfer, and two after the next.
const at = (day: string) => new Date(`${day}T12:00:00+02:00`);
const SAVINGS = 'NL00TEST0000000099';

/** Salary 3.000 on the 24th, rent 1.000 on the 1st, a subscription of 10 on payday, 200 a month to savings, 2.000 on the account. */
async function household(o: { monthly?: number; second?: number; balance?: number | null } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: o.balance === undefined ? 200000 : o.balance, createdAt: 't' }).returning({ id: accounts.id });
  await db.insert(accounts).values({ provider: 'x', iban: SAVINGS, name: 'S', role: 'savings', inBudget: 0, balanceCents: 50000, createdAt: 't' });
  await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 });
  await db.insert(goals).values({ label: 'Buffer', targetCents: 500000, monthlyContributionCents: o.monthly ?? 20000, isBuffer: 1, active: 1 });
  if (o.second) await db.insert(goals).values({ label: 'Fiets', targetCents: 100000, monthlyContributionCents: o.second, isBuffer: 0, active: 1 });
  for (const [label, amountCents, dueDay] of [['Huur', 100000, 1], ['Krant', 1000, 24]] as const) await db.insert(commitments).values({ label, amountCents, cadence: 'monthly', dueDay, categoryId: cat.wonen, confirmed: 1, active: 1 });
  let n = 0;
  const moved = async (bookingDate: string, cents: number, counterpartyIban = SAVINGS, key = 'overboeking') => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate, amountCents: -cents, descriptionRaw: 'x', merchantKey: 'transfer:own', counterpartyIban, categoryId: cat[key], source: 'camt', dedupeHash: `h${n}`, createdAt: 't' });
  };
  const left = async (today: string) => {
    const r = await loadDue(db, at(today));
    return { perDay: r.q.perDayCents, rows: Object.fromEntries(r.items.map((i) => [i.day, i.leftAfterCents])) };
  };
  return { moved, left };
}

test('what is still to be moved in this period comes off from today on, and the amount again on the next payday', async () => {
  const s = await household();
  const { perDay, rows } = await s.left('2026-09-28');
  expect(perDay).toBe(Math.round((300000 - 101000 - 20000) / 26));
  expect(rows['2026-10-01']).toBe(200000 - 100000 - 3 * perDay - 20000);
  expect(rows['2026-10-24']).toBe(200000 + 300000 - 101000 - 26 * perDay - 20000 - 20000);
});

test('once the transfer is booked it does not come off again; the next one still does', async () => {
  const s = await household();
  const before = (await s.left('2026-09-28')).rows;
  await s.moved('2026-09-25', 20000);
  const after = (await s.left('2026-09-28')).rows;
  for (const day of Object.keys(before)) expect([day, after[day]! - before[day]!]).toEqual([day, 20000]);
});

test.each<[string, [string, number, string?][], number]>([
  ['a part of it moved: the rest', [['2026-09-25', 5000]], 15000],
  ['in two parts', [['2026-09-25', 5000], ['2026-09-27', 15000]], 0],
  ['more than was asked: nothing now, and it is no advance on the next', [['2026-09-25', 50000]], 0],
  ['moved in the period before: this one is still asked for', [['2026-09-23', 20000]], 20000],
  ['a transfer to somebody else is no saving', [['2026-09-25', 20000, 'NL00TEST0000000055']], 20000],
])('%s', async (_name, transfers, off) => {
  const s = await household();
  for (const [day, cents, iban] of transfers) await s.moved(day, cents, iban);
  const { perDay, rows } = await s.left('2026-09-28');
  expect(rows['2026-10-01']).toBe(200000 - 100000 - 3 * perDay - off);
  expect(rows['2026-10-24']).toBe(200000 + 300000 - 101000 - 26 * perDay - off - 20000);
});

// A savings account is often not in Kompas at all: banks do not share it. Its transfer is then known by the category that the owner or the app gave it.
test('a transfer filed under Savings is one too, whatever account it goes to; money that comes back is none', async () => {
  const s = await household();
  await s.moved('2026-09-25', 20000, 'NL00TEST0000000055', 'sparen');
  await s.moved('2026-09-26', -15000, 'NL00TEST0000000055', 'sparen');
  const { perDay, rows } = await s.left('2026-09-28');
  expect(rows['2026-10-01']).toBe(200000 - 100000 - 3 * perDay);
});

test('on payday itself it comes off that day: a row of today takes it', async () => {
  const s = await household();
  const { rows } = await s.left('2026-10-24');
  expect(rows['2026-10-24']).toBe(200000 - 1000 - 20000);
});

test('every goal that asks for an amount counts, as in Left to spend; without one nothing comes off, and without a balance there is nothing to say', async () => {
  const two = await (await household({ second: 5000 })).left('2026-09-28');
  expect(two.rows['2026-10-01']).toBe(200000 - 100000 - 3 * two.perDay - 25000);
  const none = await (await household({ monthly: 0 })).left('2026-09-28');
  expect(none.rows['2026-10-24']).toBe(200000 + 300000 - 101000 - 26 * none.perDay);
  expect((await (await household({ balance: null })).left('2026-09-28')).rows['2026-10-01']).toBeNull();
});
