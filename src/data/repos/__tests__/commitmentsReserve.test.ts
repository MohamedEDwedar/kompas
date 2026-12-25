import { makeTestDb } from '@/data/__tests__/testDb';
import { categories, commitments } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { addMember, createHouseholdRow } from '@/sharing/repo';
import { eq } from 'drizzle-orm';
import { listCommitments } from '../commitments';
import { setSplit } from '../split';

// Clarity C6: the Plan hub counts what a quarterly or yearly cost sets aside, so the list reads the owner's own amount; of a shared cost, your part of it.
test('listCommitments gives the reserve the owner typed (null when derived), and your part of a shared one', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const NOW = new Date('2026-10-04T10:00:00Z');
  const [wonen] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen'));
  const cost = { cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryId: wonen.id, confirmed: 1, active: 1 } as const;
  const [opstal] = await db.insert(commitments).values([
    { ...cost, label: 'Opstal', amountCents: 36000, reserveCents: 2000 },
    { ...cost, label: 'Water', amountCents: 24000 },
  ]).returning({ id: commitments.id });
  const read = async () => (await listCommitments(db)).sort((a, b) => a.id - b.id).map((c) => [c.label, c.amountCents, c.reserveCents]);
  expect(await read()).toEqual([['Opstal', 36000, 2000], ['Water', 24000, null]]);

  await createHouseholdRow(db, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(db, { id: 'me', name: 'Mo', color: 'brand', publicKey: 'AAAA', joinedAt: '2021-01-01T00:00:00.000Z' });
  await addMember(db, { id: 'sa', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: '2021-01-01T00:00:00.000Z' });
  await setSplit(db, { kind: 'commitment', attachedId: opstal.id, label: 'Opstal', amountCents: 36000, payerId: 'me', mode: 'equal', since: '2021-10-01', cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryKey: 'wonen' }, NOW);
  expect(await read()).toEqual([['Opstal', 18000, 1000], ['Water', 24000, null]]);
});
