import { categories, commitments, shareSplits } from '@/data/schema';
import { NOW, on, pair2, syncBoth, type Phone } from '@/sharing/testHelpers';
import { syntheticIds } from '@/sharing/yourShare';
import { cycleFor } from '@/engine/cycle';
import { cycleQuantities } from '@/engine/budget';
import { makeTestDb } from '@/data/__tests__/testDb';
import { cycles } from '@/data/schema';
import { setSetting } from '../settings';
import { rolloverCyclesIfNeeded } from '@/services/sync/rollover';
import { loadCycleInputs } from '../engineInputs';
import { loadCycleInputsMany } from '../cycleBatch';
import { listCommitmentDetails, listCommitments, fixedDueAndPaid } from '../commitments';
import { removeSplit, setSplit, recordSettlement } from '../split';

jest.mock('@/integrations/secrets/secureStore', () => ({
  getSecret: async (k: string) => require('@/sharing/testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('@/sharing/testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('@/sharing/testHelpers').phoneStore().delete(k); },
}));

const OCT = cycleFor(24, new Date('2026-10-04T10:00:00Z'));
const SEP = cycleFor(24, new Date('2026-09-10T10:00:00Z'));

async function insertRent(p: Phone) {
  const cat = (await p.db.insert(categories).values({ key: 'wonen', name: 'Wonen', kind: 'fixed' }).returning())[0];
  return (await p.db.insert(commitments).values({ label: 'Rent', amountCents: 120000, cadence: 'monthly', dueDay: 1, categoryId: cat.id, confirmed: 1, active: 1, showInFixed: 1, createdAt: 'x', updatedAt: 'x' } as never).returning({ id: commitments.id }))[0].id;
}
const split = (p: Phone, attachedId: number, over = {}) => ({ kind: 'commitment' as const, attachedId, label: 'Rent', amountCents: 120000, payerId: p.memberId!, mode: 'equal' as const, since: '2026-10-01', cadence: 'monthly' as const, dueDay: 1, dueMonth: null, categoryKey: 'wonen', ...over });
const rawOf = (p: Phone) => (p as unknown as { raw: { prepare: (q: string) => unknown } }).raw;
const stmts = async (raw: { prepare: (q: string) => unknown }, fn: () => Promise<unknown>) => {
  const orig = raw.prepare.bind(raw);
  let n = 0;
  raw.prepare = (q: string) => { n++; return orig(q); };
  await fn();
  raw.prepare = orig;
  return n;
};

test('a shared 1200 rent at 50/50 counts 600 for the owner and a 600 synthetic line for the member', async () => {
  const { a, b, carrier } = await pair2([]);
  const rent = await on(a, () => insertRent(a));
  await on(a, () => setSplit(a.db, split(a, rent), NOW));
  await syncBoth(a, b, carrier);
  expect((await on(a, () => loadCycleInputs(a.db, OCT))).commitments.find((c) => c.id === rent)!.amountCents).toBe(60000);
  const bIn = await on(b, () => loadCycleInputs(b.db, OCT));
  expect(bIn.commitments.filter((c) => c.id < 0).map((c) => c.amountCents)).toEqual([60000]);
  expect(cycleQuantities(bIn).fixedDueCents).toBe(60000);
  // the batch reader agrees with the single one
  expect((await on(b, () => loadCycleInputsMany(b.db, [OCT])))[0]).toEqual(bIn);
  expect((await on(a, () => loadCycleInputsMany(a.db, [OCT])))[0].commitments).toEqual((await on(a, () => loadCycleInputs(a.db, OCT))).commitments);
});

test('a closed cycle before since is unchanged; removing the split restores today', async () => {
  const { a } = await pair2([]);
  const rent = await on(a, () => insertRent(a));
  const before = await on(a, () => loadCycleInputs(a.db, SEP));
  const beforeOct = await on(a, () => loadCycleInputs(a.db, OCT));
  await on(a, () => setSplit(a.db, split(a, rent), NOW));
  expect(await on(a, () => loadCycleInputs(a.db, SEP))).toEqual(before);
  expect((await on(a, () => loadCycleInputs(a.db, OCT))).commitments[0].amountCents).toBe(60000);
  const row = (await a.db.select().from(shareSplits))[0];
  await on(a, () => removeSplit(a.db, row.shareId!, NOW));
  expect(await on(a, () => loadCycleInputs(a.db, OCT))).toEqual(beforeOct);
});

