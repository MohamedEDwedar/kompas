import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, liabilities, transactions } from '@/data/schema';
import { listLiabilities, listLiabilityPurchases } from '@/data/repos/liabilities';
import { listTransactions } from '@/data/repos/transactions';
import { klarnaPlan } from '@/i18n/compose';
import { buildLiabilities } from '../useLiabilities';
import { mapTxRow, pendingContext } from '../useTransactions';

// Closeout #34: on a real (non-demo) database a purchase's plan note is composed with klarnaPlan(), the
// same line its own pending transaction row shows — never a literal.
test('a purchase plan note is composed from the data and matches the transaction row', async () => {
  const { db } = makeTestDb();
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening •••• 6789', createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 9000, currentBalanceCents: 9000, instalmentCents: 3000, dueDay: 20, updatedAt: '2026-09-01T00:00:00.000Z' });
  await db.insert(transactions).values({
    accountId: a.id, bookingDate: '2026-09-10', amountCents: -9000, descriptionRaw: 'Coolblue bestelling', merchantKey: 'coolblue', displayName: 'Coolblue',
    source: 'manual', dedupeHash: 'm-1', createdAt: '2026-09-10T10:00:00.000Z',
  });
  const now = new Date('2026-09-13T12:00:00Z');

  for (const lang of ['nl', 'en', 'ar'] as const) {
    const m = buildLiabilities({ now, lang, demo: false, liabilities: await listLiabilities(db), purchases: await listLiabilityPurchases(db, false) });
    expect(m.purchases.map((p) => p.note)).toEqual([klarnaPlan(3, 3000, '20 sep', lang)]);
    const [row] = await listTransactions(db, {});
    expect(mapTxRow(row, now, lang, await pendingContext(db)).klarnaPlan).toBe(m.purchases[0].note);
  }
  expect(klarnaPlan(3, 3000, '20 sep', 'nl')).toBe('3 × € 30,00 · volgende 20 sep');
});

test('without an active liability a purchase has no plan and an empty note', async () => {
  const { db } = makeTestDb();
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening •••• 6789', createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  await db.insert(transactions).values({
    accountId: a.id, bookingDate: '2026-09-10', amountCents: -9000, descriptionRaw: 'Coolblue', merchantKey: 'coolblue', source: 'manual', dedupeHash: 'm-1', createdAt: '2026-09-10T10:00:00.000Z',
  });
  const m = buildLiabilities({ now: new Date('2026-09-13T12:00:00Z'), lang: 'nl', demo: false, liabilities: [], purchases: await listLiabilityPurchases(db, false) });
  expect(m.purchases.map((p) => p.note)).toEqual(['']);
});

test('outside demo a liability shows no demo source line and no invented last payment', async () => {
  const { db } = makeTestDb();
  await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 9000, currentBalanceCents: 9000, instalmentCents: 3000, dueDay: 20, updatedAt: '2026-09-01T00:00:00.000Z' });
  const m = buildLiabilities({ now: new Date('2026-09-13T12:00:00Z'), lang: 'nl', demo: false, liabilities: await listLiabilities(db), purchases: [] });
  expect(m.liabilities[0]).toMatchObject({ sourcesLabel: null, last: null, next: { cents: 3000, date: '20 sep' } });
});
