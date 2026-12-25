import fs from 'node:fs';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { categories, commitments, incomeSources, purchases, shareMembers, shareOutbox, shareSettlements, shareSplits } from '@/data/schema';
import { recordLocalChange } from '@/sharing/record';
import { ShareLeakError } from '@/sharing/shareable';
import { clearHousehold, getHousehold, sharedTypes } from '@/sharing/repo';
import { snapshotRecords } from '@/sharing/compact';
import { backfillStep } from '@/sharing/backfill';
import { EARLY, NOW, on, pair2, syncBoth, type Phone } from '@/sharing/testHelpers';
import { vetMemberRecords } from '@/sharing/members';
import { applyIncoming } from '@/sharing/incoming';
import * as clock from '@/lib/clock';
import { saveCommitment, deactivateCommitment, deleteCommitment, upsertCandidates } from '../planWrite';
import { listSettlements, listSplits, mainIncomeCents, recordSettlement, setMyIncome, setSplit } from '../split';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('@/sharing/testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('@/sharing/testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('@/sharing/testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

const fieldsOf = async (p: Phone) => (await p.db.select().from(shareOutbox)).map((r) => JSON.parse(r.record) as { field: string; entity: { type: string }; value: unknown });
const rentInput = (p: Phone, over = {}) => ({ kind: 'commitment' as const, attachedId: 7, label: 'Rent', amountCents: 120000, payerId: p.memberId!, mode: 'equal' as const, since: '2026-10-01', cadence: 'monthly' as const, dueDay: 1, dueMonth: null, categoryKey: 'wonen', ...over });
const clearOutbox = (...ps: Phone[]) => Promise.all(ps.map((p) => p.db.delete(shareOutbox)));
const incomeOf = async (p: Phone, id: string) => (await p.db.select().from(shareMembers).where(eq(shareMembers.id, id)))[0].splitIncomeCents;

test('setSplit writes whitelisted records only; a private split writes none; forbidden keys throw', async () => {
  const { a } = await pair2([], EARLY);
  await clearOutbox(a);
  await on(a, () => setSplit(a.db, rentInput(a), NOW));
  const sent = await fieldsOf(a);
  expect(new Set(sent.map((r) => r.field))).toEqual(new Set(['_created', 'kind', 'label', 'amountCents', 'payerId', 'mode', 'percents', 'shares', 'since', 'until', 'cadence', 'dueDay', 'dueMonth', 'categoryKey', 'purchaseShareId']));
  expect(JSON.stringify(sent)).not.toMatch(/attachedId|localId/);
  const [row] = await listSplits(a.db);
  await a.db.update(shareSplits).set({ private: 1 }).where(eq(shareSplits.id, row.id));
  await clearOutbox(a);
  await on(a, () => setSplit(a.db, rentInput(a, { amountCents: 130000 }), NOW));
  expect(await fieldsOf(a)).toEqual([]);
  for (const k of ['transactionId', 'localId', 'attachedId']) {
    await expect(on(a, () => recordLocalChange(a.db, 'split', row.id, { [k]: 3 }, NOW))).rejects.toBeInstanceOf(ShareLeakError);
  }
});

test('two phones: the split arrives with attachedId null and no echo; snapshots carry split and settle', async () => {
  const { a, b, carrier } = await pair2([], EARLY);
  await on(a, () => setSplit(a.db, rentInput(a), NOW));
  await syncBoth(a, b, carrier);
  const got = await listSplits(b.db);
  expect(got).toHaveLength(1);
  expect(got[0]).toMatchObject({ attachedId: null, label: 'Rent', amountCents: 120000, payerId: a.memberId });
  expect(await fieldsOf(b)).toEqual([]);
  await on(b, () => recordSettlement(b.db, { fromId: a.memberId!, toId: b.memberId!, amountCents: 500, day: '2026-10-04' }, NOW));
  await syncBoth(a, b, carrier);
  const h = (await getHousehold(a.db))!;
  const snap = await on(a, () => snapshotRecords(a.db, a.memberId!, h.keyGen));
  expect(new Set(snap.map((r) => r.entity.type))).toEqual(expect.objectContaining(new Set(['split', 'settle', 'member'])));
});

test('settle: only the creditor records; the other phone receives it; no transactionId on the wire', async () => {
  const { a, b, carrier } = await pair2([], EARLY);
  await expect(on(a, () => recordSettlement(a.db, { fromId: a.memberId!, toId: b.memberId!, amountCents: 500, day: '2026-10-04' }, NOW))).rejects.toThrow();
  expect(await listSettlements(a.db)).toEqual([]);
  await clearOutbox(b);
  await on(b, () => recordSettlement(b.db, { fromId: a.memberId!, toId: b.memberId!, amountCents: 500, day: '2026-10-04' }, NOW));
  expect(new Set((await fieldsOf(b)).map((r) => r.field))).toEqual(new Set(['_created', 'fromId', 'toId', 'amountCents', 'day']));
  await syncBoth(b, a, carrier);
  expect((await listSettlements(a.db))[0]).toMatchObject({ amountCents: 500, transactionId: null });
  expect(await fieldsOf(a)).toEqual([]);
});

test('setMyIncome: own record, received by the other; a forged or out-of-range value is dropped', async () => {
  const { a, b, carrier } = await pair2([], EARLY);
  await on(a, () => setMyIncome(a.db, 300000, NOW));
  expect(await incomeOf(a, a.memberId!)).toBe(300000);
  await syncBoth(a, b, carrier);
  expect(await incomeOf(b, a.memberId!)).toBe(300000);
  await on(a, () => setMyIncome(a.db, null, NOW));
  await syncBoth(a, b, carrier);
  expect(await incomeOf(b, a.memberId!)).toBeNull();

  const rec = (author: string, value: unknown) => ({ id: Math.random().toString(16).slice(2), entity: { type: 'member' as const, shareId: a.memberId! }, field: 'splitIncomeCents', value, hlc: { wall: NOW.getTime(), counter: 0, member: author }, author, keyGen: 1 });
  const kept = await on(b, () => vetMemberRecords(b.db, b.memberId!, [rec(b.memberId!, 5), rec(a.memberId!, -1), rec(a.memberId!, 1e12), rec(a.memberId!, 1.5), rec(a.memberId!, '9'), rec(a.memberId!, 100)]));
  expect(kept.map((r) => r.value)).toEqual([100]);
  await on(b, () => applyIncoming(b.db, [rec(b.memberId!, 5)], NOW));
  expect(await incomeOf(b, a.memberId!)).toBeNull();
  await expect(on(a, () => setMyIncome(a.db, -1, NOW))).rejects.toThrow();
  await expect(on(a, () => setMyIncome(a.db, 1e12, NOW))).rejects.toThrow();
});

async function rentCommitment(a: Phone) {
  const cat = (await a.db.select().from(categories).where(eq(categories.key, 'wonen')))[0] ?? (await a.db.insert(categories).values({ key: 'wonen', name: 'Wonen', kind: 'fixed' }).returning())[0];
  const input = { label: 'Rent', amountCents: 120000, cadence: 'monthly' as const, dueDay: 1, dueMonth: null, categoryId: cat.id };
  return { input, id: await saveCommitment(a.db, input) };
}

test('a label-only edit re-records in place; a money edit of a window with a past occurrence ends it today and starts a new row', async () => {
  const { a } = await pair2([], EARLY);
  const { input, id } = await rentCommitment(a);
  await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id, since: '2020-01-01' }), NOW));
  await clearOutbox(a);
  await on(a, () => saveCommitment(a.db, { ...input, id, label: 'Huur' }));
  expect((await listSplits(a.db)).map((r) => r.label)).toEqual(['Huur']);
  expect((await fieldsOf(a)).map((r) => r.field)).toEqual(['label']);
  await clearOutbox(a);
  await on(a, () => saveCommitment(a.db, { ...input, id, label: 'Huur', amountCents: 125000 }));
  const rows = await listSplits(a.db);
  expect(rows.map((r) => [r.amountCents, r.since === '2020-01-01', r.until != null])).toEqual([[120000, true, true], [125000, false, false]]);
  expect(rows[0].until).toBe(rows[1].since); // contiguous windows
  expect(rows[1].shareId).not.toBe(rows[0].shareId);
  expect(new Set((await fieldsOf(a)).map((r) => r.field))).toEqual(new Set(['until', '_created', 'kind', 'label', 'amountCents', 'payerId', 'mode', 'percents', 'shares', 'since', 'until', 'cadence', 'dueDay', 'dueMonth', 'categoryKey', 'purchaseShareId']));
});

