import { and, eq, isNotNull } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, bankConnections, categories, commitments, incomeSources, liabilities, liabilityPurchases, shareSettlements, shareSplits, transactions, wishlist } from '@/data/schema';
import { loadAffordFacts } from '@/data/repos/afford';
import { loadDue } from '@/data/repos/payments';
import { setSetting } from '@/data/repos/settings';
import { affordAnswer, affordView, type AffordReady, type AffordRequest, type AffordResult, type AffordView } from '@/engine/afford';
import { leftAfterOn } from '@/engine/due';
import { lateIncomeCents } from '@/engine/incomeDay';
import { addDays } from '@/lib/dateMath';
import { addMember, createHouseholdRow } from '@/sharing/repo';

// A household for the tests of "Can I afford it?": payday 24, one account, a salary, and what each test adds. Cents. Its balance is of the day before the
// day that is asked about, or of that day itself with `read: 0`, as after a sync this morning; `asOf` fixes it.
export const at = (day: string) => new Date(`${day}T12:00:00+02:00`);
type Cost = Partial<typeof commitments.$inferInsert>;

export async function affordHome(o: { balance?: number | null; payday?: number | null; salary?: number | null; asOf?: string; read?: 0 | 1 } = {}) {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const { balance = 0, payday = 24, salary = 300000 } = o;
  if (payday != null) await setSetting(db, 'payday', payday);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: balance, balanceAsOf: balance == null ? null : o.asOf ?? '2026-10-13', createdAt: 't' }).returning({ id: accounts.id });
  let n = 0;
  const booked = async (day: string, cents: number, tx: Partial<typeof transactions.$inferInsert> = {}) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate: day, amountCents: cents, descriptionRaw: `t${n}`, merchantKey: `name:t${n}`, source: 'camt', dedupeHash: `h${n}`, createdAt: 't', ...tx });
  };
  const income = async (i: Partial<typeof incomeSources.$inferInsert> = {}) =>
    (await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1, ...i }).returning({ id: incomeSources.id }))[0].id;
  let shares = 0;
  const salaryId = salary == null ? null : await income({ amountCents: salary });
  return {
    db, raw, cat, booked, income,
    /** The balance is of the day before `today` (`read`). */
    fresh: async (today: string) => { if (!o.asOf) await db.update(accounts).set({ balanceAsOf: addDays(today, -(o.read ?? 1)) }).where(and(eq(accounts.id, accountId), isNotNull(accounts.balanceCents))); },
    /** Money from the employer that is no salary: the bank ties it to the salary all the same. */
    fromEmployer: (day: string, cents: number) => booked(day, cents, { incomeSourceId: salaryId }),
    /** A thing marked bought on `day`, its debit not in. */
    bought: async (cents: number, day: string) => { await db.insert(wishlist).values({ label: 'Bank', amountCents: cents, createdAt: '2026-09-01T10:00:00.000Z', decideAfter: '2026-09-08', status: 'bought', decidedAt: `${day}T10:00:00.000Z` }); },
    /** The salary, booked on these days. */
    paid: async (...days: string[]) => { for (const d of days) await booked(d, salary!, { incomeSourceId: salaryId }); },
    /** The account is read from a bank, whose consent runs to `validUntil`. */
    connect: async (validUntil = '2027-01-01') => {
      const [{ id }] = await db.insert(bankConnections).values({ aspspName: 'bunq', sessionIdRef: 's', validUntil, createdAt: 't' }).returning({ id: bankConnections.id });
      await db.update(accounts).set({ connectionId: id }).where(eq(accounts.id, accountId));
    },
    /** Your partner paid for a thing that is half yours. */
    partnerBought: async (day: string, cents: number) => { await db.insert(shareSplits).values({ shareId: `k${day}`, kind: 'purchase', label: 'Bank', amountCents: cents, payerId: 'sa', mode: 'equal', sharesJson: JSON.stringify({ me: cents / 2, sa: cents / 2 }), since: day }); },
    /** You paid your partner your part, and they recorded it. */
    settled: async (day: string, cents: number) => { await db.insert(shareSettlements).values({ shareId: `p${day}`, fromId: 'me', toId: 'sa', amountCents: cents, day, createdAt: 't' }); },
    groceries: (day: string, cents: number) => booked(day, -cents, { categoryId: cat.boodschappen }),
    /** A fixed cost the bank knows, with its debits. A quarterly or yearly one is set aside from the update on, 1 October; `reserveSince: null`: for a whole year already. */
    cost: async (label: string, cents: number, dueDay: number, c: Cost = {}, ...debits: string[]) => {
      const [{ id }] = await db.insert(commitments).values({ label, amountCents: cents, cadence: 'monthly', dueDay, dueMonth: null, categoryId: cat.wonen, confirmed: 1, active: 1, merchantKey: `name:${label}`, reserveSince: (c.cadence ?? 'monthly') === 'monthly' ? null : '2026-10-01', ...c }).returning({ id: commitments.id });
      for (const d of debits) await booked(d, -cents, { commitmentId: id });
      return id;
    },
    /** One order paid later, in full on `due`. */
    order: async (cents: number, due: string) => {
      const [{ id }] = await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: cents, currentBalanceCents: cents, updatedAt: 't' }).returning({ id: liabilities.id });
      await db.insert(liabilityPurchases).values({ liabilityId: id, merchant: 'Zalando', amountCents: cents, plan: 'pay_later_30', firstDue: due, instalments: 1, remainingCents: cents, source: 'mail', createdAt: 't' });
    },
    /** A loan without a table: the bank showed what it takes on `dueDay`, and `left` is what is still owed. */
    loan: async (left: number, instalmentCents: number, dueDay: number) => {
      await db.insert(liabilities).values({ label: 'Lening', provider: 'other', openingBalanceCents: left, currentBalanceCents: left, instalmentCents, dueDay, updatedAt: 't' });
    },
    /** A household with a partner; `cost` shared in half since this period began, paid by `payer`. */
    share: async (cost: { id: number | null; label: string; cents: number; dueDay: number; payer: 'me' | 'sa'; since?: string; until?: string; cadence?: 'monthly' | 'quarterly' | 'yearly'; dueMonth?: number }) => {
      if (!shares++) {
        await createHouseholdRow(db, { name: 'Thuis', myMemberId: 'me', now: at('2026-01-01') });
        for (const id of ['me', 'sa']) await addMember(db, { id, name: id, color: 'brand', publicKey: 'AAAA', joinedAt: '2026-01-01T09:00:00.000Z' });
      }
      await db.insert(shareSplits).values({ shareId: `s${shares}`, kind: 'commitment', label: cost.label, amountCents: cost.cents, payerId: cost.payer, attachedId: cost.id, mode: 'equal', since: cost.since ?? '2026-09-24', until: cost.until ?? null, cadence: cost.cadence ?? 'monthly', dueDay: cost.dueDay, dueMonth: cost.dueMonth ?? null, categoryKey: 'wonen' });
    },
  };
}
export type AffordHome = Awaited<ReturnType<typeof affordHome>>;

