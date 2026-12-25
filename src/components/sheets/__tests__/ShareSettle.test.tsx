import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { shareSettlements } from '@/data/schema';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';
import { createHouseholdRow, addMember } from '@/sharing/repo';
import { setSplit, listSettlements, recordSettlement } from '@/data/repos/split';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { settleStep } from '@/sharing/settleUp';
import { Sheet } from '../../Sheet';
import { ShareSettle, ShareSettleOwe } from '../ShareSettle';

const mockCopy = jest.fn(async (_text: string) => true);
jest.mock('expo-clipboard', () => ({ setStringAsync: (t: string) => mockCopy(t) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({ getSecret: async () => null, setSecret: async () => undefined, deleteSecret: async () => undefined }))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });
const NOW = new Date('2026-10-04T10:00:00.000Z');
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  const demo = () => jest.requireActual('@/state/session').useSession.getState().demo;
  return { ...actual, getClock: () => () => (demo() ? actual.demoClock() : new Date('2026-10-04T10:00:00.000Z')), useClock: () => (demo() ? actual.demoClock() : new Date('2026-10-04T10:00:00.000Z')) };
});

const ME = 'a'.repeat(32), SARA = 'b'.repeat(32);
let client: QueryClient;
beforeEach(async () => {
  mockDb = makeTestDb().db;
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light', themeMode: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: ME, now: NOW });
  await addMember(mockDb, { id: ME, name: 'Mohamed', color: 'brand', publicKey: 'AAAA', joinedAt: '2026-08-01T00:00:00.000Z' });
  await addMember(mockDb, { id: SARA, name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: '2026-08-02T00:00:00.000Z' });
  await setSplit(mockDb, { kind: 'commitment', attachedId: 7, label: 'Rent', amountCents: 120000, payerId: ME, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' }, NOW);
});
afterEach(() => useOverlay.getState().hideToast());

async function renderSheet(node: React.ReactNode) {
  const r = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)}</QueryClientProvider>);
  await act(async () => { await new Promise((done) => setTimeout(done, 80)); });
  return r;
}
const props = { memberId: SARA, name: 'Sara', cents: 60000 };

test('the amount defaults to what is owed; Record transfer writes one settle from the debtor to me', async () => {
  const r = await renderSheet(<ShareSettle {...props} />);
  expect(r.getByText('⁨Sara⁩ owes you €600.00')).toBeTruthy();
  expect(r.getByDisplayValue(/^600[.,]00$/)).toBeTruthy();
  expect(r.getByText("Then you're even")).toBeTruthy();
  await fireEvent.press(r.getByText('Record transfer'));
  await waitFor(async () => expect(await mockDb.select().from(shareSettlements)).toHaveLength(1));
  expect((await mockDb.select().from(shareSettlements))[0]).toMatchObject({ fromId: SARA, toId: ME, amountCents: 60000, day: '2026-10-04' });
  expect(useOverlay.getState().toast?.text).toBe('Transfer recorded');
});

test('0 cannot be recorded; less or more than is owed can, and the sheet says what the balance becomes', async () => {
  const r = await renderSheet(<ShareSettle {...props} />);
  const input = r.getByLabelText('Amount received');
  await fireEvent.changeText(input, '0');
  await fireEvent.press(r.getByText('Record transfer'));
  expect(await mockDb.select().from(shareSettlements)).toHaveLength(0);
  expect(r.getByText('Enter an amount.')).toBeTruthy();
  expect(r.queryByTestId('balance-after')).toBeNull();
  await fireEvent.changeText(input, '250');
  expect(r.getByText('Then ⁨Sara⁩ owes you €350.00')).toBeTruthy();
  await fireEvent.changeText(input, '613.60');
  expect(r.getByText('Then you owe ⁨Sara⁩ €13.60')).toBeTruthy();
  await fireEvent.press(r.getByText('Record transfer'));
  await waitFor(async () => expect(await mockDb.select().from(shareSettlements)).toHaveLength(1));
  expect((await mockDb.select().from(shareSettlements))[0].amountCents).toBe(61360);
});

