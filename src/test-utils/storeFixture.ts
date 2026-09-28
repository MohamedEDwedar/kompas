import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertReceipt, linkReceipt } from '@/data/repos/receipts';
import { upsertRule } from '@/data/repos/rules';
import { categories, transactions } from '@/data/schema';

// Shared setup for the Winkels query tests (not a test file itself: it is imported by them).
export const NOW = new Date('2026-09-20T10:00:00Z');
export const CYCLE = { start: '2026-08-24', end: '2026-09-23' };
export const TODAY = '2026-09-20';

export async function storeDb() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  const catId = async (key: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  let n = 0;
  /** A bank row: `cents` negative is a debit. */
  const bank = async (key: string, date: string, cents: number, o: Partial<typeof transactions.$inferInsert> = {}) => (await insertTransactions(db, [{
    accountId, bookingDate: date, amountCents: cents, currency: 'EUR', descriptionRaw: `BEA, Betaalpas   ${key.slice(5)},PAS1`, merchantKey: key, displayName: key.slice(5),
    source: 'enablebanking', dedupeHash: `eb:${++n}`, needsReview: 0, createdAt: 't', ...o,
  }])).inserted[0];
  const receipt = async (merchant: string, date: string, cents: number, o: { source?: 'photo' | 'lidl' | 'ah' | 'jumbo'; lines?: number; tx?: number } = {}) => {
    const lines = Array.from({ length: o.lines ?? 0 }, (_, i) => ({ name: `item ${i}`, qty: 1, unitPriceCents: null, lineTotalCents: 100, discountCents: 0 }));
    const { id } = await insertReceipt(db, { source: o.source ?? 'photo', merchant, store: null, purchasedAt: date, totalCents: cents, imagePath: null, rawJson: null, status: 'parsed' }, lines);
    if (o.tx != null) await linkReceipt(db, id, o.tx, 1);
    return id;
  };
  const rule = async (key: string, name: string, cat: string, source: 'llm' | 'manual' | 'seed' = 'llm') => upsertRule(db, { merchantKey: key, displayName: name, categoryId: await catId(cat), confidence: 0.9, source });
  return { db, accountId, bank, receipt, rule, catId };
}
