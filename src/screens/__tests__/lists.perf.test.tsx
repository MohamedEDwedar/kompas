/*
 * Performance A render guard (AGENTS.md §7: lists are virtualised). Mounting Transactions or the Inbox with 500 rows
 * may cost at most twice the mount with 20 (a list that mounts every row costs ~25×), and opening a sheet — a store
 * change every screen can see — re-renders none of the rows already on screen (memoised rows, stable callbacks,
 * selector subscriptions). KOMPAS_PERF_SCALE widens the ratio on a noisy machine.
 */
import { act, render } from '@testing-library/react-native';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import type { TxRowModel } from '@/components/TransactionRow';
import type { InboxAlertModel } from '@/hooks/useInbox';
import type { ItemView } from '@/services/shopping/detail';

let mockAvatarRenders = 0;
jest.mock('@/components/Avatar', () => {
  const actual = jest.requireActual('@/components/Avatar');
  return { ...actual, Avatar: (p: Parameters<typeof actual.Avatar>[0]) => { mockAvatarRenders++; return actual.Avatar(p); } };
});
let mockAlertRenders = 0;
jest.mock('@/components/AlertRow', () => {
  const actual = jest.requireActual('@/components/AlertRow');
  return { ...actual, AlertRow: (p: Parameters<typeof actual.AlertRow>[0]) => { mockAlertRenders++; return actual.AlertRow(p); } };
});
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}), usePathname: () => '/shopping' }));
const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }));
jest.mock('@/hooks/useToday', () => ({ useToday: () => ({ data: undefined }) }));
jest.mock('@/hooks/useAccounts', () => ({ useAccountList: () => ({ data: [] }) }));
jest.mock('@/hooks/useCategories', () => ({ useCategories: () => ({ data: [] }) }));
let mockTx: TxRowModel[] = [];
const mockMore = () => undefined;
jest.mock('@/hooks/useTransactions', () => ({ ...jest.requireActual('@/hooks/useTransactions'), useTransactions: () => ({ data: mockTx, any: true, reviewCount: 0, hasNextPage: false, fetchNextPage: mockMore }) }));
let mockAlerts: InboxAlertModel[] = [];
jest.mock('@/hooks/useInbox', () => ({ ...jest.requireActual('@/hooks/useInbox'), useInbox: () => ({ data: mockAlerts, hasNextPage: false, fetchNextPage: mockMore }) }));
const mockMutation = { mutateAsync: async () => undefined };
jest.mock('@/hooks/useAlertWrites', () => ({ useAcknowledgeAlert: () => mockMutation, useMuteNotifications: () => mockMutation, useAnswerQuestion: () => mockMutation }));

let mockItemRowRenders = 0;
jest.mock('@/components/ListItemRow', () => {
  const actual = jest.requireActual('@/components/ListItemRow');
  const { memo } = jest.requireActual('react');
  // the memo'd row counts only when it really renders (a re-render with the same props never reaches the inner function)
  const inner = (actual.ListItemRow as { type: (p: unknown) => unknown }).type;
  return { ...actual, ListItemRow: Object.assign(memo((p: unknown) => { mockItemRowRenders++; return inner(p); }), { ownsSeparator: true }) };
});
let mockListItems: ItemView[] = [];
const mockNoop = async () => undefined;
jest.mock('@/hooks/useListDetail', () => ({
  useListSuggestions: () => [],
  useListDetail: () => ({
    model: { list: { id: 1, name: 'Weekboodschappen', rhythm: 'week', startsOn: '2026-09-14', endsOn: '2026-09-20', status: 'open', storeKeys: ['lidl'], shoppingDay: null, chosenPlan: null }, items: mockListItems, receipts: [], done: 0, total: mockListItems.length, plannedCents: null, paidCents: null, mode: 'open' },
    get list() { return this.model.list; }, get items() { return this.model.items; }, notFound: false, isLoading: false,
    toggle: mockNoop, remove: mockNoop, setAlways: mockNoop, acceptSuggestion: mockNoop, skipSuggestion: mockNoop, finish: mockNoop, reuse: mockNoop,
  }),
}));
jest.mock('@/hooks/useSharedSwitch', () => ({ useSharedSwitch: () => ({ data: null, toggle: mockNoop, changeSplit: undefined }) })); // no household
// Check prices: no prices cached, no check running (the rows are what is measured).
const mockPrices = { model: null, check: null, choose: mockNoop, unchoose: mockNoop };
const mockCheck = { start: () => undefined, progress: [], step: { done: 0, total: 0 }, running: false, failed: [], skipped: 0, error: null };
jest.mock('@/hooks/usePriceCheck', () => ({ useListPrices: () => mockPrices, usePriceCheck: () => mockCheck }));

import { Transactions } from '../Transactions';
import { Inbox } from '../Inbox';
import { ListDetail } from '../ListDetail';

jest.setTimeout(120_000);
const SCALE = Number(process.env.KOMPAS_PERF_SCALE ?? 1) || 1;
const ms = () => Number(process.hrtime.bigint()) / 1e6;

