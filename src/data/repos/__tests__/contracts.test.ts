import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts, categories, commitments } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { deactivateContract, dismissContractSuggestion, listContractSuggestions, listContracts, upsertContract } from '../contracts';

// Phase 6a Task 10 (F24): the ContractEdit sheet's writes.
test('a new contract is stored with its linked fixed cost; saving again with its id updates it', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
  const [c] = await db.insert(commitments).values({ label: 'Eneco', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryId: cat.id }).returning({ id: commitments.id });
  const id = await upsertContract(db, { label: 'Energie · Eneco', kind: 'energie', provider: 'Eneco', commitmentId: c.id, endDate: '2027-03-01', noticeDays: 30 });
  expect(await listContracts(db)).toEqual([{ id, label: 'Energie · Eneco', kind: 'energie', provider: 'Eneco', amountCents: 14500, endDate: '2027-03-01', noticeDays: 30, notes: null, commitmentId: c.id }]);
  expect(await upsertContract(db, { id, label: 'Energie · Vattenfall', kind: 'energie', provider: 'Vattenfall', commitmentId: null, endDate: null, noticeDays: 0 })).toBe(id);
  expect(await listContracts(db)).toEqual([{ id, label: 'Energie · Vattenfall', kind: 'energie', provider: 'Vattenfall', amountCents: null, endDate: null, noticeDays: 0, notes: null, commitmentId: null }]);
});

test('a deactivated contract leaves the list', async () => {
  const { db } = makeTestDb();
  const id = await upsertContract(db, { label: 'Internet · Ziggo', kind: 'internet', provider: 'Ziggo', commitmentId: null, endDate: null, noticeDays: 30 });
  await deactivateContract(db, id);
  expect(await listContracts(db)).toEqual([]);
});

// A changed end date moves the reminders: the old, not yet due ones go (the next evaluation writes the new ones);
// one already shown stays in the inbox.
test('editing or removing a contract drops its reminders that have not fired yet', async () => {
  const { db } = makeTestDb();
  const id = await upsertContract(db, { label: 'Energie · Eneco', kind: 'energie', provider: 'Eneco', commitmentId: null, endDate: '2027-03-01', noticeDays: 30 });
  const other = await upsertContract(db, { label: 'Internet · Ziggo', kind: 'internet', provider: 'Ziggo', commitmentId: null, endDate: '2027-03-01', noticeDays: 30 });
  const now = new Date('2026-09-27T12:00:00');
  const alert = (key: string, at: string) => ({ kind: 'contract_expiring', severity: 'warn', dedupeKey: key, payloadJson: '{}', createdAt: now.toISOString(), scheduledFor: at });
  await db.insert(alerts).values([
    alert(`contract_expiring:${id}:2027-01-16`, '2027-01-16T09:00:00'),
    alert(`contract_expiring:${id}:2026-09-20`, '2026-09-20T09:00:00'),
    alert(`contract_expiring:${other}:2027-01-16`, '2027-01-16T09:00:00'),
  ]);
  await upsertContract(db, { id, label: 'Energie · Eneco', kind: 'energie', provider: 'Eneco', commitmentId: null, endDate: '2027-04-01', noticeDays: 30 }, now);
  expect((await db.select().from(alerts)).map((a) => a.dedupeKey)).toEqual([`contract_expiring:${id}:2026-09-20`, `contract_expiring:${other}:2027-01-16`]);
  await deactivateContract(db, other, now);
  expect((await db.select().from(alerts)).map((a) => a.dedupeKey)).toEqual([`contract_expiring:${id}:2026-09-20`]);
});

// Plan → Contracts → Suggested (Oct 2026): Jev's contract answer at its act band, no contract linked, not dismissed.
test('suggestions: a fixed cost Jev reads as a contract, until it has one or is marked not a contract', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
  const fixed = (label: string, key: string, contract: string, contractConfidence: number, cadence: 'monthly' | 'yearly' = 'monthly', amountCents = 9300) =>
    db.insert(commitments).values({ label, amountCents, cadence, categoryId: cat.id, merchantKey: key, detectedJson: JSON.stringify({ contract, contractConfidence }) }).returning({ id: commitments.id }).then((r) => r[0].id);
  const energy = await fixed('Vattenfall', 'iban:NL01', 'energy', 0.92);
  await fixed('Brabant Water', 'iban:NL02', 'none', 0.95);
  await fixed('Lebara', 'iban:NL03', 'phone', 0.6); // ask band: not suggested
  const car = await fixed('Univé', 'iban:NL04', 'other_insurance', 0.9, 'yearly', 27600);
  expect(await listContractSuggestions(db)).toEqual([
    { commitmentId: energy, merchantKey: 'iban:NL01', kind: 'energie', provider: 'Vattenfall', amountCents: 9300 },
    { commitmentId: car, merchantKey: 'iban:NL04', kind: 'verzekering', provider: 'Univé', amountCents: 2300 },
  ]);
  await upsertContract(db, { label: 'Energie · Vattenfall', kind: 'energie', provider: 'Vattenfall', commitmentId: energy, endDate: null, noticeDays: 30 });
  await dismissContractSuggestion(db, 'iban:NL04');
  expect(await listContractSuggestions(db)).toEqual([]);
});
