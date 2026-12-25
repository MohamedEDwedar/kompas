import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { incomeSources, shareMembers, shareSplits } from '@/data/schema';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';
import { createHousehold } from '@/sharing/household';
import { newMemberKeyPair } from '@/sharing/crypto';
import { addMember } from '@/sharing/repo';
import { Sheet } from '../../Sheet';
import { ShareIncome } from '../ShareIncome';
import { ShareSplit, ShareSplitCustom, ShareSplitPurchase, type SplitCost, type SplitPurchase } from '../ShareSplit';

// Sheet/ShareSplit: Task 3 opens it from a fixed cost's "Mark as shared" / "Change the split".
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
let mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => mockStore.get(k) ?? null,
  setSecret: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteSecret: async (k: string) => { mockStore.delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => new Date('2026-10-04T10:00:00.000Z') }));

const NOW = new Date('2026-10-04T10:00:00.000Z');
const COST: SplitCost = { attachedId: 7, label: 'Rent', amountCents: 120000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' };
let client: QueryClient;
beforeEach(async () => {
  mockDb = makeTestDb().db;
  mockStore = new Map();
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  await createHousehold(mockDb, 'Thuis', 'Mohamed', NOW);
  await addMember(mockDb, { id: 'a'.repeat(32), name: 'Sara', color: 'vers', publicKey: Buffer.from(newMemberKeyPair().publicKey).toString('base64'), joinedAt: NOW.toISOString() });
});
afterEach(() => useOverlay.getState().hideToast());

async function renderSheet(node: React.ReactNode) {
  const r = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)}</QueryClientProvider>);
  await act(async () => { await new Promise((done) => setTimeout(done, 60)); });
  return r;
}

test('50 / 50 shows each side, and Save writes the split through setSplit with the cost\'s own fields', async () => {
  const r = await renderSheet(<ShareSplit cost={COST} />);
  expect(r.getByText('Rent')).toBeTruthy();
  expect(r.getAllByText('€600.00')).toHaveLength(2); // your share and Sara's
  expect(r.getAllByText('50 / 50')).toHaveLength(2); // the segment and the ratio
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect(await mockDb.select().from(shareSplits)).toHaveLength(1));
  const [row] = await mockDb.select().from(shareSplits);
  expect(row).toMatchObject({ kind: 'commitment', attachedId: 7, amountCents: 120000, mode: 'equal', since: '2026-10-04', cadence: 'monthly', dueDay: 1, categoryKey: 'wonen' });
});

test('by income asks for my own income only, shows the split it makes and stores that income on Save', async () => {
  const r = await renderSheet(<ShareSplit cost={COST} />);
  await fireEvent.press(r.getByText('By income'));
  expect(r.getByText('Your income for splitting')).toBeTruthy();
  expect(r.getByText('Per month. You enter only your own income; each member enters theirs on their phone.')).toBeTruthy();
  await fireEvent.changeText(r.getByLabelText('Your income for splitting'), '3000');
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect(await mockDb.select().from(shareSplits)).toHaveLength(1));
  const me = (await mockDb.select().from(shareMembers)).find((m) => m.name === 'Mohamed')!;
  expect(me.splitIncomeCents).toBe(300000);
  expect((await mockDb.select().from(shareSplits))[0].mode).toBe('income');
});

test('by income starts from the main income source when no income for splitting is entered yet, and Save keeps it', async () => {
  await mockDb.insert(incomeSources).values({ label: 'Salary', amountCents: 285000, cadence: 'monthly', isPrimary: 1, confirmed: 1, active: 1 });
  const r = await renderSheet(<ShareSplit cost={COST} />);
  await fireEvent.press(r.getByText('By income'));
  await waitFor(() => expect(r.getByLabelText('Your income for splitting').props.value).toBe('2850.00'));
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect(await mockDb.select().from(shareSplits)).toHaveLength(1));
  expect((await mockDb.select().from(shareMembers)).find((m) => m.name === 'Mohamed')!.splitIncomeCents).toBe(285000);
});

