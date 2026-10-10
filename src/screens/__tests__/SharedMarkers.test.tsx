import type { ReactNode } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { accounts, liabilities, liabilityPurchases, purchases, transactions, shareFields, shareLinks, shareOutbox, wishlist } from '@/data/schema';
import { addWish, decideWish } from '@/data/repos/wishlist';
import { insertOwnPurchase } from '@/test-utils/ownPurchase';
import { insertMailReceipt } from '@/data/repos/receipts';
import { addItem, createList, updateItem } from '@/data/repos/shopping';
import { loadListDetail } from '@/services/shopping/detail';
import { loadStoreDetail } from '@/hooks/useStoreDetail';
import { purchaseAdapter } from '@/sharing/adapters/purchase';
import { encodeHlc } from '@/sharing/hlc';
import { backfillStep } from '@/sharing/backfill';
import { addMember, createHouseholdRow, setPrivate, setSharedType } from '@/sharing/repo';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '@/components/Sheet';
import { ShareItem } from '@/components/sheets/ShareItem';
import { PlanWishlist } from '../PlanWishlist';
import { Agenda } from '../Agenda';
import { addManualTask } from '@/data/repos/tasks';
import { PlanLiabilities } from '../PlanLiabilities';
import { addLiabilityPurchase, liabilityForProvider } from '@/data/repos/liabilities';

// Task 13: the shared markers, the Private switch and the typed to-do, on a real database with a household.
jest.mock('expo-router', () => ({ usePathname: () => '/agenda', useRouter: () => ({ push: jest.fn(), back: jest.fn(), setParams: jest.fn(), canGoBack: () => true }), useLocalSearchParams: () => ({}) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async () => undefined }) }));
jest.mock('@/hooks/useTriageSettings', () => ({ useTriageSettings: () => ({ enabled: true }) }));
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => new Date('2026-10-04T12:00:00.000Z') }));

const NOW = new Date('2026-10-04T10:00:00.000Z');
const SARA = 'a'.repeat(32);
const sheet = (node: ReactNode) => withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>));
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 40)); });

async function household(types: Array<'wish' | 'task' | 'purchase'> = ['wish']) {
  mockDb = makeTestDb().db;
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(mockDb, { id: 'me', name: 'Mohamed', color: 'brand', publicKey: 'k', joinedAt: NOW.toISOString() });
  await addMember(mockDb, { id: SARA, name: 'Sara', color: 'vers', publicKey: 'k', joinedAt: NOW.toISOString() });
  for (const t of types) await setSharedType(mockDb, t, true);
}
/** The row arrived from Sara: every clock of it is hers. */
async function bySara(id: number, type: 'wish' | 'task') {
  const sid = (await mockDb.select().from(shareLinks).where(eq(shareLinks.localId, id))).find((l) => l.entityType === type)!.shareId;
  await mockDb.update(shareFields).set({ hlc: encodeHlc({ wall: Date.parse('2026-10-04T08:24:00Z'), counter: 0, member: SARA }) }).where(eq(shareFields.shareId, sid));
}
const outbox = () => mockDb.select().from(shareOutbox);

