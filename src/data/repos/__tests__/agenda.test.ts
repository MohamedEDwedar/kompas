import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { calendarEvents, categories, commitments, provisions, tasks } from '@/data/schema';
import { activeCommitmentContracts, agendaTasks, yearlyCostRows } from '../agenda';

const base = { source: 'manual', sender: '', confidence: 1, createdAt: '2026-10-05T00:00:00Z' } as const;

test('agendaTasks: open items, plus appointments done within the grey window; never dismissed or old done ones', async () => {
  const { db } = makeTestDb();
  await db.insert(tasks).values([
    { ...base, kind: 'appointment', title: 'open', startsAt: '2026-10-06T09:00' },
    { ...base, kind: 'appointment', title: 'recent done', startsAt: '2026-10-02T09:00', status: 'done' },
    { ...base, kind: 'appointment', title: 'old done', startsAt: '2026-09-01T09:00', status: 'done' },
    { ...base, kind: 'action', title: 'ticked', dueAt: '2026-10-03', status: 'done' },
    { ...base, kind: 'action', title: 'gone', dueAt: '2026-10-06', status: 'dismissed' },
    { ...base, kind: 'action', title: 'undated' },
  ]);
  const rows = await agendaTasks(db, '2026-09-28');
  expect(rows.map((r) => r.title).sort()).toEqual(['open', 'recent done', 'undated']);
  expect(rows.find((r) => r.title === 'open')).toMatchObject({ alertMode: null, dueTime: null, notes: null, status: 'open' });
});

test('activeCommitmentContracts and yearlyCostRows read the plan tables', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [cat] = await db.select().from(categories).limit(1);
  const [c] = await db.insert(commitments).values({ label: 'Energie', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryId: cat.id, confirmed: 1, active: 1, endDate: '2026-12-31', noticeDays: 30 }).returning({ id: commitments.id });
  await db.insert(commitments).values({ label: 'Gym', amountCents: 3000, cadence: 'monthly', dueDay: 1, categoryId: cat.id, confirmed: 1, active: 1 });
  const map = await activeCommitmentContracts(db);
  expect(map.get(c.id)).toEqual({ endDate: '2026-12-31', noticeDays: 30 });
  expect(map.size).toBe(1);

  await db.insert(provisions).values([
    { label: 'Wegenbelasting', annualAmountCents: 40000, monthlySetAsideCents: 3333, nextDue: '2026-11-01', categoryId: cat.id, active: 1, kind: 'kosten' },
    { label: 'Bonus', annualAmountCents: 1000, monthlySetAsideCents: 0, nextDue: '2026-11-02', categoryId: cat.id, active: 1, kind: 'inkomen' },
  ]);
  await db.insert(calendarEvents).values([{ label: 'Vakantiegeld', month: 5, kind: 'income' }, { label: 'Aangifte', month: 3, day: 31, kind: 'admin' }]);
  const y = await yearlyCostRows(db);
  expect(y.provisions).toEqual([expect.objectContaining({ label: 'Wegenbelasting', nextDue: '2026-11-01', annualAmountCents: 40000 })]);
  expect(y.events.map((e) => e.label)).toEqual(['Aangifte']);
});