// A member who owns no shared cost has no split sheet to type their income in: Shared costs has its own sheet for it.
test('the income sheet stores my own income for splitting (and starts from the main income source)', async () => {
  await mockDb.insert(incomeSources).values({ label: 'Salary', amountCents: 200000, cadence: 'monthly', isPrimary: 1, confirmed: 1, active: 1 });
  const r = await renderSheet(<ShareIncome />);
  await waitFor(() => expect(r.getByLabelText('Your income for splitting').props.value).toBe('2000.00'));
  await fireEvent.changeText(r.getByLabelText('Your income for splitting'), '2100');
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect((await mockDb.select().from(shareMembers)).find((m) => m.name === 'Mohamed')!.splitIncomeCents).toBe(210000));
});

// P-16: with one partner a custom split is one field, their part, in percent or in euro; mine is the rest, so it always adds up.
test('custom with one partner: their part in percent; mine is the rest', async () => {
  const r = await renderSheet(<ShareSplit cost={COST} />);
  await fireEvent.press(r.getByText('Custom'));
  expect(r.queryByLabelText('Your share')).toBeNull();
  await fireEvent.changeText(r.getByLabelText('Sara'), '75');
  expect(r.getByText('€300.00')).toBeTruthy();
  expect(r.getByText('25 / 75')).toBeTruthy();
  expect(r.getByText('When the amount changes, the parts change with it.')).toBeTruthy();
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect(await mockDb.select().from(shareSplits)).toHaveLength(1));
  expect(JSON.parse((await mockDb.select().from(shareSplits))[0].percentsJson!)).toMatchObject({ ['a'.repeat(32)]: 75 });
});

test('custom in euro: kept as a percentage that gives exactly that cent back, and it opens in euro again', async () => {
  const r = await renderSheet(<ShareSplit cost={{ ...COST, amountCents: 99999 }} />);
  await fireEvent.press(r.getByText('Custom'));
  await fireEvent.press(r.getByText('€'));
  await fireEvent.changeText(r.getByLabelText('Sara'), '333.33');
  expect(r.getByText('€333.33')).toBeTruthy();
  expect(r.getByText('€666.66')).toBeTruthy();
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect(await mockDb.select().from(shareSplits)).toHaveLength(1));
  const percents = JSON.parse((await mockDb.select().from(shareSplits))[0].percentsJson!) as Record<string, number>;
  await r.unmount();
  const again = await renderSheet(<ShareSplit cost={{ ...COST, amountCents: 99999, current: { mode: 'custom', percents, since: '2026-10-04' } }} />);
  expect(again.getByLabelText('Sara').props.value).toBe('333.33');
});

test('custom: more than the whole amount says how much it can be, and Save is off; so is an empty field', async () => {
  const r = await renderSheet(<ShareSplit cost={COST} />);
  await fireEvent.press(r.getByText('Custom'));
  await fireEvent.press(r.getByText('€'));
  await fireEvent.changeText(r.getByLabelText('Sara'), '1200.01');
  expect(r.getByText('At most €1,200.00')).toBeTruthy();
  await fireEvent.press(r.getByText('Save'));
  await fireEvent.changeText(r.getByLabelText('Sara'), '');
  await fireEvent.press(r.getByText('Save'));
  expect(await mockDb.select().from(shareSplits)).toHaveLength(0);
});

test('custom with three members: a percentage each, and Save waits until they make 100', async () => {
  await addMember(mockDb, { id: 'b'.repeat(32), name: 'Cas', color: 'koffie', publicKey: 'x', joinedAt: NOW.toISOString() });
  const r = await renderSheet(<ShareSplit cost={COST} />);
  await fireEvent.press(r.getByText('Custom'));
  for (const [who, pct] of [['Your share', '50'], ['Sara', '30'], ['Cas', '10']]) await fireEvent.changeText(r.getByLabelText(who), pct);
  expect(r.getByText('90 %')).toBeTruthy();
  expect(r.getByText('The percentages must add up to 100 %.')).toBeTruthy();
  await fireEvent.press(r.getByText('Save'));
  expect(await mockDb.select().from(shareSplits)).toHaveLength(0);
  await fireEvent.changeText(r.getByLabelText('Cas'), '20');
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect(await mockDb.select().from(shareSplits)).toHaveLength(1));
  expect(Object.values(JSON.parse((await mockDb.select().from(shareSplits))[0].percentsJson!)).sort()).toEqual([20, 30, 50]);
});