const tx = (i: number): TxRowModel => ({
  id: i + 1, name: `Albert Heijn ${i}`, merchantKey: 'm', searchHaystack: '', initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Groceries',
  commitmentLabel: null, commitmentText: null, amountCents: -1234 - i, amountText: `€${(12.34 + i / 100).toFixed(2)}`, income: false, dateLabel: `day ${Math.floor(i / 8)}`,
  hasReceipt: i % 3 === 0, receiptId: null, needsReview: false, refunded: false, accountShort: null,
});
const listItem = (i: number): ItemView => ({
  id: i + 1, text: `Artikel ${i}`, productId: i + 1, canonicalName: `Artikel ${i}`, nameEn: `Item ${i}`, nameAr: null, categoryKey: 'boodschappen', qty: 1, unit: null, always: i % 7 === 0, checked: false,
  plannedStore: null, plannedCents: null, paidCents: null, lastBought: '2026-09-09', lastStore: 'AH',
});
const alert = (i: number): InboxAlertModel => ({ id: i + 1, kind: 'x', title: `Alert ${i}`, body: 'New invoice via e-mail', tone: 'default', link: '/plan', toast: null, read: i >= 5, time: '12 Sep', actions: [] });

type Ui = () => React.ReactElement;
const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
/** One mount, as the smaller of its wall time and its CPU time (the render is synchronous JS, so on an idle machine they
 *  agree; under load the wall clock also counts the time other processes had the core, the CPU time does not). */
async function mountCost(ui: Ui): Promise<number> {
  const w0 = ms();
  const c0 = cpuMs();
  const r = await render(ui());
  const cost = Math.min(ms() - w0, cpuMs() - c0);
  await r.unmount();
  return cost;
}
/** The median mount cost with 20 rows and with 500, sampled alternately: both sizes meet the same machine load, so the
 *  ratio between them is the list's own (a small run in a quiet moment and a large one in a busy one cannot skew it). */
async function mountCosts(setRows: (n: number) => void, ui: Ui): Promise<{ small: number; large: number }> {
  for (const n of [20, 500]) { setRows(n); await (await render(ui())).unmount(); } // warm-up
  const small: number[] = [];
  const large: number[] = [];
  for (let i = 0; i < 7; i++) {
    setRows(20); small.push(await mountCost(ui));
    setRows(500); large.push(await mountCost(ui));
  }
  return { small: med(small), large: med(large) };
}

beforeAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));
afterEach(() => useOverlay.setState({ sheet: null, toast: null }));

test('Transactions: 500 rows mount at most 2× the cost of 20, and only a screenful of them', async () => {
  const { small, large } = await mountCosts((n) => { mockTx = Array.from({ length: n }, (_, i) => tx(i)); }, () => <Transactions />);
  const r = await render(<Transactions />);
  expect(r.getAllByTestId(/^tx-row-/).length).toBeLessThanOrEqual(20);
  await r.unmount();
  // eslint-disable-next-line no-console
  if (process.env.KOMPAS_PERF_REPORT) console.log(`Transactions mount: 20 rows ${small.toFixed(1)} ms, 500 rows ${large.toFixed(1)} ms`);
  expect(large).toBeLessThanOrEqual(2 * small * SCALE);
});

test('Inbox: 500 alerts mount at most 2× the cost of 20', async () => {
  const { small, large } = await mountCosts((n) => { mockAlerts = Array.from({ length: n }, (_, i) => alert(i)); }, () => <Inbox />);
  // eslint-disable-next-line no-console
  if (process.env.KOMPAS_PERF_REPORT) console.log(`Inbox mount: 20 alerts ${small.toFixed(1)} ms, 500 alerts ${large.toFixed(1)} ms`);
  expect(large).toBeLessThanOrEqual(2 * small * SCALE);
});

test('opening a sheet re-renders none of the rows on screen', async () => {
  mockTx = Array.from({ length: 60 }, (_, i) => tx(i));
  const t = await render(<Transactions />);
  mockAvatarRenders = 0;
  await act(async () => { useOverlay.getState().openSheet('menu'); });
  await act(async () => { useOverlay.getState().showToast('Saved'); });
  expect(mockAvatarRenders).toBe(0);
  await t.unmount();

  mockAlerts = Array.from({ length: 60 }, (_, i) => alert(i));
  const n = await render(<Inbox />);
  mockAlertRenders = 0;
  await act(async () => { useOverlay.getState().openSheet('menu'); });
  await act(async () => { useOverlay.getState().showToast('Saved'); });
  expect(mockAlertRenders).toBe(0);
  await n.unmount();
});

test('List detail: 500 items mount at most 2× the cost of 20, and only a screenful of them', async () => {
  const { small, large } = await mountCosts((n) => { mockListItems = Array.from({ length: n }, (_, i) => listItem(i)); }, () => <ListDetail id="1" />);
  const r = await render(<ListDetail id="1" />);
  expect(r.getAllByTestId(/^item-/).length).toBeLessThanOrEqual(20);
  await r.unmount();
  // eslint-disable-next-line no-console
  if (process.env.KOMPAS_PERF_REPORT) console.log(`List detail mount: 20 items ${small.toFixed(1)} ms, 500 items ${large.toFixed(1)} ms`);
  expect(large).toBeLessThanOrEqual(2 * small * SCALE);
});

test('List detail: opening a sheet re-renders none of the item rows', async () => {
  mockListItems = Array.from({ length: 60 }, (_, i) => listItem(i));
  mockItemRowRenders = 0;
  const r = await render(<ListDetail id="1" />);
  expect(mockItemRowRenders).toBeGreaterThan(0); // the counter sees the rows
  mockItemRowRenders = 0;
  await act(async () => { useOverlay.getState().openSheet('menu'); });
  await act(async () => { useOverlay.getState().showToast('Saved'); });
  expect(mockItemRowRenders).toBe(0);
  await r.unmount();
});