/** The view of that day, also when there is no answer. */
export async function anyView(home: AffordHome, today: string, on: string | null = null): Promise<AffordView> {
  await home.fresh(today);
  return affordView(await loadAffordFacts(home.db, at(today)), on);
}

/** The view of that day. Every row of the Due page of that day must be what the money check reads for it, but for an income that is late: Due counts on it, the answer never. */
export async function viewOf(home: AffordHome, today: string, on: string | null = null): Promise<AffordReady> {
  await home.fresh(today);
  const facts = await loadAffordFacts(home.db, at(today)), v = affordView(facts, on);
  if (!v.ready) throw new Error(`no answer: ${v.missing}`);
  const due = new Map((await loadDue(home.db, at(today))).items.filter((x) => x.leftAfterCents != null).map((x) => [x.day, x.leftAfterCents]));
  const late = lateIncomeCents(facts.inputs.incomes, facts.received, today);
  if (v.money) expect([...due.keys()].map((day) => [day, leftAfterOn(v.money!, day)! + late])).toEqual([...due]);
  else expect(due.size).toBe(0);
  return v;
}

export async function ask(home: AffordHome, today: string, cents: number, o: { on?: string } & Partial<AffordRequest> = {}): Promise<AffordResult> {
  const { on, ...r } = o;
  return affordAnswer(await viewOf(home, today, on), { yourCents: cents, fullCents: cents, ...r })!;
}
