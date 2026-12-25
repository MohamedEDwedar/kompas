import { renderHook, waitFor, act } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { eq } from 'drizzle-orm';
import { setSetting } from '@/data/repos/settings';
import { addItem, createList } from '@/data/repos/shopping';
import { shareMembers, shareOutbox, wishlist } from '@/data/schema';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { backfillStep } from '@/sharing/backfill';
import { createHouseholdRow, addMember, setSharedType } from '@/sharing/repo';
import { fileWhen, loadSharing, pendingByKind, seenWhen, useSharing } from '../useSharing';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

const NOW = new Date('2026-10-04T10:00:00.000Z');
beforeEach(() => {
  mockDb = makeTestDb().db;
  useSession.setState({ demo: false, lang: 'en' });
});

async function household() {
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(mockDb, { id: 'me', name: 'Mohamed', color: 'brand', publicKey: 'AAAA', joinedAt: '2026-10-01T00:00:00.000Z' });
  await addMember(mockDb, { id: 'sara', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: '2026-10-02T00:00:00.000Z' });
}
const outbox = (entity: { type: string; shareId: string }, field: string, i: number) =>
  mockDb.insert(shareOutbox).values({ id: `r${i}`, record: JSON.stringify({ id: `r${i}`, entity, field }), createdAt: 'x' });

test('without a household: nothing, every switch off', async () => {
  expect(await loadSharing(mockDb)).toEqual({ household: null, members: [], types: { list: false, wish: false, purchase: false, goal: false, task: false }, counts: { list: 0, wish: 0, one: null }, problems: { file: false, carrier: null }, sync: null });
});

test('a household: its name, the active members in join order with who is me, and the carrier defaulting to the file', async () => {
  await household();
  await mockDb.insert(shareMembers).values({ id: 'gone', name: 'Old', color: 'koffie', publicKey: 'AAAA', joinedAt: 'x', removedAt: 'y' });
  const m = await loadSharing(mockDb);
  expect(m.household).toMatchObject({ name: 'Thuis', carrier: 'file', lastSyncAt: null });
  expect(m.members.map((x) => [x.name, x.isMe])).toEqual([['Mohamed', true], ['Sara', false]]);
});

test('what is known of the other phones: my last file, and what each of theirs named and when it was opened', async () => {
  await household();
  expect((await loadSharing(mockDb)).sync).toEqual({ manual: true, problem: null, waiting: 0, sent: null, lastSyncAt: null, peers: [{ name: 'Sara', got: null, openedAt: null, wroteAt: null }] });
  await setSetting(mockDb, 'share.sent', { ids: ['b1'], at: '2026-10-04T08:00:00.000Z' });
  await setSetting(mockDb, 'share.peer.sara', { got: ['b1'], at: '2026-10-04T09:00:00.000Z' });
  await setSetting(mockDb, 'share.problem.file', true);
  expect((await loadSharing(mockDb)).sync).toMatchObject({ problem: 'file', sent: { ids: ['b1'], at: '2026-10-04T08:00:00.000Z' }, peers: [{ name: 'Sara', got: ['b1'], openedAt: '2026-10-04T09:00:00.000Z' }] });
  await mockDb.update(shareMembers).set({ removedAt: '2026-10-04T09:30:00.000Z' }).where(eq(shareMembers.id, 'sara'));
  expect((await loadSharing(mockDb)).sync!.peers).toEqual([]); // somebody who left is waited for no longer
});

test('changes waiting count items, not their fields; lists and their items are one switch', async () => {
  await household();
  await outbox({ type: 'wish', shareId: 'w1' }, 'label', 1);
  await outbox({ type: 'wish', shareId: 'w1' }, 'amount', 2);
  await outbox({ type: 'listItem', shareId: 'i1' }, 'name', 3);
  await outbox({ type: 'list', shareId: 'l1' }, 'name', 4);
  await outbox({ type: 'member', shareId: 'sara' }, 'name', 5);
  expect((await loadSharing(mockDb)).sync!.waiting).toBe(4);
  expect(await pendingByKind(mockDb)).toEqual({ wish: 1, list: 2 });
});

test('C8: a shared cost and a settle-up that wait are counted too, each by its own name', async () => {
  await household();
  await outbox({ type: 'split', shareId: 's1' }, 'until', 1);
  await outbox({ type: 'split', shareId: 's2' }, '_created', 2);
  await outbox({ type: 'split', shareId: 's2' }, 'amountCents', 3);
  await outbox({ type: 'settle', shareId: 'p1' }, '_created', 4);
  expect(await pendingByKind(mockDb)).toEqual({ split: 2, settle: 1 });
});

test('C8: a switch that was just turned on counts what it will send, once, in both places', async () => {
  await household();
  const wish = (label: string, priv = 0) => mockDb.insert(wishlist).values({ label, amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked', private: priv });
  await wish('Bike'); await wish('Tent'); await wish('Gift', 1);
  const list = await createList(mockDb, { name: 'Week', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: [] }, NOW);
  await addItem(mockDb, { listId: list, text: 'milk', productId: null, origin: 'typed' }, NOW);
  expect(await pendingByKind(mockDb)).toEqual({});
  await setSharedType(mockDb, 'wish', true);
  await setSharedType(mockDb, 'list', true);
  await setSharedType(mockDb, 'goal', true); // nothing to send
  expect(await pendingByKind(mockDb)).toEqual({ wish: 2, list: 2 });
  expect((await loadSharing(mockDb)).sync!.waiting).toBe(4);
  await addItem(mockDb, { listId: list, text: 'bread', productId: null, origin: 'typed' }, NOW); // recorded by itself, with its list
  expect(await pendingByKind(mockDb)).toEqual({ wish: 2, list: 3 });
  await backfillStep(mockDb, NOW, 1); // half way: one is in the outbox, the others are still to come
  expect((await loadSharing(mockDb)).sync!.waiting).toBe(5);
  await backfillStep(mockDb, NOW, 100);
  expect(await pendingByKind(mockDb)).toEqual({ wish: 2, list: 3 });
  await mockDb.delete(shareOutbox); // sent
  expect((await loadSharing(mockDb)).sync!.waiting).toBe(0);
});

test('the switches persist across a refetch and a write refreshes the screen', async () => {
  await household();
  const r = await renderHook(() => useSharing(), { wrapper: ({ children }) => withQueryClient(children) });
  await waitFor(() => expect(r.result.current.model?.household?.name).toBe('Thuis'));
  expect(r.result.current.model!.types.wish).toBe(false);
  await act(async () => { await r.result.current.setType.mutateAsync({ type: 'wish', on: true }); });
  expect((await loadSharing(mockDb)).types).toMatchObject({ wish: true, list: false });
});

test('when a member was last seen and when the last file travelled, in English fragments', () => {
  const at = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
  expect(seenWhen(null, NOW)).toBeNull();
  expect(seenWhen(at(0), NOW)).toBe('just now');
  expect(seenWhen(at(2), NOW)).toBe('2 min ago');
  expect(seenWhen(at(180), NOW)).toBe('3 h ago');
  expect(seenWhen('2026-09-15T08:00:00.000Z', NOW)).toBe('15 Sep');
  expect(fileWhen(null, NOW)).toEqual({ day: null, time: '' });
  expect(fileWhen('2026-10-04T08:14:00.000Z', NOW)).toEqual({ day: 'today', time: '10:14' });
  expect(fileWhen('2026-10-03T19:14:00.000Z', NOW)).toEqual({ day: 'yesterday', time: '21:14' });
  expect(fileWhen('2026-09-15T19:14:00.000Z', NOW)).toEqual({ day: '15 Sep', time: '21:14' });
});
