import { makeTestDb } from './testDb';
import { accounts, categories, receiptItems, receipts, transactions } from '../schema';
import { seedTaxonomy } from '../seed';
import { listTransactions } from '../repos/transactions';
import { listPricedLines } from '../repos/products';

// Phase 9 Task 5 (phone spec §19): the hot queries use indexes and stay fast on 18 months of data.
async function seeded() {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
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

// Winkels Task 4, Review Focus 5: weekly groceries over years — a store with 300 purchases (and 150 receipts) on
// top of the 5 000-row seed; the list and the detail each load under 50 ms.
test('listStores and storeDetail stay under 50 ms with a 300-purchase store on 5 000 transactions', async () => {
  const { db } = await seeded();
  const { listStores, storeDetail } = require('@/services/stores/queries');
  const [a] = await db.select({ id: accounts.id }).from(accounts);
  const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
  const week = (i: number) => new Date(Date.UTC(2020, 11, 5) + i * 7 * 86_400_000).toISOString().slice(0, 10);
  await db.insert(transactions).values(Array.from({ length: 300 }, (_, i) => ({
    accountId: a.id, bookingDate: week(i), amountCents: -4200 - i, currency: 'EUR', descriptionRaw: 'BEA LIDL', merchantKey: 'name:LIDL', displayName: 'Lidl',
    categoryId: cat.id, source: 'camt' as const, dedupeHash: `lidl${i}`, needsReview: 0, createdAt: 't',
  })));
  const o = { cycle: { start: '2026-08-24', end: '2026-09-23' }, today: '2026-09-20' };
  const time = async (fn: () => Promise<unknown>, n = 5) => { await fn(); const t0 = performance.now(); for (let i = 0; i < n; i++) await fn(); return (performance.now() - t0) / n; };
  const detail = await storeDetail(db, 'name:LIDL', o);
  expect(detail.purchases.length).toBeGreaterThanOrEqual(300);
  expect(await time(() => listStores(db, { ...o, sort: 'spend', query: '' }))).toBeLessThan(50);
  expect(await time(() => storeDetail(db, 'name:LIDL', o))).toBeLessThan(50);
});

// The Winkels hook budgets are timed as the median of 7 runs after a warm-up: one run stalled by the rest of a full,
// parallel test run is not the screen's cost (a mean of 5 read 74 ms once under load where the median reads 24 ms).
const median = async (fn: () => Promise<unknown>, n = 7) => {
  await fn();
  const runs: number[] = [];
  for (let i = 0; i < n; i++) { const t0 = performance.now(); await fn(); runs.push(performance.now() - t0); }
  return runs.sort((x, y) => x - y)[Math.floor(n / 2)];
};

// Winkels Task 7 (AGENTS.md §7): the list screen's one query path — the stores and every row's text, made once in the
// hook's queryFn (useStores) — under 50 ms on the same seed. Printed for the task's record.
test('the Winkels list hook loads under 50 ms with a 300-purchase store on 5 000 transactions', async () => {
  const { db } = await seeded();
  const { loadStoreRows } = require('@/hooks/useStores');
  const [a] = await db.select({ id: accounts.id }).from(accounts);
  const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
  const week = (i: number) => new Date(Date.UTC(2020, 11, 5) + i * 7 * 86_400_000).toISOString().slice(0, 10);
  await db.insert(transactions).values(Array.from({ length: 300 }, (_, i) => ({
    accountId: a.id, bookingDate: week(i), amountCents: -4200 - i, currency: 'EUR', descriptionRaw: 'BEA LIDL', merchantKey: 'name:LIDL', displayName: 'Lidl',
    categoryId: cat.id, source: 'camt' as const, dedupeHash: `lidl${i}`, needsReview: 0, createdAt: 't',
  })));
  const now = new Date('2026-09-20T10:00:00Z');
  const rows = await loadStoreRows(db, now, 'spend', '', 'ar');
  expect(rows.length).toBeGreaterThan(0);
  const ms = { list: await median(() => loadStoreRows(db, now, 'spend', '', 'nl')), search: await median(() => loadStoreRows(db, now, 'az', 'lid', 'ar')) };
  console.log(`perf Winkels list hook: ${ms.list.toFixed(1)} ms, with a search ${ms.search.toFixed(1)} ms`);
  expect(ms.list).toBeLessThan(50);
  expect(ms.search).toBeLessThan(50);
});

// Winkels Task 8, Review Focus 5: the store screen's one query path — the detail, its spellings and the AI's open
// questions, and every text of its rows (useStoreDetail) — for a store with 300 purchases and 150 receipts, joined keys,
// spellings and an open "same store?" question, under 50 ms.
test('the Winkels store hook loads under 50 ms for a 300-purchase store on 5 000 transactions', async () => {
  const { db } = await seeded();
  const { loadStoreDetail } = require('@/hooks/useStoreDetail');
  const { setAlias, recordVariant, decidePair } = require('@/data/repos/stores');
  const [a] = await db.select({ id: accounts.id }).from(accounts);
  const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
  const week = (i: number) => new Date(Date.UTC(2020, 11, 5) + i * 7 * 86_400_000).toISOString().slice(0, 10);
  await db.insert(transactions).values(Array.from({ length: 300 }, (_, i) => ({
    accountId: a.id, bookingDate: week(i), amountCents: -4200 - i, currency: 'EUR', descriptionRaw: 'BEA LIDL', merchantKey: i % 3 ? 'name:LIDL' : 'name:LIDL 0512',
    displayName: 'Lidl', categoryId: cat.id, source: 'camt' as const, dedupeHash: `lidl${i}`, needsReview: 0, createdAt: 't',
  })));
  const now = new Date('2026-09-20T10:00:00Z');
  await setAlias(db, 'name:LIDL 0512', 'name:LIDL', 'link', null, now);
  for (const [k, n, src] of [['name:LIDL', 'Lidl', 'app'], ['name:LIDL', 'LIDL', 'bank'], ['name:LIDL 0512', 'LIDL 0512 VEGHEL', 'bank'], ['name:LIDL', 'Lidl', 'photo']] as const) await recordVariant(db, k, n, src, '2026-09-01');
  await decidePair(db, 'name:LIDL', 'm7', true, 'ai', now, 0.7);
  const view = await loadStoreDetail(db, 'name:LIDL', now, 'ar');
  expect(view.months.reduce((n: number, m: { rows: unknown[] }) => n + m.rows.length, 0)).toBeGreaterThanOrEqual(450);
  expect(view.suggestions).toHaveLength(1);
  const ms = await median(() => loadStoreDetail(db, 'name:LIDL', now, 'nl'));
  console.log(`perf Winkels store hook: ${ms.toFixed(1)} ms`);
  expect(ms).toBeLessThan(50);
});
