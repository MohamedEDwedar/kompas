import type { ReactNode } from 'react';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { createHouseholdRow, addMember } from '@/sharing/repo';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { splitAdapter } from '@/sharing/adapters/split';
import { listSettlements, recordSettlement, setSplit } from '@/data/repos/split';
import { setSetting } from '@/data/repos/settings';
import { settleAdapter } from '@/sharing/adapters/settle';
import { eq } from 'drizzle-orm';
import { incomeSources, shareMembers } from '@/data/schema';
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

test('square: the words, no amount and no Settle up; "Not from Sara" on what this phone recorded takes it back and says what is owed then', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  await recordSettlement(mockDb, { fromId: SARA, toId: ME, amountCents: 60000, day: '2026-10-02' }, NOW);
  const r = await screen();
  expect(r.getByTestId('screen-sharing-split-even')).toBeTruthy();
  expect(within(r.getByTestId('balance-card')).getByText("You're even")).toBeTruthy();
  expect(within(r.getByTestId('balance-card')).queryByText(/€/)).toBeNull();
  expect(r.queryByText('Settle up')).toBeNull();
  expect(r.getByText(/^Transfer from .*Sara/)).toBeTruthy();
  const back = r.getByText('Not from ⁨Sara⁩');
  await act(async () => { fireEvent.press(back); fireEvent.press(back); }); // twice: once
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('⁨Sara⁩ owes you €600.00'));
  expect(await listSettlements(mockDb)).toEqual([]);
  await waitFor(() => expect(r.getByText('Settle up')).toBeTruthy());
});

test('what the other phone recorded has no way back here', async () => {
  await household(SARA);
  await splitAdapter.apply(mockDb, 's1', { kind: 'commitment', label: 'Rent', amountCents: 120000, payerId: ME, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 1, categoryKey: 'wonen' }, { author: ME, createdBy: ME, now: NOW } as never);
  await settleAdapter.apply(mockDb, 'e1', { fromId: SARA, toId: ME, amountCents: 10000, day: '2026-10-02' }, { author: ME, createdBy: ME, now: NOW } as never);
  const r = await screen();
  expect(r.getByText('Transfer to ⁨Mohamed⁩')).toBeTruthy();
  expect(r.queryByText(/^Not from/)).toBeNull();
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
  expect(r.getByText(/^Transfer from .*Sara/)).toBeTruthy();
  expect(within(r.getByTestId('sync-line')).getByText('12 changes are waiting for ⁨Sara⁩.')).toBeTruthy();
  await fireEvent.press(r.getByText('Not from ⁨Sara⁩'));
  expect(useOverlay.getState().toast?.text).toBe('⁨Sara⁩ owes you €131.40');
});

