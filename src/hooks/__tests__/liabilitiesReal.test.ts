import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, liabilities, liabilityPayments, transactions } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { addPurchase, listLiabilities, listLiabilityPurchases } from '@/data/repos/liabilities';
import { klarnaPlan } from '@/i18n/compose';
import { buildLiabilities } from '../useLiabilities';

// Closeout #34, Phase 4: on a real database a purchase's plan note is composed with klarnaPlan() from the
// purchase's own plan (parts × amount/parts · its due day), never a literal.
test('a purchase plan note is composed from the stored purchase', async () => {
  const { db } = makeTestDb();
  await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening •••• 6789', createdAt: '2026-09-01T00:00:00.000Z' });
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 9000, plan: 'in_3', categoryId: null, firstDue: '2026-09-20', date: '2026-09-10' });
  const now = new Date('2026-09-13T12:00:00Z');
  for (const lang of ['nl', 'en', 'ar'] as const) {
    const m = buildLiabilities({ now, lang, demo: false, liabilities: await listLiabilities(db), purchases: await listLiabilityPurchases(db, false) });
    expect(m.purchases.map((p) => p.note)).toEqual([klarnaPlan(3, 3000, '20 Sep', lang)]);
  }
  expect(klarnaPlan(3, 3000, '20 Sep', 'nl')).toBe('3 × € 30,00 · volgende 20 sep');
});

test('a manual transaction on its own is not a purchase', async () => {
  const { db } = makeTestDb();
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening •••• 6789', createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  await db.insert(transactions).values({
    accountId: a.id, bookingDate: '2026-09-10', amountCents: -9000, descriptionRaw: 'Coolblue', merchantKey: 'coolblue', source: 'manual', dedupeHash: 'm-1', createdAt: '2026-09-10T10:00:00.000Z',
  });
  expect(await listLiabilityPurchases(db, false)).toEqual([]);
});

test('outside demo a liability shows the bank-only source line and no invented last payment', async () => {
  const { db } = makeTestDb();
  await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 9000, currentBalanceCents: 9000, instalmentCents: 3000, dueDay: 20, updatedAt: '2026-09-01T00:00:00.000Z' });
  const m = buildLiabilities({ now: new Date('2026-09-13T12:00:00Z'), lang: 'nl', demo: false, liabilities: await listLiabilities(db), purchases: [] });
  expect(m.liabilities[0]).toMatchObject({ sourcesLabel: 'bank ✓ · e-mail –', last: null, next: { cents: 3000, date: '20 sep' }, balanceUnknown: false });
});

test('the last payment is the latest bank instalment; a new liability asks for its balance', async () => {
  const { db } = makeTestDb();
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening •••• 6789', createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  const [l] = await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 0, currentBalanceCents: 0, instalmentCents: 10300, dueDay: null, updatedAt: 't' }).returning({ id: liabilities.id });
  const [t] = await db.insert(transactions).values({ accountId: a.id, bookingDate: '2026-09-05', amountCents: -10300, descriptionRaw: 'Klarna', merchantKey: 'name:KLARNA', source: 'camt', dedupeHash: 'k1', createdAt: 't' }).returning({ id: transactions.id });
  await db.insert(liabilityPayments).values({ liabilityId: l.id, transactionId: t.id, amountCents: 10300, date: '2026-09-05' });
  await db.update(liabilities).set({ balanceSource: 'unknown' });
  const m = buildLiabilities({ now: new Date('2026-09-13T12:00:00Z'), lang: 'nl', demo: false, liabilities: await listLiabilities(db), purchases: [] });
  expect(m.liabilities[0]).toMatchObject({ last: { cents: 10300, date: '5 sep' }, next: null, balanceUnknown: true, edit: { liabilityId: l.id, label: 'Klarna', currentBalanceCents: 0, instalmentCents: 10300, dueDay: null } });
});
