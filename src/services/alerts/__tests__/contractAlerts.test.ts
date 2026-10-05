import { makeTestDb } from '@/data/__tests__/testDb';
import { commitments } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { categoryIdByKey } from '@/data/repos/categories';
import { buildAlertContext } from '../context';
import { rules } from '../rules';
import { contractEndsOn } from '@/i18n/compose';

const now = new Date('2026-09-27T12:00:00');

test('a fixed cost with an end date raises the two reminders; none without one; health insurance counts to 31 December', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = (await categoryIdByKey(db, 'wonen'))!;
  const row = (label: string, o: Partial<typeof commitments.$inferInsert>) => ({ label, amountCents: 5000, cadence: 'monthly' as const, categoryId: cat, confirmed: 1, active: 1, ...o });
  await db.insert(commitments).values([
    row('Energie · Eneco', { type: 'energy', endDate: '2027-03-01', noticeDays: 30 }),
    row('Netflix', {}),
    row('CZ', { type: 'health_insurance' }),
    row('Gone', { endDate: '2027-03-01', noticeDays: 30, active: 0 }),
  ]);
  const ctx = await buildAlertContext(db, now, { newTransactionIds: [] });
  expect(ctx.contracts.map((c) => [c.label, c.endDate, c.noticeDays, c.type])).toEqual([['Energie · Eneco', '2027-03-01', 30, 'energy'], ['CZ', '2026-12-31', 30, 'health_insurance']]);
  const drafts = rules.contract_expiring(ctx);
  const eneco = ctx.contracts[0];
  expect(drafts.filter((d) => d.dedupeKey.startsWith(`contract_expiring:${eneco.id}:`)).map((d) => [d.dedupeKey.split(':')[2], d.route])).toEqual([['2027-01-16', `/plan/fixed/${eneco.id}`], ['2027-01-30', `/plan/fixed/${eneco.id}`]]);
});

test('the title names the type, or the cost by its label', () => {
  expect(contractEndsOn('energy', 'Energie · Eneco', '1 Mar', 'en')).toBe('Energy contract ends on 1 Mar');
  expect(contractEndsOn('other', 'Gym', '1 Mar', 'en')).toContain('Gym');
});
