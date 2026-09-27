import { makeTestDb } from './testDb';
import { accounts, categories, receiptItems, receipts, transactions } from '../schema';
import { seedTaxonomyAndRules } from '../seed';
import { listTransactions } from '../repos/transactions';
import { listPricedLines } from '../repos/products';

// Phase 9 Task 5 (phone spec §19): the hot queries use indexes and stay fast on 18 months of data.
async function seeded() {
  const { db, raw } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const cats = (await db.select({ id: categories.id }).from(categories)).map((c) => c.id);
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening', createdAt: 't' }).returning({ id: accounts.id });
  const day = (i: number) => new Date(Date.UTC(2025, 3, 1) + (i % 540) * 86_400_000).toISOString().slice(0, 10);
  for (let k = 0; k < 5000; k += 500) {
    await db.insert(transactions).values(Array.from({ length: 500 }, (_, j) => ({
      accountId: a.id, bookingDate: day(k + j), amountCents: -((k + j) % 9000) - 100, currency: 'EUR', descriptionRaw: 'x', merchantKey: `m${(k + j) % 80}`,
      categoryId: cats[(k + j) % cats.length], source: 'camt' as const, dedupeHash: `h${k + j}`, needsReview: 0, createdAt: 't',
    })));
  }
  for (let r = 0; r < 150; r++) {
    const [rc] = await db.insert(receipts).values({ source: 'photo', merchant: 'Lidl', purchasedAt: day(r * 3), totalCents: 1000, status: 'parsed', createdAt: 't' }).returning({ id: receipts.id });
    await db.insert(receiptItems).values(Array.from({ length: 12 }, (_, i) => ({ receiptId: rc.id, name: `p${i}`, lineTotalCents: 100 + i, productId: null })));
  }
  return { db, raw };
}

test('EXPLAIN QUERY PLAN: the hot queries use indexes', async () => {
  const { raw } = await seeded();
  const plan = (sql: string) => (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join(' | ');
  expect(plan(`SELECT category_id, SUM(amount_cents) FROM transactions WHERE booking_date BETWEEN '2026-08-24' AND '2026-09-23' AND amount_cents < 0 GROUP BY category_id`)).toMatch(/USING (COVERING )?INDEX transactions_/);
  expect(plan(`SELECT * FROM transactions WHERE account_id = 1 AND booking_date >= '2026-08-24' ORDER BY booking_date DESC`)).toMatch(/USING INDEX transactions_account_booking_idx/);
  expect(plan(`SELECT * FROM receipts WHERE purchased_at >= '2025-09-13'`)).toMatch(/USING INDEX receipts_purchased_at_idx/);
  expect(plan(`SELECT * FROM receipt_items WHERE product_id = 7`)).toMatch(/USING INDEX receipt_items_product_idx/);
});

test('the hot queries stay under 20 ms on 5 000 transactions', async () => {
  const { db, raw } = await seeded();
  const time = async (fn: () => unknown, n = 10) => { const t0 = performance.now(); for (let i = 0; i < n; i++) await fn(); return (performance.now() - t0) / n; };
  expect(await time(() => raw.prepare(`SELECT category_id, SUM(amount_cents) FROM transactions WHERE booking_date BETWEEN '2026-08-24' AND '2026-09-23' GROUP BY category_id`).all())).toBeLessThan(20);
  expect(await time(() => listTransactions(db, { cycleStart: '2026-08-24', cycleEnd: '2026-09-23' }))).toBeLessThan(20);
  expect(await time(() => listPricedLines(db, '2025-09-13'))).toBeLessThan(20);
});
