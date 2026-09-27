import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { calendarEvents } from '@/data/schema';
import { listProvisions, listCalendarEvents } from '../provisions';
import { seedCalendar, provisionsFromCalendar, monthsOn } from '../calendar';

const now = new Date('2026-09-13T12:00:00+02:00');

test('the NL calendar seeds once and yields provisions with a monthly set-aside', async () => {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  expect(await seedCalendar(db)).toBe(10);
  expect(await seedCalendar(db)).toBe(0);
  expect(await provisionsFromCalendar(db, now)).toBe(6);
  expect(await provisionsFromCalendar(db, now)).toBe(0);
  const apk = (await listProvisions(db)).find((p) => p.label === 'APK & onderhoud')!;
  expect(apk).toMatchObject({ annualAmountCents: 40000, monthlySetAsideCents: 3333, nextDue: '2027-04-01' });
  expect((await listProvisions(db)).find((p) => p.label === 'Sinterklaas & kerst')?.nextDue).toBe('2026-12-01');
  expect(monthsOn(await listCalendarEvents(db))).toEqual([true, true, true, true, true, false, true, false, false, false, false, true]);
});

test('seeding does not duplicate a label that already exists (the demo fixture has its own events)', async () => {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  await db.insert(calendarEvents).values({ label: 'Vakantie', month: 8, kind: 'cost', seeded: 0 });
  expect(await seedCalendar(db)).toBe(9);
  expect((await listCalendarEvents(db)).filter((e) => e.label === 'Vakantie').map((e) => e.month)).toEqual([8]);
});
