import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { DEMO_NOW } from '@/lib/clock';
import { upsertContract } from '@/data/repos/contracts';
import { buildAlertContext, occurrenceFrom } from '../context';

// Phase 6a Task 1: the context from the demo fixture (the reference figures the screens already prove).
test('context from the demo fixture', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const ctx = await buildAlertContext(db, DEMO_NOW, { newTransactionIds: [] });
  expect(ctx.today).toBe('2026-09-13');
  expect(ctx.cycle?.left).toBe(11);
  expect(ctx.commitments.find((c) => c.label.startsWith('Huur'))?.dueDate).toBe('2026-09-24');
  expect(ctx.contracts.find((c) => c.kind === 'energie')?.endDate).toBe('2027-03-01');
  expect(ctx.pace.find((p) => p.categoryKey === 'uiteten')?.status).toBe('over');
  expect(ctx.bankSessions.map((s) => s.provider)).toEqual(['ABN AMRO', 'bunq']);
  expect(ctx.failingSources).toEqual([]);
  expect(ctx.goal?.label).toBe('Buffer');
});

test('occurrenceFrom: next and previous occurrence by cadence, clamped to the month end', () => {
  const c = (over: Partial<import('@/engine/budget').CommitmentRow>) => ({ id: 1, label: 'x', amountCents: 1, cadence: 'monthly' as const, dueDay: 31, dueMonth: null, categoryKey: 'wonen', ...over });
  expect(occurrenceFrom(c({}), '2026-09-13', 1)).toBe('2026-09-30');
  expect(occurrenceFrom(c({}), '2026-09-13', -1)).toBe('2026-08-31');
  expect(occurrenceFrom(c({ cadence: 'quarterly', dueMonth: 1, dueDay: 15 }), '2026-09-13', 1)).toBe('2026-10-15');
  expect(occurrenceFrom(c({ cadence: 'yearly', dueMonth: 3, dueDay: 1 }), '2026-09-13', 1)).toBe('2027-03-01');
  expect(occurrenceFrom(c({ cadence: 'yearly', dueMonth: 3, dueDay: 1 }), '2026-09-13', -1)).toBe('2026-03-01');
});

// Phase 6a Task 10 (§15.10): health insurance without an end date runs to 31 December, so its reminders come.
test('a zorg contract without an end date ends on 31 Dec in the context', async () => {
  const { db } = makeTestDb();
  const id = await upsertContract(db, { label: 'Zorg · CZ', kind: 'zorg', provider: 'CZ', commitmentId: null, endDate: null, noticeDays: 0 });
  const other = await upsertContract(db, { label: 'Internet · Ziggo', kind: 'internet', provider: 'Ziggo', commitmentId: null, endDate: null, noticeDays: 30 });
  const ctx = await buildAlertContext(db, new Date('2026-09-27T12:00:00+02:00'), { newTransactionIds: [] });
  expect(ctx.contracts.map((c) => [c.id, c.endDate])).toEqual([[id, '2026-12-31'], [other, null]]);
});

// Phase 6c Task 7: a liability with an instalment table (a Klarna mail) is due on that table's next date.
test("a liability's next instalment comes from its purchases' schedule when it has one", async () => {
  const { db } = makeTestDb();
  const { liabilityForProvider, addLiabilityPurchase } = require('@/data/repos/liabilities') as typeof import('@/data/repos/liabilities');
  const now = new Date('2026-09-20T12:00:00+02:00');
  const id = await liabilityForProvider(db, 'klarna', 'Klarna', now);
  await addLiabilityPurchase(db, { liabilityId: id, merchant: 'Zalando', amountCents: 10300, plan: 'in_3', schedule: [{ due: '2026-09-05', amountCents: 3434 }, { due: '2026-10-05', amountCents: 3433 }, { due: '2026-11-04', amountCents: 3433 }], source: 'mail', categoryId: null, transactionId: null }, now);
  const ctx = await buildAlertContext(db, now, { newTransactionIds: [] });
  expect(ctx.liabilities).toEqual([expect.objectContaining({ id, label: 'Klarna', nextInstalment: { date: '2026-10-05', amountCents: 3433 } })]);
});