beforeEach(() => {
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' }));

async function wishes(lang: Lang = 'en') {
  useSession.setState({ lang });
  const r = await render(withQueryClient(withSafeArea(<PlanWishlist />)));
  await settle();
  return r;
}

test('a shared wish by Sara says "added by Sara"; a private wish has no marker; the header names who it is shared with', async () => {
  await household();
  const theirs = await addWish(mockDb, { label: 'Sneakers', amountCents: 8000 }, NOW);
  await bySara(theirs, 'wish');
  await setSharedType(mockDb, 'wish', false);
  const lamp = await addWish(mockDb, { label: 'Lamp', amountCents: 4000 }, NOW); // made while the switch was off, shared by the switch-on backfill
  await setPrivate(mockDb, 'wish', lamp, true); // ... unless it is Private: no marker, only the lock
  await setSharedType(mockDb, 'wish', true);
  await backfillStep(mockDb, NOW, 100);
  const r = await wishes();
  expect(r.getAllByTestId('shared-marker')).toHaveLength(1);
  expect(r.getByText('added by')).toBeTruthy();
  expect(r.getAllByText('Sara').length).toBeGreaterThan(0);
  expect(r.getByText('shared with')).toBeTruthy();
});

test.each(['nl', 'ar'] as const)('the marker words translate in %s; the name stays as written', async (lang) => {
  await household();
  const id = await addWish(mockDb, { label: 'Sneakers', amountCents: 8000 }, NOW);
  await bySara(id, 'wish');
  const r = await wishes(lang);
  expect(r.queryByText('added by')).toBeNull();
  expect(r.getAllByText('Sara').length).toBeGreaterThan(0);
});

test('dark theme renders the marker too', async () => {
  await household();
  const id = await addWish(mockDb, { label: 'Sneakers', amountCents: 8000 }, NOW);
  await bySara(id, 'wish');
  useSession.setState({ theme: 'dark' });
  const r = await wishes();
  expect(r.getByText('added by')).toBeTruthy();
});

test('a switched-off type shows no marker, no lock and no "shared with"', async () => {
  await household();
  const id = await addWish(mockDb, { label: 'Sneakers', amountCents: 8000 }, NOW);
  await mockDb.update(wishlist).set({ private: 1 }).where(eq(wishlist.id, id));
  await setSharedType(mockDb, 'wish', false);
  const r = await wishes();
  expect(r.queryByTestId('shared-marker')).toBeNull();
  expect(r.queryByText('Private')).toBeNull();
  expect(r.queryByText('shared with')).toBeNull();
});

test('a shared row opens its sharing sheet; Private sets the column, shows the lock, sends nothing and the next edit writes no row', async () => {
  await household();
  const id = await addWish(mockDb, { label: 'Sneakers', amountCents: 8000 }, NOW);
  await bySara(id, 'wish');
  const before = (await outbox()).length;
  const list = await wishes();
  await fireEvent.press(list.getByText('Sneakers'));
  const open = useOverlay.getState().sheet!;
  expect(open.id).toBe('share-item');
  const r = await render(sheet(<ShareItem {...(open.props as object)} />));
  await settle();
  expect(r.getByText('Sara · 4 Oct 10:24')).toBeTruthy();
  await fireEvent.press(r.getByLabelText('Private'));
  await waitFor(async () => expect((await mockDb.select({ p: wishlist.private }).from(wishlist).where(eq(wishlist.id, id)))[0].p).toBe(1));
  expect((await outbox()).length).toBe(before);
  const again = await wishes();
  expect(again.getByText('Private')).toBeTruthy(); // the lock chip
  expect(again.queryByTestId('shared-marker')).toBeNull();
  await decideWish(mockDb, id, 'dropped', NOW); // an edit after Private
  expect((await outbox()).length).toBe(before);
});

test('a shared typed to-do shows who added it on the Agenda row; tapping it opens share-item', async () => {
  await household(['task']);
  const id = await addManualTask(mockDb, { kind: 'action', title: 'Verzekering vergelijken', dueAt: '2026-10-20' }, NOW);
  await bySara(id, 'task');
  const r = await render(withQueryClient(withSafeArea(<Agenda />)));
  await settle();
  expect(r.getByText('Verzekering vergelijken')).toBeTruthy();
  expect(r.getByText('added by')).toBeTruthy();
  await fireEvent.press(r.getByText('Verzekering vergelijken'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { type: 'task', localId: id } });
});

test('member purchases list under "From the household" and change no total', async () => {
  mockDb = makeTestDb().db;
  await insertOwnPurchase(mockDb, { source: 'mail', merchant: 'Lidl', merchantKey: 'name:lidl', orderId: null, purchasedAt: '2026-10-01', totalCents: 1000, paymentMethod: 'ideal', categoryId: null, messageRef: null, rawJson: null, dedupeHash: 'own', items: [] }, NOW);
  const alone = await loadStoreDetail(mockDb, 'name:lidl', NOW, 'en');
  expect(alone!.household).toBeUndefined();
  await purchaseAdapter.apply(mockDb, 'm1', { merchant: 'Lidl', purchasedAt: '2026-10-02', totalCents: 2345 }, { author: SARA, now: NOW });
  const both = await loadStoreDetail(mockDb, 'name:lidl', NOW, 'en');
  expect(both!.household).toHaveLength(1);
  expect(both!.household![0].amount).toMatch(/23[.,]45/);
  expect({ ...both!, household: undefined }).toEqual({ ...alone!, household: undefined }); // every total, month and row is as before
  expect((await mockDb.select().from(purchases).where(eq(purchases.origin, 'member'))).length).toBe(1);
});

test('a shared list loads each item with its marker and lock, names the others, and the Private switch of an item sends nothing', async () => {
  mockDb = makeTestDb().db;
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(mockDb, { id: 'me', name: 'Mohamed', color: 'brand', publicKey: 'k', joinedAt: NOW.toISOString() });
  await addMember(mockDb, { id: SARA, name: 'Sara', color: 'vers', publicKey: 'k', joinedAt: NOW.toISOString() });
  await setSharedType(mockDb, 'list', true);
  const l = await createList(mockDb, { name: 'Week', rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: [] }, NOW);
  const a = await addItem(mockDb, { listId: l, text: 'melk', productId: null, origin: 'typed' }, NOW);
  const b = await addItem(mockDb, { listId: l, text: 'kaas', productId: null, origin: 'typed' }, NOW);
  await setPrivate(mockDb, 'listItem', b, true);
  const sent = (await outbox()).length;
  const d = (await loadListDetail(mockDb, l))!;
  expect(d.shared).toEqual({ others: ['Sara'] });
  expect(d.items.find((i) => i.id === a)).toMatchObject({ marker: { kind: 'added', author: 'Mohamed' } });
  expect(d.items.find((i) => i.id === b)).toMatchObject({ priv: true });
  expect(d.items.find((i) => i.id === b)!.marker).toBeUndefined();
  await updateItem(mockDb, b, { qty: 3 }, NOW);
  expect((await outbox()).length).toBe(sent);
});

// The Outstanding screen (Screen/PlanLiabilities-Shared): the owner's own pay-later order read from mail is a shared `receipt` row.
async function payLater(merchant: string, key: string) {
  const [acc] = await mockDb.select({ id: accounts.id }).from(accounts);
  const rid = (await insertMailReceipt(mockDb, { merchant, orderId: null, purchasedAt: '2026-10-01', totalCents: 10300, paymentMethod: 'klarna', messageRef: key, rawJson: '{}', items: [] }, NOW))!.id;
  const [{ tx }] = await mockDb.insert(transactions).values({ accountId: acc.id, bookingDate: '2026-10-01', valueDate: '2026-10-01', amountCents: -10300, currency: 'EUR', descriptionRaw: merchant, merchantKey: `name:${key}`, source: 'manual', dedupeHash: `receipt:${rid}`, needsReview: 0, createdAt: NOW.toISOString() }).returning({ tx: transactions.id });
  const lid = (await liabilityForProvider(mockDb, 'klarna', 'Klarna', NOW))!;
  await addLiabilityPurchase(mockDb, { liabilityId: lid, merchant, amountCents: 10300, plan: 'pay_later_30', schedule: [{ due: '2026-10-28', amountCents: 10300 }], source: 'mail', categoryId: null, transactionId: tx, purchasedAt: '2026-10-01', receiptId: rid }, NOW);
  return rid;
}

// C1: a pay-later order's marker comes from its receipt (shared as `receipt`, under the `purchase` household switch).
test('Outstanding: an own shared receipt shows its marker, a Private one the chip, a member purchase is absent and changes no total (EN/NL/AR)', async () => {
  for (const lang of ['en', 'nl', 'ar'] as const) {
    await household(['purchase']);
    await mockDb.insert(accounts).values({ provider: 'manual', name: 'Betaal', role: 'current', createdAt: NOW.toISOString() });
    await payLater('bol.com', 'bol');
    const zal = await payLater('Zalando', 'zalando');
    await setPrivate(mockDb, 'receipt', zal, true);
    useSession.setState({ lang });
    const queryMeta = async () => (await mockDb.select().from(liabilities)).map((l) => l.currentBalanceCents).join();
    const draw = async () => { const r = await render(withQueryClient(withSafeArea(<PlanLiabilities />))); await settle(); return r; };
    const before = await draw();
    const meta = (await queryMeta())!;
    expect(before.getAllByTestId('shared-marker')).toHaveLength(1); // bol.com; Zalando shows the lock instead
    expect(before.getAllByText(lang === 'en' ? 'Private' : lang === 'nl' ? 'Privé' : 'خاص').length).toBeGreaterThan(0);
    before.unmount();
    await purchaseAdapter.apply(mockDb, 'm1', { merchant: 'Bol', purchasedAt: '2026-10-02', totalCents: 9999 }, { author: SARA, now: NOW });
    const after = await draw();
    expect(after.getAllByTestId('shared-marker')).toHaveLength(1);
    expect(after.queryByText(/99[.,]99/)).toBeNull();
    expect(await queryMeta()).toBe(meta);
    expect((await mockDb.select().from(liabilityPurchases)).length).toBe(2);
    after.unmount();
  }
});
