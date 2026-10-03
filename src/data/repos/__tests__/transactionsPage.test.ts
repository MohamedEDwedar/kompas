import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, transactions } from '@/data/schema';
import { listTransactionsPage, transactionSummary, type TxCursor } from '../transactions';

// Performance A: the Transactions list reads one keyset page at a time (booking_date DESC, id DESC), whole days a page,
// with the search and the review filter in SQL.
async function seeded(days: { date: string; n: number }[]) {
  const { db, raw } = makeTestDb();
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening', createdAt: 't' }).returning({ id: accounts.id });
  const [b] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000002', name: 'Spaar', createdAt: 't' }).returning({ id: accounts.id });
  let k = 0;
  const rows = days.flatMap(({ date, n }) => Array.from({ length: n }, () => {
    k++;
    return { accountId: k % 4 === 0 ? b.id : a.id, bookingDate: date, amountCents: -(100 * k + 50), descriptionRaw: `BEA PAS ${k} SHOP_${k % 3}`, merchantKey: `m${k % 5}`, displayName: k % 2 ? 'Albert Heijn' : null, source: 'camt' as const, dedupeHash: `h${k}`, needsReview: k % 7 === 0 ? 1 : 0, createdAt: 't' };
  }));
  for (let i = 0; i < rows.length; i += 200) await db.insert(transactions).values(rows.slice(i, i + 200));
  return { db, raw, a: a.id, total: rows.length };
}

test('pages walk every row once, newest first, never splitting a day', async () => {
  const days = Array.from({ length: 30 }, (_, i) => ({ date: `2026-08-${String(30 - i).padStart(2, '0')}`, n: 3 + (i % 5) }));
  const { db, total } = await seeded(days);
  const seen: number[] = [];
  let cursor: TxCursor | null = null;
  let pages = 0;
  do {
    const page = await listTransactionsPage(db, {}, cursor, 10);
    const lastDay = page.rows[page.rows.length - 1]?.bookingDate;
    // The whole of the last row's day is on this page.
    if (page.next) expect(page.rows.filter((r) => r.bookingDate === lastDay)).toHaveLength(days.find((d) => d.date === lastDay)!.n);
    seen.push(...page.rows.map((r) => r.id));
    cursor = page.next;
    pages++;
  } while (cursor && pages < 100);
  expect(seen).toHaveLength(total);
  expect(new Set(seen).size).toBe(total);
  const all = await listTransactionsPage(db, {}, null, 1000);
  expect(seen).toEqual(all.rows.map((r) => r.id));
});

test('the review filter, the account filter and the summary', async () => {
  const { db, a } = await seeded([{ date: '2026-09-01', n: 30 }]);
  const review = await listTransactionsPage(db, { needsReview: true }, null);
  expect(review.rows.length).toBe(4);
  expect(review.rows.every((r) => r.needsReview)).toBe(true);
  expect((await listTransactionsPage(db, { accountId: a }, null)).rows.every((r) => r.accountId === a)).toBe(true);
  expect(await transactionSummary(db)).toEqual({ any: true, reviewCount: 4 });
  // A filter matching nothing is not an empty phone: `any` stays the whole history's, the review count follows the account.
  expect(await transactionSummary(db, { accountId: 999 })).toEqual({ any: true, reviewCount: 0 });
  expect(await transactionSummary(makeTestDb().db)).toEqual({ any: false, reviewCount: 0 });
});

test('search: name or raw description, any case; LIKE wildcards are literal; amounts either notation', async () => {
  const { db } = await seeded([{ date: '2026-09-01', n: 12 }]);
  const names = async (search: string) => (await listTransactionsPage(db, { search, lang: 'nl' }, null)).rows.map((r) => r.id).sort((x, y) => x - y);
  // Row k: amount -(100k + 50), description "BEA PAS k SHOP_(k % 3)", name "Albert Heijn" on odd k (else the description).
  expect(await names('albert')).toEqual([1, 3, 5, 7, 9, 11]);
  expect(await names('ALBERT')).toEqual([1, 3, 5, 7, 9, 11]);
  expect(await names('pas 12 ')).toEqual([12]);
  expect(await names('shop_1')).toEqual([1, 4, 7, 10]);
  expect(await names('shop%')).toEqual([]);
  expect(await names('3,50')).toEqual([3]); // € 3,50 exactly
  expect(await names('3.50')).toEqual([3]);
  expect(await names('11')).toEqual([11]); // € 11,00 – € 11,99, and the description's "PAS 11"
  expect(await names('zzz')).toEqual([]);
});

test('a search page looks through one year; the pages after it go on through the older years', async () => {
  const days = Array.from({ length: 40 }, (_, i) => ({ date: new Date(Date.UTC(2026, 8, 1) - i * 60 * 86_400_000).toISOString().slice(0, 10), n: 2 }));
  const { db } = await seeded(days);
  let cursor: TxCursor | null = null;
  const found: string[] = [];
  let pages = 0;
  do {
    const page = await listTransactionsPage(db, { search: 'albert' }, cursor);
    // Every row of one page lies within a year of the page's start.
    if (page.rows.length) expect(Date.parse(page.rows[0].bookingDate) - Date.parse(page.rows[page.rows.length - 1].bookingDate)).toBeLessThanOrEqual(366 * 86_400_000);
    found.push(...page.rows.map((r) => r.bookingDate));
    cursor = page.next;
    pages++;
  } while (cursor && pages < 50);
  expect(found).toHaveLength(40); // one "Albert Heijn" a day (odd k)
  expect(pages).toBeGreaterThan(5); // 40 × 60 days ≈ 6.5 years
  expect(found).toEqual([...found].sort().reverse());
  expect((await listTransactionsPage(db, { search: 'nothing like this' }, null)).next).not.toBeNull();
});

// Transactions' Period and Category chips run in SQL too.
test('the period (inclusive days) and the category filter', async () => {
  const { db, raw } = await seeded([{ date: '2026-08-30', n: 2 }, { date: '2026-08-20', n: 2 }, { date: '2026-08-10', n: 2 }]);
  raw.exec(`insert into categories (id, key, name, kind) values (901, 'testcat', 'Test', 'variable'); update transactions set category_id = 901 where id in (1, 5)`);
  const dates = async (f: Parameters<typeof listTransactionsPage>[1]) => (await listTransactionsPage(db, f, null)).rows.map((r) => r.bookingDate);
  expect(await dates({ from: '2026-08-20', to: '2026-08-30' })).toEqual(['2026-08-30', '2026-08-30', '2026-08-20', '2026-08-20']);
  expect(await dates({ categoryId: 901 })).toEqual(['2026-08-30', '2026-08-10']);
  expect(await dates({ categoryId: 901, from: '2026-08-15' })).toEqual(['2026-08-30']);
});
