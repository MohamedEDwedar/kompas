import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { calendarEvents, categories, commitments, provisions, tasks } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { loadAgenda } from '../load';

const NOW = new Date('2026-10-05T10:00:00+02:00');
const T = { source: 'manual', sender: '', confidence: 1, createdAt: NOW.toISOString() } as const;

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 25);
  const [cat] = await db.select().from(categories).limit(1);
  return { db, cat };
}

test('loads tasks and the payments of the next 90 days', async () => {
  const { db, cat } = await setup();
  await db.insert(commitments).values({ label: 'Rent', amountCents: 115000, cadence: 'monthly', dueDay: 1, categoryId: cat.id, confirmed: 1, active: 1 });
  await db.insert(tasks).values({ ...T, kind: 'action', title: 'Call', dueAt: '2026-10-07' });
  const r = await loadAgenda(db, NOW);
  expect(r.today).toBe('2026-10-05');
  expect(r.tasks.map((t) => t.title)).toEqual(['Call']);
  expect(r.payments.map((p) => [p.label, p.day])).toEqual([['Rent', '2026-11-01'], ['Rent', '2026-12-01'], ['Rent', '2027-01-01']]);
});

test('a fixed cost already paid in this cycle is left out; the next one still shows', async () => {
  const { db, cat } = await setup();
  const [rent] = await db.insert(commitments).values({ label: 'Rent', amountCents: 115000, cadence: 'monthly', dueDay: 23, categoryId: cat.id, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [{ accountId, bookingDate: '2026-10-01', amountCents: -115000, currency: 'EUR', descriptionRaw: 'Rent', merchantKey: 'name:rent', displayName: 'Rent', categoryId: cat.id, categorySource: 'manual', source: 'camt', dedupeHash: 'h1', createdAt: 'now', commitmentId: rent.id }]);
  const r = await loadAgenda(db, NOW); // cycle 25 Sep to 24 Oct: 23 Oct is in it and paid
  expect(r.payments.filter((p) => p.label === 'Rent').map((p) => p.day)).toEqual(['2026-11-23', '2026-12-23']);
});

test('contract facts come with the fixed costs; a provision is no payment any more, a calendar reminder still is', async () => {
  const { db, cat } = await setup();
  await db.insert(commitments).values({ label: 'Energy', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryId: cat.id, confirmed: 1, active: 1, endDate: '2026-12-15', noticeDays: 30 });
  await db.insert(provisions).values({ label: 'Road tax', annualAmountCents: 40000, monthlySetAsideCents: 3333, nextDue: '2026-11-01', categoryId: cat.id, active: 1, kind: 'kosten' });
  await db.insert(calendarEvents).values({ label: 'Tax return', month: 11, day: 3, kind: 'admin' });
  const r = await loadAgenda(db, NOW);
  expect(r.payments.map((p) => [p.label, p.source, p.day, p.certain])).toEqual([
    ['Energy', 'fixed_cost', '2026-11-01', true], ['Energy', 'fixed_cost', '2026-12-01', true], ['Energy', 'contract_notice', '2026-11-15', true], ['Tax return', 'yearly_cost', '2026-11-03', undefined],
  ]);
});

test('today is the Amsterdam day: 00:30 on 25 Oct is 25 Oct, not 24 Oct', async () => {
  const { db } = await setup();
  await db.insert(tasks).values({ ...T, kind: 'action', title: 'Late', dueAt: '2026-10-25' });
  const r = await loadAgenda(db, new Date('2026-10-24T22:30:00Z'));
  expect(r.today).toBe('2026-10-25');
});

test('pastCount counts done to-dos and appointments before today, not open ones or dismissed', async () => {
  const { db } = await setup();
  await db.insert(tasks).values([
    { ...T, kind: 'action', title: 'ticked', dueAt: '2026-10-03', status: 'done' },
    { ...T, kind: 'action', title: 'open', dueAt: '2026-10-03' },
    { ...T, kind: 'action', title: 'gone', dueAt: '2026-10-03', status: 'dismissed' },
    { ...T, kind: 'appointment', title: 'last week', startsAt: '2026-09-29T09:00' },
    { ...T, kind: 'appointment', title: 'months ago', startsAt: '2026-06-01T09:00', status: 'done' },
    { ...T, kind: 'appointment', title: 'tomorrow', startsAt: '2026-10-06T09:00' },
  ]);
  expect((await loadAgenda(db, NOW)).pastCount).toBe(3);
});
