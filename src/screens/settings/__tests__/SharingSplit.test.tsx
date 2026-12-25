import type { ReactNode } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { createHouseholdRow, addMember } from '@/sharing/repo';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { splitAdapter } from '@/sharing/adapters/split';
import { recordSettlement, setSplit } from '@/data/repos/split';
import { eq } from 'drizzle-orm';
import { shareMembers } from '@/data/schema';
import { SharingSplit } from '../SharingSplit';
import { Sharing } from '../Sharing';

jest.setTimeout(30000);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true, replace: jest.fn() }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({ getSecret: async () => null, setSecret: async () => undefined, deleteSecret: async () => undefined }))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
const NOW = new Date('2026-10-04T10:00:00.000Z');
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  const demo = () => jest.requireActual('@/state/session').useSession.getState().demo;
  return { ...actual, getClock: () => () => (demo() ? actual.demoClock() : new Date('2026-10-04T10:00:00.000Z')), useClock: () => (demo() ? actual.demoClock() : new Date('2026-10-04T10:00:00.000Z')) };
});

let client: QueryClient;
beforeEach(() => {
  mockDb = makeTestDb().db;
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light', themeMode: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockPush.mockClear();
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' }));
const wrap = (ui: ReactNode) => <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
const ME = 'a'.repeat(32), SARA = 'b'.repeat(32);
async function household(me = ME) {
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: me, now: NOW });
  await addMember(mockDb, { id: ME, name: 'Mohamed', color: 'brand', publicKey: 'AAAA', joinedAt: '2026-08-01T00:00:00.000Z' });
  await addMember(mockDb, { id: SARA, name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: '2026-08-02T00:00:00.000Z' });
}
const rent = (payerId: string, over = {}) => ({ kind: 'commitment' as const, attachedId: 7, label: 'Rent', amountCents: 120000, payerId, mode: 'equal' as const, since: '2026-09-01', cadence: 'monthly' as const, dueDay: 1, dueMonth: null, categoryKey: 'wonen', ...over });
const lidl = (payerId: string) => ({ kind: 'purchase' as const, attachedId: 3, label: 'Lidl', amountCents: 1001, payerId, mode: 'equal' as const, shares: { [ME]: 500, [SARA]: 501 }, purchaseShareId: 'd'.repeat(32), since: '2026-10-02' });

async function screen(node: ReactNode = <SharingSplit />) {
  const r = await render(wrap(node));
  await waitFor(() => expect(r.getByTestId(/^screen-sharing-split/)).toBeTruthy(), { timeout: 8000 });
  return r;
}