describe('what is owed is read again when Record is tapped', () => {
  test('this very payment came in by a sync while the sheet was open: once, and it says so', async () => {
    const r = await renderSheet(<ShareSettle {...props} />);
    await recordSettlement(mockDb, { fromId: SARA, toId: ME, amountCents: 60000, day: '2026-10-04' }, NOW);
    await fireEvent.press(r.getByText('Record transfer'));
    await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('This payment is recorded already.'));
    expect(await mockDb.select().from(shareSettlements)).toHaveLength(1);
  });
  test('something else moved the balance: nothing is recorded, the sheet stays and says what is owed now', async () => {
    useOverlay.setState({ sheet: { id: 'share-settle' } as never });
    const r = await renderSheet(<ShareSettle {...props} />);
    await recordSettlement(mockDb, { fromId: SARA, toId: ME, amountCents: 10000, day: '2026-10-03' }, NOW);
    await fireEvent.press(r.getByText('Record transfer'));
    await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('⁨Sara⁩ owes you €500.00'));
    expect(await mockDb.select().from(shareSettlements)).toHaveLength(1);
    expect(useOverlay.getState().sheet).not.toBeNull();
    await waitFor(() => expect(r.getByText('⁨Sara⁩ owes you €500.00')).toBeTruthy());
    await fireEvent.changeText(r.getByLabelText('Amount received'), '500');
    await fireEvent.press(r.getByText('Record transfer'));
    await waitFor(async () => expect(await mockDb.select().from(shareSettlements)).toHaveLength(2));
  });
});

test('a bad or future date cannot be recorded', async () => {
  const r = await renderSheet(<ShareSettle {...props} />);
  await fireEvent.changeText(r.getByLabelText('Date'), '2026-10-05');
  await fireEvent.press(r.getByText('Record transfer'));
  await fireEvent.changeText(r.getByLabelText('Date'), '4 Oct');
  await fireEvent.press(r.getByText('Record transfer'));
  expect(await mockDb.select().from(shareSettlements)).toHaveLength(0);
});

test('you owe: what to transfer and "Ask Sara to mark it settled", nothing is recorded', async () => {
  const r = await renderSheet(<ShareSettleOwe {...props} />);
  expect(r.getByText('You owe ⁨Sara⁩ €600.00')).toBeTruthy();
  expect(r.getByText('Amount to transfer')).toBeTruthy();
  expect(r.getByText(/^Ask .?Sara.? to mark it settled.$/)).toBeTruthy();
  expect(r.queryByText('Record transfer')).toBeNull();
  await fireEvent.press(r.getByText('Copy amount'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Amount copied'));
  expect(mockCopy).toHaveBeenCalledWith('600,00'); // as a Dutch bank app reads it, whatever language Kompas is in
  await fireEvent.press(r.getByText('Close'));
  expect(await mockDb.select().from(shareSettlements)).toHaveLength(0);
});

test.each<[Lang, string, string]>([['nl', 'Afrekenen', 'Overboeking vastleggen'], ['ar', 'تسوية', 'تسجيل التحويل']])('%s: the sheet in the language, dark', async (lang, title, button) => {
  useSession.setState({ lang, demo: true, theme: 'dark', themeMode: 'dark' });
  const r = await renderSheet(<ShareSettle />);
  expect(r.getByText(title)).toBeTruthy();
  expect(r.getByText(button)).toBeTruthy();
});

test('the demo frame is Sara, € 86,40, € 80 of it paid on 16 Sep; Record transfer only toasts', async () => {
  useSession.setState({ demo: true });
  const r = await renderSheet(<ShareSettle />);
  expect(r.getByText('⁨Sara⁩ owes you €86.40')).toBeTruthy();
  expect(r.getByText('Then ⁨Sara⁩ owes you €6.40')).toBeTruthy();
  expect(r.getByDisplayValue('2026-09-16')).toBeTruthy();
  await fireEvent.press(r.getByText('Record transfer'));
  expect(await mockDb.select().from(shareSettlements)).toHaveLength(0);
  expect(useOverlay.getState().toast?.text).toBe('Transfer recorded');
});

test('written down by hand while its bank row is there: it is linked at once, so it is never offered as a second payment', async () => {
  const accountId = await upsertAccount(mockDb, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(mockDb, [{ accountId, bookingDate: '2026-10-03', amountCents: 60000, currency: 'EUR', descriptionRaw: 'x', merchantKey: 'name:x', displayName: 'x', source: 'camt', dedupeHash: 'c1', needsReview: 0, createdAt: 't' }]);
  const r = await renderSheet(<ShareSettle {...props} />);
  await fireEvent.press(r.getByText('Record transfer'));
  await waitFor(async () => expect(await mockDb.select().from(shareSettlements)).toHaveLength(1));
  await waitFor(async () => expect((await listSettlements(mockDb))[0].transactionId).toBe(inserted[0]));
  expect(await settleStep(mockDb, NOW)).toEqual({ linked: 0 });
});


test('UI2: two quick taps on Record transfer write one settle-up', async () => {
  const r = await renderSheet(<ShareSettle {...props} />);
  const btn = r.getByText('Record transfer');
  fireEvent.press(btn);
  fireEvent.press(btn);
  await waitFor(async () => expect(await mockDb.select().from(shareSettlements)).toHaveLength(1));
  await act(async () => { await new Promise((done) => setTimeout(done, 100)); });
  expect(await mockDb.select().from(shareSettlements)).toHaveLength(1);
});
