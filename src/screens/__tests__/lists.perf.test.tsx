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
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));
const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock('@/hooks/useHeaderIcons', () => ({ useHeaderIcons: () => [] }));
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

import { Transactions } from '../Transactions';
import { Inbox } from '../Inbox';

jest.setTimeout(120_000);
const SCALE = Number(process.env.KOMPAS_PERF_SCALE ?? 1) || 1;
const ms = () => Number(process.hrtime.bigint()) / 1e6;

const tx = (i: number): TxRowModel => ({
  id: i + 1, kind: 'transaction', name: `Albert Heijn ${i}`, merchantKey: 'm', searchHaystack: '', initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Groceries',
  commitmentLabel: null, commitmentText: null, amountCents: -1234 - i, amountText: `€${(12.34 + i / 100).toFixed(2)}`, income: false, dateLabel: `day ${Math.floor(i / 8)}`,
  hasReceipt: i % 3 === 0, receiptId: null, needsReview: false, pending: false, mail: false, refunded: false, klarnaPlan: null, accountShort: null,
});
const alert = (i: number): InboxAlertModel => ({ id: i + 1, kind: 'x', title: `Alert ${i}`, body: 'New invoice via e-mail', tone: 'default', link: '/plan', toast: null, read: i >= 5, time: '12 Sep', actions: [] });

type Ui = () => React.ReactElement;
async function mountTime(ui: Ui): Promise<number> {
  const ts: number[] = [];
  await (await render(ui())).unmount(); // warm-up
  for (let i = 0; i < 5; i++) {
    const t0 = ms();
    const r = await render(ui());
    ts.push(ms() - t0);
    await r.unmount();
  }
  return ts.sort((a, b) => a - b)[2];
}

beforeAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));
afterEach(() => useOverlay.setState({ sheet: null, toast: null }));

test('Transactions: 500 rows mount at most 2× the cost of 20, and only a screenful of them', async () => {
  mockTx = Array.from({ length: 20 }, (_, i) => tx(i));
  const small = await mountTime(() => <Transactions />);
  mockTx = Array.from({ length: 500 }, (_, i) => tx(i));
  const large = await mountTime(() => <Transactions />);
  const r = await render(<Transactions />);
  expect(r.getAllByTestId(/^tx-row-/).length).toBeLessThanOrEqual(20);
  await r.unmount();
  // eslint-disable-next-line no-console
  if (process.env.KOMPAS_PERF_REPORT) console.log(`Transactions mount: 20 rows ${small.toFixed(1)} ms, 500 rows ${large.toFixed(1)} ms`);
  expect(large).toBeLessThanOrEqual(2 * small * SCALE);
});

test('Inbox: 500 alerts mount at most 2× the cost of 20', async () => {
  mockAlerts = Array.from({ length: 20 }, (_, i) => alert(i));
  const small = await mountTime(() => <Inbox />);
  mockAlerts = Array.from({ length: 500 }, (_, i) => alert(i));
  const large = await mountTime(() => <Inbox />);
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