test('deactivating a commitment ends its split (history stays); a mark that never had a due occurrence is retracted with a tombstone', async () => {
  const { a } = await pair2([], EARLY);
  const { id } = await rentCommitment(a);
  await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id, since: '2020-01-01' }), NOW));
  await clearOutbox(a);
  await on(a, () => deactivateCommitment(a.db, id));
  const rows = await listSplits(a.db);
  expect(rows).toHaveLength(1);
  expect(rows[0].until).not.toBeNull();
  expect((await fieldsOf(a)).map((r) => r.field)).toEqual(['until']);
  const { id: id2 } = await rentCommitment(a);
  await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id2, since: '2027-06-01' }), NOW));
  await clearOutbox(a);
  await on(a, () => deactivateCommitment(a.db, id2));
  expect((await listSplits(a.db)).map((r) => r.attachedId)).toEqual([id]);
  expect((await fieldsOf(a)).map((r) => r.field)).toEqual(['_deleted']);
});

test('deleting a shared fixed cost ends its split like "no longer active" (history stays; a never-due mark is retracted)', async () => {
  const { a } = await pair2([], EARLY);
  const { id } = await rentCommitment(a);
  await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id, since: '2020-01-01' }), NOW));
  await clearOutbox(a);
  await on(a, () => deleteCommitment(a.db, id));
  const rows = await listSplits(a.db);
  expect(rows).toHaveLength(1);
  expect(rows[0].until).not.toBeNull();
  expect((await fieldsOf(a)).map((r) => r.field)).toEqual(['until']);
  const { id: id2 } = await rentCommitment(a);
  await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id2, since: '2027-06-01' }), NOW));
  await clearOutbox(a);
  await on(a, () => deleteCommitment(a.db, id2));
  expect((await listSplits(a.db)).map((r) => r.attachedId)).toEqual([id]);
  expect((await fieldsOf(a)).map((r) => r.field)).toEqual(['_deleted']);
});