test('Review Focus 4: no split means the same statements, with or without a household', async () => {
  const solo = makeTestDb();
  expect(await stmts(solo.raw, () => loadCycleInputs(solo.db, OCT))).toBe(3);
  expect(await stmts(solo.raw, () => loadCycleInputsMany(solo.db, [OCT, SEP]))).toBe(6);
  const { a } = await pair2([]);
  await on(a, () => insertRent(a));
  expect(await stmts(rawOf(a), () => loadCycleInputs(a.db, OCT))).toBe(3);
  expect(await stmts(rawOf(a), () => loadCycleInputsMany(a.db, [OCT, SEP]))).toBe(6);
  expect(await stmts(rawOf(a), () => listCommitments(a.db))).toBe(1);
  expect(await stmts(rawOf(a), () => listCommitmentDetails(a.db))).toBe(1);
  expect(await stmts(rawOf(a), () => fixedDueAndPaid(a.db, OCT.start, OCT.end))).toBe(2);
});

test('the list readers show the share; a member sees a row of its own', async () => {
  const { a, b, carrier } = await pair2([]);
  const rent = await on(a, () => insertRent(a));
  await on(a, () => setSplit(a.db, split(a, rent), NOW));
  await syncBoth(a, b, carrier);
  expect((await on(a, () => listCommitments(a.db)))[0].amountCents).toBe(60000);
  const aRows = await on(a, () => listCommitmentDetails(a.db));
  expect(aRows[0]).toMatchObject({ id: rent, amountCents: 120000, share: { yourShareCents: 60000, ratio: '50 / 50' } });
  expect((await on(a, () => fixedDueAndPaid(a.db, OCT.start, OCT.end))).dueCents).toBe(60000);
  const syntheticId = syntheticIds([(await b.db.select().from(shareSplits))[0].shareId!]).values().next().value!;
  const bRows = await on(b, () => listCommitmentDetails(b.db));
  expect(bRows).toEqual([expect.objectContaining({ id: syntheticId, label: 'Rent', amountCents: 120000, categoryLabel: expect.any(String), share: expect.objectContaining({ yourShareCents: 60000 }) })]);
  expect((await on(b, () => listCommitments(b.db))).map((c) => [c.id, c.amountCents])).toEqual([[syntheticId, 60000]]);
  expect((await on(b, () => fixedDueAndPaid(b.db, OCT.start, OCT.end))).dueCents).toBe(60000);
});

test('a settle from the member to the payer inside the cycle pays the synthetic line', async () => {
  const { a, b, carrier } = await pair2([]);
  const rent = await on(a, () => insertRent(a));
  await on(a, () => setSplit(a.db, split(a, rent), NOW));
  await syncBoth(a, b, carrier);
  await on(a, () => recordSettlement(a.db, { fromId: b.memberId!, toId: a.memberId!, amountCents: 60000, day: '2026-10-03' }, NOW));
  await syncBoth(a, b, carrier);
  const syntheticId = syntheticIds([(await b.db.select().from(shareSplits))[0].shareId!]).values().next().value!;
  const inp = await on(b, () => loadCycleInputs(b.db, OCT));
  expect(inp.paidCommitmentIds).toContain(syntheticId);
  expect(cycleQuantities(inp).fixedRemainingCents).toBe(0);
  expect((await on(b, () => fixedDueAndPaid(b.db, OCT.start, OCT.end))).dueCents).toBe(0);
});

test('stop sharing: the split is tombstoned for the other phone, the cost is in full again, and a period already closed keeps its stored figures', async () => {
  const { a, b, carrier } = await pair2([]);
  await on(a, () => setSetting(a.db, 'payday', 24));
  const rent = await on(a, () => insertRent(a));
  await a.db.insert(cycles).values({ startDate: '2026-09-24', endDate: '2026-10-23', expectedIncomeCents: 0, closed: 0 });
  await on(a, () => setSplit(a.db, split(a, rent), NOW));
  await syncBoth(a, b, carrier);
  await on(a, () => rolloverCyclesIfNeeded(a.db, new Date('2026-11-05T10:00:00Z')));
  const closed = () => a.db.select().from(cycles).then((r) => r.find((c) => c.startDate === '2026-09-24')!);
  const before = (await closed()).summaryJson;
  expect(JSON.parse(before!).fixed.dueCents).toBe(60000); // closed while shared
  const row = (await a.db.select().from(shareSplits))[0];
  await on(a, () => removeSplit(a.db, row.shareId!, new Date('2026-11-06T10:00:00Z')));
  await syncBoth(a, b, carrier, new Date('2026-11-06T10:00:00Z'));
  expect((await on(a, () => loadCycleInputs(a.db, cycleFor(24, new Date('2026-11-06T10:00:00Z'))))).commitments[0].amountCents).toBe(120000);
  expect((await closed()).summaryJson).toBe(before);
  expect(await b.db.select().from(shareSplits)).toHaveLength(0); // the other phone no longer has the line
  expect(await on(b, () => listCommitments(b.db))).toEqual([]);
});
