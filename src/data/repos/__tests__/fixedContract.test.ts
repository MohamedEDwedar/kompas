import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { alerts, categories, commitments } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { categoryIdByKey } from '../categories';
import { listCommitmentDetails, listEndingCommitments } from '../commitments';
import { deleteCommitment, saveCommitment, upsertCandidates } from '../planWrite';
import { repairFixedTypes } from '@/services/sync/steps/repairFixedTypes';
import type { Candidate } from '@/engine/recurring';

const now = new Date('2026-09-27T12:00:00');
async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  return { db, cat: (await categoryIdByKey(db, 'wonen'))! };
}
const base = (cat: number) => ({ label: 'Energie · Eneco', amountCents: 14500, cadence: 'monthly' as const, dueDay: 1, dueMonth: null, categoryId: cat });

test('a fixed cost saves its optional contract facts and reads them back; saving a real amount clears "amount unknown"', async () => {
  const { db, cat } = await setup();
  const id = await saveCommitment(db, { ...base(cat), type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate' });
  await db.update(commitments).set({ amountUnknown: 1, amountCents: 0 }).where(eq(commitments.id, id));
  expect((await listCommitmentDetails(db))[0]).toMatchObject({ type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate', amountUnknown: true });
  await saveCommitment(db, { id, ...base(cat) }); // the facts omitted: left as they are
  expect((await listCommitmentDetails(db))[0]).toMatchObject({ type: 'energy', endDate: '2027-03-01', amountCents: 14500, amountUnknown: false });
  await saveCommitment(db, { id, ...base(cat), endDate: null, noticeDays: null }); // null clears
  expect((await listCommitmentDetails(db))[0]).toMatchObject({ endDate: null, noticeDays: null, type: 'energy' });
});

test('a changed end date drops the reminders that have not fired yet; one already shown stays', async () => {
  const { db, cat } = await setup();
  const id = await saveCommitment(db, { ...base(cat), endDate: '2027-03-01', noticeDays: 30 });
  const alert = (key: string, at: string) => ({ kind: 'contract_expiring', severity: 'warn', dedupeKey: key, payloadJson: '{}', createdAt: now.toISOString(), scheduledFor: at });
  await db.insert(alerts).values([alert(`contract_expiring:${id}:2027-01-16`, '2027-01-16T09:00:00'), alert(`contract_expiring:${id}:2026-09-20`, '2026-09-20T09:00:00')]);
  await saveCommitment(db, { id, ...base(cat), endDate: '2027-04-01', noticeDays: 30 });
  expect((await db.select().from(alerts)).map((a) => a.dedupeKey)).toEqual([`contract_expiring:${id}:2026-09-20`]);
});

test('the end-date list: only fixed costs with an end date, nearest notice first; health insurance without one counts to 31 December', async () => {
  const { db, cat } = await setup();
  await saveCommitment(db, { ...base(cat), label: 'Far', endDate: '2027-06-01', noticeDays: 30 });
  await saveCommitment(db, { ...base(cat), label: 'Soon', endDate: '2026-11-15', noticeDays: 30 });
  await saveCommitment(db, { ...base(cat), label: 'None' });
  await saveCommitment(db, { ...base(cat), label: 'CZ', type: 'health_insurance' });
  await saveCommitment(db, { ...base(cat), label: 'Gone', endDate: '2026-08-01', noticeDays: 30 });
  expect((await listEndingCommitments(db, now)).map((r) => [r.label, r.endDate])).toEqual([['Soon', '2026-11-15'], ['CZ', '2026-12-31'], ['Far', '2027-06-01'], ['Gone', '2026-08-01']]);
});

const cand = (o: Partial<Candidate> = {}): Candidate => ({ kind: 'commitment', merchantKey: 'name:VATTENFALL', displayName: 'Vattenfall', cadence: 'monthly', typicalDay: 3, typicalMonth: null, medianAmountCents: 9900, occurrences: 4, lastSeen: '2026-09-03', seen: [], confidence: 0.9, role: 'other', suggestedCategoryId: undefined, ...o } as Candidate);

test('detection records a fixed cost with a suggested type and provider and never an end date', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [cand()], new Set());
  expect((await listCommitmentDetails(db))[0]).toMatchObject({ label: 'Vattenfall', type: 'energy', provider: 'Vattenfall', endDate: null, startDate: null, noticeDays: null });
});

test('deleting a detected fixed cost is remembered and drops its reminders', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [cand()], new Set());
  const [row] = await db.select().from(commitments);
  await db.insert(alerts).values({ kind: 'contract_expiring', severity: 'warn', dedupeKey: `contract_expiring:${row.id}:2999-01-01`, payloadJson: '{}', createdAt: now.toISOString(), scheduledFor: '2999-01-01T09:00:00' });
  await deleteCommitment(db, row.id);
  expect(await db.select().from(commitments)).toHaveLength(0);
  expect(await db.select().from(alerts).where(eq(alerts.kind, 'contract_expiring'))).toHaveLength(0);
  await upsertCandidates(db, [cand()], new Set(['commitment:name:VATTENFALL']));
  expect(await db.select().from(commitments)).toHaveLength(0);
});

test('the one-time repair suggests a type for recorded fixed costs without one, and leaves the owner\'s own', async () => {
  const { db, cat } = await setup();
  await db.insert(commitments).values([
    { label: 'KPN Mobiel', amountCents: 2700, cadence: 'monthly', categoryId: cat, confirmed: 1, active: 1, detectedJson: '{"seen":3}' },
    { label: 'KPN Internet', amountCents: 5000, cadence: 'monthly', categoryId: cat, confirmed: 1, active: 1, detectedJson: '{"seen":3,"edited":true}' },
    { label: 'Vattenfall', amountCents: 9900, cadence: 'monthly', categoryId: cat, confirmed: 1, active: 1, type: 'other' },
  ]);
  expect(await repairFixedTypes(db)).toBe(1);
  expect((await db.select().from(commitments).orderBy(commitments.id)).map((r) => [r.label, r.type, r.provider])).toEqual([['KPN Mobiel', 'phone', 'KPN'], ['KPN Internet', null, null], ['Vattenfall', 'other', null]]);
  expect(await repairFixedTypes(db)).toBe(0); // once
});