test('removing a member leaves old splits and settles in place', async () => {
  const { a, b, carrier } = await pair2([], EARLY);
  await on(a, () => setSplit(a.db, rentInput(a), NOW));
  await on(b, () => recordSettlement(b.db, { fromId: a.memberId!, toId: b.memberId!, amountCents: 500, day: '2026-10-04' }, NOW));
  await syncBoth(a, b, carrier);
  await a.db.update(shareMembers).set({ removedAt: NOW.toISOString() }).where(eq(shareMembers.id, b.memberId!));
  expect(await listSplits(a.db)).toHaveLength(1);
  expect(await listSettlements(a.db)).toHaveLength(1);
});

test('clearHousehold empties both tables; split and settle are always on with no marker storm', async () => {
  const { a, b, carrier } = await pair2([], EARLY);
  const types = await sharedTypes(a.db);
  expect(types.has('split') && types.has('settle')).toBe(true);
  await on(a, () => setSplit(a.db, rentInput(a), NOW));
  await on(b, () => recordSettlement(b.db, { fromId: a.memberId!, toId: b.memberId!, amountCents: 500, day: '2026-10-04' }, NOW));
  await syncBoth(a, b, carrier);
  expect(await a.db.all(sql`select key from settings where key like 'share.backfill.%'`)).toEqual([]);
  expect(await on(a, () => backfillStep(a.db, NOW, 100))).toBe(0);
  await on(a, () => clearHousehold(a.db));
  expect(await a.db.select().from(shareSplits)).toEqual([]);
  expect(await a.db.select().from(shareSettlements)).toEqual([]);
});

test('a received purchase does not carry the receiver as its payer', async () => {
  const { a, b, carrier } = await pair2(['purchase']);
  const id = (await a.db.insert(purchases).values({ source: 'manual', merchant: 'Lidl', merchantKey: 'name:lidl', purchasedAt: '2026-10-01', totalCents: 1000, status: 'pending', createdAt: NOW.toISOString() }).returning({ id: purchases.id }))[0].id;
  await on(a, () => recordLocalChange(a.db, 'purchase', id, 'created', NOW));
  await syncBoth(a, b, carrier);
  const got = (await b.db.select().from(purchases))[0];
  expect(got.origin).toBe('member');
  expect(got.memberId).toBe(a.memberId);
});

