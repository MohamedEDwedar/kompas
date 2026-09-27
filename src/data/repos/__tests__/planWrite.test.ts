import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { budgets, categories, commitments, goals, incomeSources, provisions } from '@/data/schema';
import { getSetting } from '../settings';
import { listCandidates } from '../candidates';
import type { Candidate } from '@/engine/recurring';
import {
  upsertCandidates, listDismissedKeys, confirmCandidate, dismissCandidate, confirmAllSure,
  saveIncome, saveCommitment, deactivateCommitment, saveProvision, saveGoal, setBudgetLimit,
} from '../planWrite';

const cand = (over: Partial<Candidate> = {}): Candidate => ({
  kind: 'commitment', merchantKey: 'name:ZIGGO', displayName: 'Ziggo', cadence: 'monthly', medianAmountCents: 5200, typicalDay: 10, typicalMonth: null,
  occurrences: 6, firstSeen: '2026-04-10', lastSeen: '2026-09-10', seen: ['2026-09-10', '2026-08-10'], confidence: 1, suggestedCategoryId: null, role: null, ...over,
});
async function setup() {
  const t = makeTestDb();
  await seedTaxonomyAndRules(t.db);
  const catId = async (key: string) => (await t.db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  return { ...t, catId };
}

test('upsert inserts new candidates as unconfirmed rows, then updates them; listCandidates reads both kinds', async () => {
  const { db, catId } = await setup();
  expect(await upsertCandidates(db, [cand({ suggestedCategoryId: await catId('abonnementen') }), cand({ kind: 'income', merchantKey: 'iban:NL01', displayName: 'Werkgever B.V.', medianAmountCents: 245000, typicalDay: 24, role: 'primary-income' })], new Set())).toEqual({ inserted: 2, updated: 0 });
  expect(await upsertCandidates(db, [cand({ medianAmountCents: 5400, lastSeen: '2026-10-10' })], new Set())).toEqual({ inserted: 0, updated: 1 });
  const list = await listCandidates(db, false);
  expect(list.map((c) => [c.kind, c.name, c.amountCents, c.categoryKey, c.sure, c.day])).toEqual([
    ['commitment', 'Ziggo', 5400, 'abonnementen', true, 10],
    ['income', 'Werkgever B.V.', 245000, 'inkomen', true, 24],
  ]);
  expect(list[0]).toEqual(expect.objectContaining({ seenCount: 6, lastSeenIso: '2026-10-10', role: null }));
  expect(list[1].role).toBe('primary-income');
});

test('a candidate without a category falls back to overig; a low-confidence one is not sure', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [cand({ confidence: 0.7 })], new Set());
  expect((await listCandidates(db, false))[0]).toEqual(expect.objectContaining({ categoryKey: 'overig', sure: false }));
});

test('a confirmed row only gets its lastSeen moved; its amount and label stay the owner\'s', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [cand()], new Set());
  const [c] = await listCandidates(db, false);
  await confirmCandidate(db, 'commitment', c.id, { label: 'Internet', amountCents: 5000 });
  await upsertCandidates(db, [cand({ medianAmountCents: 9999, lastSeen: '2026-11-10' })], new Set());
  const [row] = await db.select().from(commitments);
  expect(row).toEqual(expect.objectContaining({ label: 'Internet', amountCents: 5000, confirmed: 1, lastSeen: '2026-11-10' }));
  expect(await listCandidates(db, false)).toEqual([]);
});

test('dismiss deletes the row and remembers the key; upsert then skips it', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [cand()], new Set());
  const [c] = await listCandidates(db, false);
  await dismissCandidate(db, 'commitment', c.id);
  expect(await db.select().from(commitments)).toEqual([]);
  const dismissed = await listDismissedKeys(db);
  expect([...dismissed]).toEqual(['commitment:name:ZIGGO']);
  expect(await upsertCandidates(db, [cand()], dismissed)).toEqual({ inserted: 0, updated: 0 });
});

test('confirm all sure confirms only confidence ≥ 0.8', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [cand(), cand({ merchantKey: 'name:DISNEY', displayName: 'Disney+', confidence: 0.7 }), cand({ kind: 'income', merchantKey: 'iban:NL01', displayName: 'Werkgever', confidence: 0.9 })], new Set());
  expect(await confirmAllSure(db)).toBe(2);
  expect((await listCandidates(db, false)).map((c) => c.name)).toEqual(['Disney+']);
});

test('saveIncome inserts and updates; making one primary sets payday and clears the others', async () => {
  const { db } = await setup();
  const a = await saveIncome(db, { label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, makePrimary: true });
  const b = await saveIncome(db, { label: 'Toeslag', amountCents: 12000, cadence: 'monthly', dayOfMonth: 20, month: null, makePrimary: true });
  await saveIncome(db, { id: a, label: 'Salaris', amountCents: 340000, cadence: 'monthly', dayOfMonth: 25, month: null });
  const rows = await db.select().from(incomeSources);
  expect(rows.map((r) => [r.id, r.amountCents, r.isPrimary, r.confirmed])).toEqual([[a, 340000, 0, 1], [b, 12000, 1, 1]]);
  expect(await getSetting(db, 'payday')).toBe(20);
});

test('saveCommitment and deactivateCommitment', async () => {
  const { db, catId } = await setup();
  const id = await saveCommitment(db, { label: 'Huur', amountCents: 95000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: await catId('wonen') });
  await deactivateCommitment(db, id);
  expect((await db.select().from(commitments))[0]).toEqual(expect.objectContaining({ label: 'Huur', confirmed: 1, active: 0 }));
});

test('saveProvision derives the monthly set-aside; saveGoal and setBudgetLimit upsert', async () => {
  const { db, catId } = await setup();
  const p = await saveProvision(db, { label: 'APK', annualAmountCents: 40000, nextDue: '2027-04-01', categoryId: await catId('overig') });
  expect((await db.select().from(provisions).where(eq(provisions.id, p)))[0].monthlySetAsideCents).toBe(3333);
  const g = await saveGoal(db, { label: 'Laptop', targetCents: 140000, monthlyContributionCents: 10000, deadline: '2027-06-01', manualBalanceCents: 20000 });
  await saveGoal(db, { id: g, label: 'Laptop', targetCents: 150000, monthlyContributionCents: 10000, deadline: null, manualBalanceCents: null });
  expect((await db.select().from(goals))[0]).toEqual(expect.objectContaining({ targetCents: 150000, deadline: null, isBuffer: 0 }));
  const cat = await catId('boodschappen');
  await setBudgetLimit(db, cat, 48000);
  await setBudgetLimit(db, cat, 50000);
  expect((await db.select().from(budgets)).map((b) => [b.categoryId, b.limitCents])).toEqual([[cat, 50000]]);
});
