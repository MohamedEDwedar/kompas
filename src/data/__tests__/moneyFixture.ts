// src/data/__tests__/moneyFixture.ts
import type { Db } from '../db';
import { seedTaxonomy } from '../seed';
import { accounts, categories, commitments, incomeSources, transactions } from '../schema';

// One small ledger used by the Money tests. This period (24 Aug – 23 Sep 2026) and the 21 days compared with it.
export async function seedMoney(db: Db) {
  await seedTaxonomy(db);
  const cat: Record<string, number> = {};
  for (const c of await db.select({ id: categories.id, key: categories.key }).from(categories)) cat[c.key] = c.id;
  const [{ id: acc }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'Betaal', createdAt: 't' }).returning({ id: accounts.id });
  await db.insert(accounts).values({ provider: 'camt', iban: 'NL00SAVE0000000002', name: 'Spaar', role: 'savings', createdAt: 't' });
  const [{ id: src }] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
  const [{ id: rent }] = await db.insert(commitments).values({ label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 24, categoryId: cat.wonen, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  let n = 0;
  const tx = async (date: string, cents: number, key: string, o: { category?: string; commitmentId?: number; incomeSourceId?: number; iban?: string; name?: string; receiptId?: number } = {}) => {
    n++;
    const [r] = await db.insert(transactions).values({ accountId: acc, bookingDate: date, amountCents: cents, descriptionRaw: key, merchantKey: key, displayName: o.name ?? key, categoryId: o.category ? cat[o.category] : null, commitmentId: o.commitmentId ?? null, incomeSourceId: o.incomeSourceId ?? null, counterpartyIban: o.iban ?? null, receiptId: o.receiptId ?? null, source: 'camt', dedupeHash: `m${n}`, createdAt: 't' }).returning({ id: transactions.id });
    return r.id;
  };
  // this period
  await tx('2026-08-24', 300000, 'name:werkgever', { category: 'inkomen', incomeSourceId: src });
  await tx('2026-08-24', -100000, 'name:huur', { category: 'wonen', commitmentId: rent });
  await tx('2026-08-30', -5000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' });
  await tx('2026-09-02', 1000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' }); // a refund
  await tx('2026-09-03', -20000, 'iban:NL00SAVE0000000002', { category: 'sparen', iban: 'NL00SAVE0000000002' });
  await tx('2026-09-04', -5000, 'name:eigen', { category: 'overboeking' }); // between own accounts
  await tx('2026-09-12', -3000, 'name:cafe', { category: 'uiteten', name: 'Cafe Zon' });
  // the previous period: 24 Jul – 23 Aug (the first 21 days end 13 Aug)
  await tx('2026-07-24', 300000, 'name:werkgever', { category: 'inkomen', incomeSourceId: src });
  await tx('2026-07-24', -100000, 'name:huur', { category: 'wonen', commitmentId: rent });
  await tx('2026-07-30', -3000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' });
  await tx('2026-08-20', -9000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' }); // after the compare window
  return { acc, cat, rent, tx };
}