test('a split of a Private purchase is never recorded; a purchase made Private later stops further edits, nothing is retracted', async () => {
  const { a } = await pair2([], EARLY);
  const buy = async (priv: number) => (await a.db.insert(purchases).values({ source: 'manual', merchant: 'Lidl', merchantKey: 'name:lidl' + priv, purchasedAt: '2026-10-01', totalCents: 1000, status: 'pending', createdAt: NOW.toISOString(), private: priv }).returning({ id: purchases.id }))[0].id;
  const input = (id: number, total = 1000) => ({ kind: 'purchase' as const, attachedId: id, label: 'Lidl', amountCents: total, payerId: a.memberId!, mode: 'equal' as const, shares: { [a.memberId!]: total }, purchaseShareId: 'd'.repeat(32) });
  const priv = await buy(1);
  await clearOutbox(a);
  await on(a, () => setSplit(a.db, input(priv), NOW));
  expect(await fieldsOf(a)).toEqual([]);
  const open = await buy(0);
  await on(a, () => setSplit(a.db, input(open), NOW));
  expect((await fieldsOf(a)).length).toBeGreaterThan(1);
  await a.db.update(purchases).set({ private: 1 }).where(eq(purchases.id, open));
  await clearOutbox(a);
  await on(a, () => setSplit(a.db, input(open, 2000), NOW));
  expect(await fieldsOf(a)).toEqual([]); // no edit, and no tombstone either
  expect((await listSplits(a.db)).find((s) => s.attachedId === open)!.amountCents).toBe(2000);
});

test('docs: the decision entry supersedes row 4', () => {
  const text = fs.readFileSync(path.resolve(__dirname, '../../../../docs/DECISIONS.md'), 'utf8');
  expect(text).toContain('Superseded 4 Oct 2026');
  expect(text).toContain('Shared household costs');
});

test('COR3: an invoice that changes a shared fixed cost\'s amount reaches its split, like a confirm-sheet edit', async () => {
  const { a } = await pair2([], EARLY);
  const { id } = await rentCommitment(a);
  await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id, since: '2020-01-01' }), NOW));
  const { applyInvoice } = require('@/integrations/mail/match') as typeof import('@/integrations/mail/match');
  await on(a, () => applyInvoice(a.db, { kind: 'invoice', merchant: 'Rent', total_cents: 125000 } as never, 'Rent', NOW));
  const rows = await listSplits(a.db);
  expect(rows.map((r) => [r.amountCents, r.until != null])).toEqual([[120000, true], [125000, false]]);
});

test('a detection of a changed amount leaves a recorded shared cost (and its split) as the owner has it', async () => {
  const { a } = await pair2([], EARLY);
  const { id } = await rentCommitment(a);
  await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id, since: '2020-01-01' }), NOW));
  await a.db.update(commitments).set({ merchantKey: 'name:rent' }).where(eq(commitments.id, id));
  const { upsertCandidates } = require('../planWrite') as typeof import('../planWrite');
  await on(a, () => upsertCandidates(a.db, [{ kind: 'commitment', merchantKey: 'name:rent', displayName: 'Rent', medianAmountCents: 125000, cadence: 'monthly', typicalDay: 1, typicalMonth: null, lastSeen: '2026-10-01' } as never], new Set()));
  expect((await listSplits(a.db)).map((r) => [r.amountCents, r.until != null])).toEqual([[120000, false]]);
});