test('it names the default it was shared by, until another way is chosen', async () => {
  const r = await renderSheet(<ShareSplit cost={{ ...COST, current: { mode: 'income', since: '2026-10-04' } }} fromDefault="Wonen" />);
  expect(r.getByText('From your default for Housing')).toBeTruthy();
  await fireEvent.press(r.getByText('50 / 50'));
  expect(r.queryByText(/From your default/)).toBeNull();
});

test('bare, in the demo, it is the prototype\'s Internet & TV by income, 52 / 48', async () => {
  useSession.setState({ demo: true });
  const r = await renderSheet(<ShareSplit />);
  expect(r.getByText('Internet & TV')).toBeTruthy();
  expect(r.getByText('€28.57')).toBeTruthy();
  expect(r.getByText('€26.38')).toBeTruthy();
  expect(r.getByText('52 / 48')).toBeTruthy();
});

test('the Custom frame: € 20,00 of Internet & TV is Sara\'s, 64 / 36', async () => {
  useSession.setState({ demo: true });
  const r = await renderSheet(<ShareSplitCustom />);
  expect(r.getByLabelText('Sara').props.value).toBe('20.00');
  expect(r.getByText('€34.95')).toBeTruthy();
  expect(r.getByText('64 / 36')).toBeTruthy();
});

const PURCHASE: SplitPurchase = { attachedId: 9, label: 'Albert Heijn', amountCents: 6743, day: '2026-09-12', purchaseShareId: 'd'.repeat(32) };

test('purchase: Save freezes the split into shares that add up to the amount (setSplit kind purchase)', async () => {
  const r = await renderSheet(<ShareSplit purchase={PURCHASE} />);
  expect(r.getByText('Albert Heijn')).toBeTruthy();
  expect(r.queryByText(/paid by you/)).toBeNull(); // it could be a joint account that paid
  expect(r.getByText('⁨Sara⁩ sees the shop, amount, day and category. Not what is on the receipt.')).toBeTruthy();
  expect(r.getByText('What was sent cannot be called back.')).toBeTruthy();
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect(await mockDb.select().from(shareSplits)).toHaveLength(1));
  const [row] = await mockDb.select().from(shareSplits);
  expect(row).toMatchObject({ kind: 'purchase', attachedId: 9, amountCents: 6743, since: '2026-09-12', purchaseShareId: 'd'.repeat(32), cadence: null });
  const shares = Object.values(JSON.parse(row.sharesJson!) as Record<string, number>);
  expect(shares.reduce((a, b) => a + b, 0)).toBe(6743);
  expect(shares.slice().sort()).toEqual([3371, 3372]); // the odd cent goes to the payer
});

test('purchase: the demo frame is Albert Heijn, 50 / 50, and Save only toasts', async () => {
  useSession.setState({ demo: true });
  const r = await renderSheet(<ShareSplitPurchase />);
  expect(r.getByText('Albert Heijn')).toBeTruthy();
  expect(r.getAllByText('€33.71')).toHaveLength(2);
  await fireEvent.press(r.getByText('Save'));
  expect(await mockDb.select().from(shareSplits)).toHaveLength(0);
});

test('UI1: two quick taps on Save make one split, not two live windows', async () => {
  const r = await renderSheet(<ShareSplit cost={COST} />);
  const save = r.getByText('Save');
  await act(async () => { fireEvent.press(save); fireEvent.press(save); });
  await act(async () => { await new Promise((done) => setTimeout(done, 80)); });
  expect(await mockDb.select().from(shareSplits)).toHaveLength(1);
});

test('UI9: the income field says what it is, not just "Amount"', async () => {
  const r = await renderSheet(<ShareSplit cost={COST} />);
  await fireEvent.press(r.getByText('By income'));
  expect(r.getByLabelText('Your income for splitting')).toBeTruthy();
});