test('the creditor sees who owes, the share card, the fixed costs, Paid by, and a Settle up that opens the sheet with the amount', async () => {
  await household();
  await setSplit(mockDb, rent(ME), NOW); // 1 Sep and 1 Oct are due: Sara owes 1200 less her purchase's 5,00 share of Lidl
  await setSplit(mockDb, lidl(SARA), NOW);
  const r = await screen();
  expect(r.getByText(/^.?Sara.? owes you$/)).toBeTruthy();
  expect(r.getAllByText('€1,195.00').length).toBeGreaterThan(0);
  expect(r.getByText('Your share')).toBeTruthy();
  expect(r.getByText('Shared fixed costs')).toBeTruthy();
  expect(r.getByText('Rent')).toBeTruthy();
  expect(r.getByText(/^Paid by .*Sara/)).toBeTruthy();
  expect(r.getByText('Lidl')).toBeTruthy();
  await fireEvent.press(r.getByText('Settle up'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-settle', props: { memberId: SARA, name: 'Sara', cents: 119500 } });
});

// A member who owns no shared cost has no split sheet to enter their income in: the screen has its own row for it.
test('the income-for-splitting row shows my income (or that it is not set) and opens the income sheet', async () => {
  await household(SARA);
  await setSplit(mockDb, rent(ME), NOW);
  let r = await screen();
  expect(r.getByText('Your income for splitting')).toBeTruthy();
  expect(r.getByText('not set')).toBeTruthy();
  await fireEvent.press(r.getByText('Your income for splitting'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-income' });
  await mockDb.update(shareMembers).set({ splitIncomeCents: 200000 }).where(eq(shareMembers.id, SARA));
  client.clear();
  r = await screen();
  expect(r.getAllByText('€2,000.00').length).toBeGreaterThan(0);
});

test('the debtor sees "You owe" and a Settle up that opens the ask sheet', async () => {
  await household(SARA);
  await splitAdapter.apply(mockDb, 's1', { kind: 'commitment', label: 'Rent', amountCents: 120000, payerId: ME, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 1, categoryKey: 'wonen' }, { author: ME, createdBy: ME, now: NOW } as never);
  const r = await screen();
  expect(r.getByText(/^You owe .?Mohamed.?$/)).toBeTruthy();
  await fireEvent.press(r.getByText('Settle up'));
  expect(useOverlay.getState().sheet?.id).toBe('share-settle-owe');
});

test('settled at zero shows the Settled list and no Settle up', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  await recordSettlement(mockDb, { fromId: SARA, toId: ME, amountCents: 60000, day: '2026-10-02' }, NOW);
  const r = await screen();
  expect(r.queryByText('Settle up')).toBeNull();
  expect(r.getByText(/^Transfer from .*Sara/)).toBeTruthy();
});

test('no splits: the empty frame with its one button', async () => {
  await household();
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-empty')).toBeTruthy(), { timeout: 8000 });
  await fireEvent.press(r.getByText('Mark a fixed cost as shared'));
  expect(mockPush).toHaveBeenCalledWith('/plan/fixed');
});

test('the demo frame: balance, Paid by and the settled transfer', async () => {
  useSession.setState({ demo: true });
  const r = await screen();
  expect(r.getByText(/^.?Sara.? owes you$/)).toBeTruthy();
  expect(r.getAllByText('€86.40').length).toBeGreaterThan(0);
  expect(r.getByText(/^Paid by .*Sara/)).toBeTruthy();
  expect(r.getByText(/^Transfer to .*Sara/)).toBeTruthy();
});

test('the demo owe frame says You owe Sara and opens the ask sheet', async () => {
  useSession.setState({ demo: true, state: 'owe' });
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-owe')).toBeTruthy(), { timeout: 8000 });
  expect(r.getByText(/^You owe .?Sara.?$/)).toBeTruthy();
  await fireEvent.press(r.getByText('Settle up'));
  expect(useOverlay.getState().sheet?.id).toBe('share-settle-owe');
});

test('the demo empty frame', async () => {
  useSession.setState({ demo: true, state: 'empty' });
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-empty')).toBeTruthy(), { timeout: 8000 });
});

test.each<[Lang, string, string]>([['nl', '^.?Sara.? is je schuldig$', 'Betaald door .*Sara'], ['ar', '^لك عند .?Sara.?$', 'مدفوعة من .*Sara']])('%s: the demo frame in the language', async (lang, owes, paid) => {
  useSession.setState({ demo: true, lang });
  const r = await screen();
  expect(r.getByText(new RegExp(owes))).toBeTruthy();
  expect(r.getByText(new RegExp(paid))).toBeTruthy();
});

test('dark theme renders the frame', async () => {
  useSession.setState({ demo: true, theme: 'dark', themeMode: 'dark' });
  const r = await screen();
  expect(r.getByTestId('balance-card')).toBeTruthy();
});

test('the Sharing row shows the real balance for a household and routes to the screen', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  const r = await render(wrap(<Sharing />));
  await waitFor(() => expect(r.getByText('⁨Sara⁩ owes you €600.00')).toBeTruthy(), { timeout: 8000 });
  await fireEvent.press(r.getByText('Split and settle up'));
  expect(mockPush).toHaveBeenCalledWith('/plan/shared');
  await act(async () => undefined);
});

test('the demo group frame: the net under a neutral kicker and one row per netted pair', async () => {
  useSession.setState({ demo: true, state: 'group' });
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-group')).toBeTruthy(), { timeout: 8000 });
  expect(r.getByText('Net balance')).toBeTruthy();
  expect(r.queryByText(/owes you/)).toBeNull(); // never a bilateral debt
  expect(r.queryByText('Settle up')).toBeNull();
  await fireEvent.press(r.getByText('Cas'));
  expect(useOverlay.getState().sheet?.id).toBe('share-settle-owe');
});

test('the demo proposal frame: a row proposes marking the transfer as settled and opens the sheet', async () => {
  useSession.setState({ demo: true, state: 'proposal' });
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-proposal')).toBeTruthy(), { timeout: 8000 });
  await fireEvent.press(r.getByTestId('settle-proposal'));
  expect(useOverlay.getState().sheet?.id).toBe('share-settle');
});

test('a real credit equal to what is owed is proposed with the member, amount and day prefilled', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  const accountId = await upsertAccount(mockDb, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(mockDb, [{ accountId, bookingDate: '2026-10-03', amountCents: 60000, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:x', displayName: 'x', source: 'camt', dedupeHash: 'c1', needsReview: 0, createdAt: 't' }]);
  const r = await screen();
  await fireEvent.press(r.getByTestId('settle-proposal'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-settle', props: { memberId: SARA, cents: 60000, day: '2026-10-03', transactionId: inserted[0] } });
});


test('UI3: a member who left still owing next to an active one owing: every row is listed, not only the first', async () => {
  await household();
  const CAS = 'c'.repeat(32);
  await addMember(mockDb, { id: CAS, name: 'Cas', color: 'koffie', publicKey: 'AAAA', joinedAt: '2026-08-03T00:00:00.000Z' });
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  await mockDb.update(shareMembers).set({ removedAt: '2026-10-02T00:00:00.000Z' }).where(eq(shareMembers.id, CAS));
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-group')).toBeTruthy(), { timeout: 8000 });
  expect(r.getByText('Sara')).toBeTruthy();
  expect(r.getByText('Cas')).toBeTruthy(); // the one who left still shows while they owe
  expect(r.getByText('Net balance')).toBeTruthy();
});

test('UI5: without a household the screen keeps its header, asks the question of the setup page and has one button', async () => {
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-nohousehold')).toBeTruthy(), { timeout: 8000 });
  expect(r.getByText('Do you share costs with a partner?')).toBeTruthy();
  expect(r.getByText('No account and no server. What you share goes from phone to phone, encrypted.')).toBeTruthy();
  await fireEvent.press(r.getByText('Set up'));
  expect(useOverlay.getState().sheet?.id).toBe('share-pair');
  expect(r.getByText('Plan')).toBeTruthy(); // the way back
  expect(r.queryByText('Mark a fixed cost as shared')).toBeNull(); // nobody to share with
});

test('UI6: with only me in the household the empty state offers no dead-end button', async () => {
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: ME, now: NOW });
  await addMember(mockDb, { id: ME, name: 'Mohamed', color: 'brand', publicKey: 'AAAA', joinedAt: '2026-08-01T00:00:00.000Z' });
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-empty')).toBeTruthy(), { timeout: 8000 });
  expect(r.queryByText('Mark a fixed cost as shared')).toBeNull();
});

test('UI9: a shared fixed cost row says what it is, its ratio and your share', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  const r = await screen();
  expect(r.getByLabelText(/^Rent, 50 \/ 50, your share .*600\.00$/)).toBeTruthy();
});

test('F3: only the purchases of the period are listed, and a household whose only history is older is not empty', async () => {
  await household();
  await setSplit(mockDb, { ...lidl(SARA), since: '2026-05-02' }, NOW); // long before the period (24 Sep to 23 Oct)
  const r = await screen();
  expect(r.queryByText('Lidl')).toBeNull();
  expect(r.getByTestId('balance-card')).toBeTruthy();
});