// Clarity C6: the bank's debit gives a shared estimate its day, its month and, when its own was a guess, its amount. The split follows, so both set aside for the same bill.
describe("a shared estimate that the bank's debit joins", () => {
  afterEach(() => jest.restoreAllMocks());
  async function joined(since: string) {
    jest.spyOn(clock, 'getClock').mockReturnValue(() => NOW);
    const { a, b, carrier } = await pair2([], EARLY);
    const { input } = await rentCommitment(a); // makes the category
    const [{ id }] = await a.db.insert(commitments).values({ label: 'Waterschapsbelasting', amountCents: 21200, cadence: 'yearly', dueDay: 1, dueMonth: 3, categoryId: input.categoryId, confirmed: 1, active: 1, merchantKey: 'calendar:waterschapsbelasting', detectedJson: '{"origin":"calendar"}' }).returning({ id: commitments.id });
    await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id, label: 'Waterschapsbelasting', amountCents: 21200, since, cadence: 'yearly', dueDay: 1, dueMonth: 3 }), NOW));
    await on(a, () => upsertCandidates(a.db, [{ kind: 'commitment', merchantKey: 'name:WATER', displayName: 'WATERSCHAPSBELASTING', medianAmountCents: 23900, cadence: 'yearly', typicalDay: 26, typicalMonth: 2, lastSeen: '2026-02-26' } as never], new Set()));
    await syncBoth(a, b, carrier);
    return Promise.all([a, b].map(async (p) => (await listSplits(p.db)).map((r) => [r.amountCents, r.cadence, r.dueDay, r.dueMonth, r.until != null])));
  }

  test('before its first bill: the split changes in place, on both phones', async () => {
    const want = [[23900, 'yearly', 26, 2, false]];
    expect(await joined('2026-10-01')).toEqual([want, want]);
  });
  test('after a bill: what was shared stays, a new split goes on with the figures of the bank', async () => {
    const [mine] = await joined('2026-01-01');
    expect(mine).toEqual([[21200, 'yearly', 1, 3, true], [23900, 'yearly', 26, 2, false]]);
  });
  test('in another frequency (T5-h): the split follows as after a save, the past stays monthly and a quarterly split goes on', async () => {
    jest.spyOn(clock, 'getClock').mockReturnValue(() => NOW);
    const { a, b, carrier } = await pair2([], EARLY);
    const { input } = await rentCommitment(a);
    const id = await saveCommitment(a.db, { label: 'Water', amountCents: 2900, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: input.categoryId });
    await on(a, () => setSplit(a.db, rentInput(a, { attachedId: id, label: 'Water', amountCents: 2900, since: '2026-09-01' }), NOW));
    await on(a, () => upsertCandidates(a.db, [{ kind: 'commitment', merchantKey: 'name:WATER', displayName: 'WATER', medianAmountCents: 8700, cadence: 'quarterly', typicalDay: 20, typicalMonth: 9, lastSeen: '2026-09-20' } as never], new Set()));
    await syncBoth(a, b, carrier);
    for (const p of [a, b]) {
      expect((await listSplits(p.db)).map((r) => [r.amountCents, r.cadence, r.dueDay, r.dueMonth, r.since, r.until])).toEqual([[2900, 'monthly', 1, null, '2026-09-01', '2026-10-04'], [8700, 'quarterly', 20, 9, '2026-10-04', null]]);
    }
  });
});

test('UI1: two saves at once leave one live window and one purchase split, not two', async () => {
  const { a } = await pair2([], EARLY);
  const { id } = await rentCommitment(a);
  const results = await on(a, () => Promise.all([setSplit(a.db, rentInput(a, { attachedId: id }), NOW), setSplit(a.db, rentInput(a, { attachedId: id }), NOW)]));
  expect(results[0]).toBe(results[1]);
  expect(await listSplits(a.db)).toHaveLength(1);
  const lidl = () => ({ kind: 'purchase' as const, attachedId: 9, label: 'Lidl', amountCents: 1000, payerId: a.memberId!, mode: 'equal' as const, purchaseShareId: 'd'.repeat(32), since: '2026-10-03' });
  const b = (await a.db.select().from(shareMembers)).find((m) => m.id !== a.memberId)!.id;
  const input = { ...lidl(), shares: { [a.memberId!]: 500, [b]: 500 } };
  await on(a, () => Promise.all([setSplit(a.db, input, NOW), setSplit(a.db, input, NOW)]));
  expect((await listSplits(a.db)).filter((r) => r.kind === 'purchase')).toHaveLength(1);
});

test('UI2: the same settle-up twice within 10 seconds is recorded once; a later one, or another amount, is a new settle-up', async () => {
  const { a, b } = await pair2([], EARLY);
  const s = { fromId: b.memberId!, toId: a.memberId!, amountCents: 500, day: '2026-10-04' };
  const both = await on(a, () => Promise.allSettled([recordSettlement(a.db, s, NOW), recordSettlement(a.db, s, NOW)]));
  expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(await listSettlements(a.db)).toHaveLength(1);
  await on(a, () => recordSettlement(a.db, { ...s, amountCents: 600 }, new Date(NOW.getTime() + 1000)));
  await on(a, () => recordSettlement(a.db, s, new Date(NOW.getTime() + 11_000)));
  expect(await listSettlements(a.db)).toHaveLength(3);
});

// A member's income for splitting starts from the main income source, per month.
test('mainIncomeCents is the main active source per month, and null without one', async () => {
  const { a } = await pair2([], EARLY);
  expect(await mainIncomeCents(a.db)).toBeNull();
  await a.db.insert(incomeSources).values({ label: 'Side', amountCents: 10000, cadence: 'monthly', isPrimary: 0, confirmed: 1, active: 1 });
  expect(await mainIncomeCents(a.db)).toBeNull();
  await a.db.insert(incomeSources).values({ label: 'Salary', amountCents: 2400000, cadence: 'yearly', isPrimary: 1, confirmed: 1, active: 1 });
  expect(await mainIncomeCents(a.db)).toBe(200000);
});
