import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { calendarEvents } from '@/data/schema';
import { listCalendarEvents } from '../provisions';
import { seedCalendar, yearlyCostsFromCalendar } from '../calendar';

test('the NL calendar seeds its incomes and reminders once, and its yearly costs as fixed costs once', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  expect(await seedCalendar(db)).toBe(4);
  expect(await seedCalendar(db)).toBe(0);
  expect((await listCalendarEvents(db)).map((e) => e.kind).sort()).toEqual(['admin', 'admin', 'income', 'income']);
  expect(await yearlyCostsFromCalendar(db)).toBe(6);
  expect(await yearlyCostsFromCalendar(db)).toBe(0);
});

test('seeding does not duplicate a label that already exists (the demo fixture has its own events)', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await db.insert(calendarEvents).values({ label: 'Vakantie', month: 8, kind: 'cost', seeded: 0 });
  expect(await seedCalendar(db)).toBe(4);
  expect((await listCalendarEvents(db)).filter((e) => e.label === 'Vakantie').map((e) => e.month)).toEqual([8]);
});
