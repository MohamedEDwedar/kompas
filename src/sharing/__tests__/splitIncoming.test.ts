import { makeTestDb } from '@/data/__tests__/testDb';
import { eq } from 'drizzle-orm';
import { shareFields, shareMembers, shareSettlements, shareSplits } from '@/data/schema';
import { createHousehold } from '../household';
import { applyIncoming } from '../incoming';
import type { ChangeRecord, SharedType } from '../records';
import { getHousehold } from '../repo';
import { NOW } from '../testHelpers';

let mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => mockStore.get(k) ?? null,
  set: async (k: string, v: string) => { mockStore.set(k, v); },
  delete: async (k: string) => { mockStore.delete(k); },
}) }));

// COR4/COR6/SEC2 at the incoming layer: who wrote the fields, a roster that arrives late, and a record written under someone else's clock.
const B = 'b'.repeat(32), C = 'c'.repeat(32);
const SHARE = (n: number) => String(n).padStart(32, '0');
const T = NOW.getTime();
let seq = 0;
const rec = (type: SharedType, shareId: string, field: string, value: unknown, author: string, wall = T - 10): ChangeRecord =>
  ({ id: `s${++seq}`, entity: { type, shareId }, field, value, hlc: { wall, counter: 0, member: author }, author, keyGen: 1 });
const memberRecs = (id: string, author: string) => [rec('member', id, '_created', true, author), rec('member', id, 'name', 'Cas', author), rec('member', id, 'color', 'vers', author), rec('member', id, 'publicKey', btoa('k'.repeat(32)), author), rec('member', id, 'joinedAt', '2026-09-01T09:00:00.000Z', author)];
const splitRecs = (shareId: string, payer: string, extra: Record<string, unknown> = {}) => Object.entries({ _created: true, kind: 'commitment', label: 'Rent', amountCents: 120000, payerId: payer, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen', ...extra })
  .map(([f, v]) => rec('split', shareId, f, v, payer));

async function setup() {
  mockStore = new Map();
  const t = makeTestDb();
  await createHousehold(t.db, 'Home', 'Me', NOW);
  const me = (await getHousehold(t.db))!.myMemberId;
  await applyIncoming(t.db, memberRecs(B, me), NOW);
  return { db: t.db, me };
}
const splits = (db: Awaited<ReturnType<typeof setup>>['db']) => db.select().from(shareSplits);

test('COR6: a split naming a member whose roster record has not arrived waits, and lands when the member does', async () => {
  const { db, me } = await setup();
  await applyIncoming(db, splitRecs(SHARE(1), C), NOW);
  expect(await splits(db)).toEqual([]);
  await applyIncoming(db, memberRecs(C, me), NOW); // a later batch
  expect((await splits(db)).map((r) => [r.shareId, r.payerId])).toEqual([[SHARE(1), C]]);
});

test('COR6: the roster is applied first inside one batch, whatever the order of its records', async () => {
  const { db, me } = await setup();
  await applyIncoming(db, [...splitRecs(SHARE(1), C), ...memberRecs(C, me)], NOW);
  expect(await splits(db)).toHaveLength(1);
  expect(await db.select().from(shareMembers)).toHaveLength(3);
});

test('SEC2: a record whose clock names another member than its author is dropped', async () => {
  const { db } = await setup();
  const forged = splitRecs(SHARE(2), B).map((r) => ({ ...r, author: 'a'.repeat(32) }));
  await applyIncoming(db, forged, NOW);
  expect(await splits(db)).toEqual([]);
});

test('COR4: a split someone else claims in B\'s name as payer is not stored', async () => {
  const { db, me } = await setup();
  const recs = splitRecs(SHARE(3), B).map((r) => ({ ...r, hlc: { ...r.hlc, member: me }, author: me })); // me writes it, naming B the payer
  await applyIncoming(db, recs, NOW);
  expect(await splits(db)).toEqual([]);
});

test('COR4: a settle is deleted only by the creditor', async () => {
  const { db, me } = await setup();
  const settle = (sid: string) => Object.entries({ _created: true, fromId: me, toId: B, amountCents: 5000, day: '2026-10-03' }).map(([f, v]) => rec('settle', sid, f, v, B));
  await applyIncoming(db, settle(SHARE(4)), NOW);
  expect(await db.select().from(shareSettlements)).toHaveLength(1);
  await applyIncoming(db, [rec('settle', SHARE(4), '_deleted', true, me, T - 5)], NOW);
  expect(await db.select().from(shareSettlements)).toHaveLength(1); // the debtor cannot erase it
  await applyIncoming(db, [rec('settle', SHARE(4), '_deleted', true, B, T - 4)], NOW);
  expect(await db.select().from(shareSettlements)).toEqual([]);
});

// What a phone on an older version does with a correction (C8), shown with a kind that this version does not know: it refuses that record, takes the rest of
// the file, and keeps no clock of it, so the next file brings it again.
test('C8: a kind this version does not know is refused, the rest of the file is applied, and it can still arrive later', async () => {
  const { db } = await setup();
  await applyIncoming(db, [...splitRecs(SHARE(5), B, { kind: 'of-later' }), ...splitRecs(SHARE(6), B)], NOW);
  expect((await splits(db)).map((r) => r.shareId)).toEqual([SHARE(6)]);
  expect(await db.select().from(shareFields).where(eq(shareFields.shareId, SHARE(5)))).toEqual([]);
  await applyIncoming(db, splitRecs(SHARE(5), B), NOW); // the same file, read by a version that knows it
  expect((await splits(db)).map((r) => r.shareId)).toEqual([SHARE(6), SHARE(5)]);
});