test('the demo owe frame says You owe Sara and opens the ask sheet', async () => {
  useSession.setState({ demo: true, state: 'owe' });
  const r = await render(wrap(<SharingSplit />));
  await waitFor(() => expect(r.getByTestId('screen-sharing-split-owe')).toBeTruthy(), { timeout: 8000 });
  expect(r.getByText(/^You owe .?Sara.?$/)).toBeTruthy();
  expect(r.getByText('Synced 5 min ago')).toBeTruthy();
  expect(r.queryByText(/^Not from/)).toBeNull(); // only the one who received the money takes it back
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

test.each([
  ['proposal', ['€86.40 came in on 3 Sep', '⁨S. Jansen⁩ · Is this from ⁨Sara⁩?', 'Next time Kompas records the right amount from this account by itself.'], [['Yes', "You're even"], ['Not from ⁨Sara⁩', '⁨Sara⁩ owes you €86.40']]],
  ['proposalOther', ['€100.00 came in, ⁨Sara⁩ owed €86.40', 'Then you owe ⁨Sara⁩ €13.60', '⁨S. Jansen⁩ · Is this to settle up?'], [['Yes', 'You owe ⁨Sara⁩ €13.60'], ['No', '⁨Sara⁩ owes you €86.40']]],
  ['inplan', ['€500 a month from ⁨Sara⁩ is in your plan as income', 'Not in Left to spend until you choose.'], [['It settles up', 'It is out of your plan'], ['Keep', 'Saved']]],
] as [string, string[], [string, string][]][])('the demo frame %s: one question with its two answers', async (state, lines, answers) => {
  useSession.setState({ demo: true, state });
  const r = await screen();
  expect(r.getByTestId(`screen-sharing-split-${state.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`)).toBeTruthy();
  for (const text of lines) expect(r.getByText(text)).toBeTruthy();
  for (const [label, said] of answers) {
    await fireEvent.press(within(r.getByTestId(state === 'inplan' ? 'payment-in-plan' : 'settle-proposal')).getByText(label));
    expect(useOverlay.getState().toast?.text).toBe(said);
  }
  expect(!!r.queryByText('Settle up')).toBe(state === 'inplan'); // while a payment is asked about, it is not settled up by hand as well
});

test('the demo frames even and waiting', async () => {
  useSession.setState({ demo: true, state: 'even' });
  let r = await screen();
  expect([r.getByTestId('screen-sharing-split-even'), r.getByText("You're even")]).toHaveLength(2);
  await r.unmount();
  useSession.setState({ state: 'waiting' });
  r = await screen();
  expect([r.getByTestId('screen-sharing-split-waiting'), r.getByText("Waiting for ⁨Sara⁩'s phone"), r.getByText('last file yesterday 21:14')]).toHaveLength(3);
});

/** Money in on 3 Oct from an account the app does not know. */
async function cameIn(amountCents: number): Promise<number> {
  const accountId = await upsertAccount(mockDb, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(mockDb, [{ accountId, bookingDate: '2026-10-03', amountCents, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:x', displayName: 'x', source: 'camt', dedupeHash: 'c1', needsReview: 0, createdAt: 't' }]);
  return inserted[0];
}

test('money that came in for exactly what is owed: asked once; Yes records it with its bank row, also when tapped twice, and says what the balance is', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  const tx = await cameIn(60000);
  const r = await screen();
  expect(r.getByText('€600.00 came in on 3 Oct')).toBeTruthy();
  expect(r.getByText('Is this from ⁨Sara⁩?')).toBeTruthy(); // the bank names nobody
  expect(r.queryByText(/^Next time/)).toBeNull(); // no account to know it by
  expect(r.queryByText('Settle up')).toBeNull();
  const yes = r.getByText('Yes');
  await act(async () => { fireEvent.press(yes); fireEvent.press(yes); });
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe("You're even"));
  expect(await listSettlements(mockDb)).toMatchObject([{ fromId: SARA, toId: ME, amountCents: 60000, day: '2026-10-03', transactionId: tx }]);
  await waitFor(() => expect(r.queryByTestId('settle-proposal')).toBeNull());
});

test('recorded by a sync while the page was open: nothing is recorded a second time, and it says so', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  const tx = await cameIn(60000);
  const r = await screen();
  await recordSettlement(mockDb, { fromId: SARA, toId: ME, amountCents: 60000, day: '2026-10-03', transactionId: tx }, NOW);
  await fireEvent.press(r.getByText('Yes'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('This payment is recorded already.'));
  expect(await listSettlements(mockDb)).toHaveLength(1);
});

test('"Not from Sara": nothing is recorded, it is not asked again, and Settle up is back', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  await cameIn(60000);
  const r = await screen();
  await fireEvent.press(r.getByText('Not from ⁨Sara⁩'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('⁨Sara⁩ owes you €600.00'));
  await waitFor(() => expect(r.getByText('Settle up')).toBeTruthy());
  expect(r.queryByTestId('settle-proposal')).toBeNull();
  expect(await listSettlements(mockDb)).toEqual([]);
});

test('three members: money that can be from either of two asks which; both owe the same and nobody\'s account is known (E-5)', async () => {
  await household();
  const CAS = 'c'.repeat(32);
  await addMember(mockDb, { id: CAS, name: 'Cas', color: 'koffie', publicKey: 'AAAA', joinedAt: '2026-08-03T00:00:00.000Z' });
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW); // 400 each
  await cameIn(40000);
  const r = await screen();
  expect(r.getByTestId('screen-sharing-split-group')).toBeTruthy();
  expect(r.getByText('Is this from ⁨Sara⁩ or ⁨Cas⁩?')).toBeTruthy();
  const card = within(r.getByTestId('settle-proposal'));
  expect(card.getByText('Neither')).toBeTruthy();
  await fireEvent.press(card.getByText('Cas'));
  await waitFor(async () => expect(await listSettlements(mockDb)).toMatchObject([{ fromId: CAS, amountCents: 40000 }]));
});

test('a member\'s payment that is in the plan as income: "It settles up" takes it out, "Keep" keeps it, and either is asked once (G-4)', async () => {
  await household();
  await setSplit(mockDb, rent(ME, { since: '2026-10-01' }), NOW);
  const iban = 'NL00TEST0000000011';
  await setSetting(mockDb, `share.settle.payer.${SARA}`, [{ iban, name: 'S. Example', by: ['x'] }]);
  const source = () => mockDb.insert(incomeSources).values({ label: 'S. Example', amountCents: 50000, cadence: 'monthly', isPrimary: 0, confirmed: 1, active: 1, merchantKey: `iban:${iban}` });
  await source();
  let r = await screen();
  expect(r.getByText('€500 a month from ⁨Sara⁩ is in your plan as income')).toBeTruthy();
  await fireEvent.press(r.getByText('It settles up'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('It is out of your plan'));
  expect(await mockDb.select().from(incomeSources)).toEqual([]);
  await waitFor(() => expect(r.queryByTestId('payment-in-plan')).toBeNull());
  await r.unmount();
  client.clear();
  await source();
  r = await screen();
  await fireEvent.press(r.getByText('Keep'));
  await waitFor(() => expect(r.queryByTestId('payment-in-plan')).toBeNull());
  expect(await mockDb.select().from(incomeSources)).toHaveLength(1);
});

test('what this phone heard of late counts in this period and says so, a bill and a purchase, each with its own day (I-7)', async () => {
  await household();
  await setSplit(mockDb, { ...lidl(SARA), since: '2026-07-03' }, NOW);
  await splitAdapter.apply(mockDb, 's1', { kind: 'commitment', label: 'Rent', amountCents: 120000, payerId: SARA, mode: 'equal', since: '2026-08-15', cadence: 'monthly', dueDay: 1, categoryKey: 'wonen' }, { author: SARA, createdBy: SARA, now: NOW } as never);
  const r = await screen();
  expect(r.getByText('Counted in this period: bought on 3 Jul')).toBeTruthy();
  expect(r.getByText('Counted in this period: due on 1 Sep')).toBeTruthy(); // the bill of 1 October is this period's own
  expect(r.getAllByTestId('shared-purchase-row')).toHaveLength(2);
  expect(r.getAllByText('€1,205.00')).toHaveLength(2); // what I owe, and my share of this period: the two bills and the purchase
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
  await setSplit(mockDb, { ...lidl(SARA), since: '2026-05-02' }, new Date('2026-05-03T10:00:00.000Z')); // long before the period, and heard of then
  const r = await screen();
  expect(r.queryByText('Lidl')).toBeNull();
  expect(r.getByTestId('balance-card')).toBeTruthy();
});
