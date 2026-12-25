import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { calendarEvents, categories, provisions, tasks } from '@/data/schema';
import { agendaTasks, calendarReminders } from '../agenda';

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

test('calendarReminders: cost and admin events that no provision covers', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [cat] = await db.select().from(categories).limit(1);
  const [p] = await db.insert(provisions).values({ label: 'APK', annualAmountCents: 40000, monthlySetAsideCents: 3333, categoryId: cat.id, active: 1, kind: 'kosten' }).returning({ id: provisions.id });
  await db.insert(calendarEvents).values([{ label: 'Vakantiegeld', month: 5, kind: 'income' }, { label: 'Aangifte', month: 3, day: 31, kind: 'admin' }, { label: 'APK', month: 4, kind: 'cost', provisionId: p.id }, { label: 'Feest', month: 12, kind: 'cost', typicalAmountCents: 30000 }]);
  const events = await calendarReminders(db);
  expect(events.map((e) => [e.label, e.month, e.day, e.typicalAmountCents]).sort()).toEqual([['Aangifte', 3, 31, null], ['Feest', 12, null, 30000]]);
});
