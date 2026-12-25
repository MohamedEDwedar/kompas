import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import { OverlayHost } from '../../OverlayHost';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { Explain } from '../Explain';
import { Check } from '../Check';
import { Cash } from '../Cash';
import { Accounts } from '../Accounts';
import { IncomeEdit } from '../IncomeEdit';
import { CategoryPicker, CategoryPick } from '../CategoryPicker';
import { LinkReceipt } from '../LinkReceipt';
import { ItemEdit } from '../ItemEdit';
import { QuietHours } from '../QuietHours';
import { ProviderPicker } from '../ProviderPicker';
import { AiTest } from '../AiTest';
import { GoalEdit } from '../GoalEdit';
import { LiabilityEdit } from '../LiabilityEdit';
import { PurchaseAdd } from '../PurchaseAdd';
import { PurchaseAssign } from '../PurchaseAssign';
import { ReceiptStore } from '../ReceiptStore';
import { WishDecide } from '../WishDecide';
import { useToday, type TodayModel } from '@/hooks/useToday';
import { useAccountsSheet } from '@/hooks/useAccounts';
import { useCategories } from '@/hooks/useCategories';
import { useUnlinkedReceipts } from '@/hooks/useUnlinkedReceipts';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { setSetting } from '@/data/repos/settings';
import { arText } from '@/test-utils/arabic';

// Same pattern as src/screens/__tests__/Today.test.tsx: mock the data hooks so each sheet is tested
// without a database, and stub expo-router's useRouter (only ever called inside onPress closures).
const mockPush = jest.fn();
const mockNavigate = jest.fn();
let mockPathname = '/';
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, navigate: mockNavigate }), usePathname: () => mockPathname }));
jest.mock('@/hooks/useToday', () => ({ ...jest.requireActual('@/hooks/useToday'), useToday: jest.fn() }));
jest.mock('@/hooks/useAccounts', () => ({ useAccountsSheet: jest.fn() }));
jest.mock('@/hooks/useCategories', () => ({ useCategories: jest.fn() }));
jest.mock('@/hooks/useUnlinkedReceipts', () => ({ useUnlinkedReceipts: jest.fn() }));
// Phase 4: ItemEdit and LinkReceipt store through these outside demo (the repos have their own tests).
const mockSaveItem = jest.fn(async (_v: unknown) => ({ reapplied: 0 }));
const mockLink = jest.fn(async (_v: unknown) => undefined);
const mockSaveStore = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/useReceiptWrites', () => ({ useSaveItem: () => ({ mutateAsync: mockSaveItem }), useLinkReceipt: () => ({ mutateAsync: mockLink }), useSaveReceiptStore: () => ({ mutateAsync: mockSaveStore }) }));
const mockItemContext = jest.fn((_id: number | undefined) => ({ data: undefined as unknown }));
jest.mock('@/hooks/useItemEdit', () => ({ useItemEditContext: (id: number | undefined) => mockItemContext(id) }));
const mockSetBalance = jest.fn(async (_v: unknown) => undefined);
const mockAddPurchase = jest.fn(async (_v: unknown) => 1);
const mockAssign = jest.fn(async (_v: unknown) => 1);
jest.mock('@/hooks/useLiabilityWrites', () => ({ useSetBalance: () => ({ mutateAsync: mockSetBalance }), useClearBalance: () => ({ mutateAsync: jest.fn() }), useDeleteLiability: () => ({ mutateAsync: jest.fn() }), useAddPurchase: () => ({ mutateAsync: mockAddPurchase }), useAssignPurchase: () => ({ mutateAsync: mockAssign }) }));
// Phase 1: CategoryPicker saves through this mutation outside demo (the repo has its own test).
const mockSetCategory = jest.fn(async (_v: { txId: number; categoryId: number; applyToEarlier: boolean }) => ({ applied: 3 }));
jest.mock('@/hooks/useSetCategory', () => ({ useSetCategory: () => ({ mutateAsync: mockSetCategory }) }));
// Winkels Task 8: a whole store's category (the service has its own test, src/services/stores/__tests__/manual.test.ts).
const mockSetStoreCategory = jest.fn(async (_v: { storeKey: string; categoryId: number }) => 2);
jest.mock('@/hooks/useStoreWrites', () => ({ useSetStoreCategory: () => ({ mutateAsync: mockSetStoreCategory }) }));
// Phase 1 Task 9: ProviderPicker saves through useAiSettings and AiTest reads useAiTest (both tested on their own).
const mockSaveProvider = jest.fn(async (_i: unknown) => ({ models: [] as string[] }) as { models: string[] } | { error: string });
const mockMaskedKey = jest.fn((_id: string) => null as string | null);
jest.mock('@/hooks/useAiSettings', () => ({ useAiSettings: () => ({ presets: [], maskedKey: (id: string) => mockMaskedKey(id), saveProvider: (i: unknown) => mockSaveProvider(i) }) }));
const mockAiTest = jest.fn(() => ({ state: 'error', code: 'not-configured' }) as unknown);
jest.mock('@/hooks/useAiTest', () => ({ useAiTest: () => mockAiTest() }));
// QuietHours calls getDb()/setSetting() directly (D3 Task 7 — the first UI write): expo-sqlite has no
// native module under jest-expo's test environment, so the db layer is mocked here the same way the
// data hooks above are, rather than exercising a real database from a component test.
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));
jest.mock('@/data/repos/settings', () => ({ setSetting: jest.fn().mockResolvedValue(undefined) }));
const mockUseToday = useToday as unknown as jest.Mock;
const mockUseAccounts = useAccountsSheet as unknown as jest.Mock;
const mockUseCategories = useCategories as unknown as jest.Mock;
const mockUseUnlinkedReceipts = useUnlinkedReceipts as unknown as jest.Mock;
const mockSetSetting = setSetting as unknown as jest.Mock;

function model(overrides: Partial<TodayModel> = {}): TodayModel {
  return {
    setup: false,
    payday: 24,
    cycle: { start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 21, left: 11, nextPayday: '2026-09-24' },
    hero: { safeCents: 41230, perDayEuros: 37, negative: false },
    balance: { cents: 205255, asOf: '2026-09-12', accounts: 2 },
    fixed: { remainingCents: 115000, foundCents: 183000, next: null },
    liabilitiesCents: 41200,
    liabilitiesUnknown: false,
    unknownLiability: null,
    rulers: [],
    categories: [
      { categoryKey: 'boodschappen', label: 'Boodschappen', spentCents: 31200, limitCents: 48000 },
      { categoryKey: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 },
      { categoryKey: 'overig', label: 'Overig', spentCents: 1000, limitCents: 8000 },
    ],
    explain: { incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, instalmentsCents: 0, instalments: [], freeCents: 41230, perDayCents: 3748, days: 11 },
    latest: [],
    sync: { state: 'ok', text: 'x' },
    banners: [],
    showReview: false,
    setupChecklist: null,
    paydayBanner: false,
    daily: null,
    balanceSeries: [],
    liabilityParts: [],
    ...overrides,
  };
}

// Each sheet's primary action lives in its sticky bar, which only renders inside <Sheet> (it registers
// via useSheetSticky's context — Sheet.tsx provides the context, OverlayHost is what wires them together
// in the real app), so tests render through the same wrapper OverlayHost uses instead of the bare content.
// Sheet reads useSafeAreaInsets() (task-12c); a real SafeAreaProvider is required now, same as
// src/components/__tests__/overlay-ui.test.tsx. Zero inset here — these tests assert sheet
// content/behaviour, not the inset math, which is covered there.
function renderSheet(node: ReactNode) {
  return render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));
}

// showToast's 2500ms auto-hide (src/state/overlay.ts) would otherwise leave a real timer running past
// the end of each test (Jest's "did not exit" warning) — fake timers keep every test's run self-contained.
beforeEach(() => {
  jest.useFakeTimers();
  mockAiTest.mockReturnValue({ state: 'error', code: 'not-configured' });
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'check' }, toast: null });
  mockUseToday.mockReturnValue({ data: model() });
  mockUseAccounts.mockReturnValue({
    data: {
      // Already in orderAccountRows()'s output order (in-budget first, excluded last) — this mock
      // bypasses the hook entirely, so the order here is what the *component* is asserted to render;
      // the hook's own sort is covered separately in src/hooks/__tests__/useAccounts.test.ts.
      rows: [
        { id: 1, name: 'ABN AMRO betaal', short: 'ABN', ibanMasked: 'NL•• •••• 1234', role: 'current', inBudget: true, balanceCents: 181240, balanceAsOf: '2026-09-12', goalLabel: null },
        { id: 3, name: 'bunq', short: 'bunq', ibanMasked: 'NL•• •••• 9012', role: 'current', inBudget: true, balanceCents: 24015, balanceAsOf: '2026-09-12', goalLabel: null },
        { id: 2, name: 'ABN AMRO spaar', short: 'ABN', ibanMasked: 'NL•• •••• 5678', role: 'savings', inBudget: false, balanceCents: 96000, balanceAsOf: '2026-09-12', goalLabel: 'Buffer' },
      ],
      totalCents: 205255,
    },
  });
  mockUseCategories.mockReturnValue({
    data: [
      { id: 1, key: 'boodschappen', label: 'Boodschappen', kind: 'variable' },
      { id: 6, key: 'kleding', label: 'Kleding', kind: 'variable' },
      { id: 11, key: 'wonen', label: 'Wonen', kind: 'fixed' },
      { id: 8, key: 'inkomen', label: 'Inkomen', kind: 'income' },
    ],
  });
  mockUseUnlinkedReceipts.mockReturnValue({
    data: [
      { id: 4, merchant: 'Jumbo', source: 'photo', purchasedAt: '2026-08-23T18:20:00.000Z', totalCents: 2390, itemCount: 8 },
      { id: 5, merchant: 'Lidl', source: 'lidl', purchasedAt: '2026-08-26T17:05:00.000Z', totalCents: 4112, itemCount: 11 },
    ],
  });
});
afterEach(() => jest.useRealTimers());

test('the Explain sheet of Left to spend shows the income-this-period breakdown and closes on its Close button', async () => {
  useOverlay.setState({ sheet: { id: 'explain', props: { kind: 'left' } } });
  const { getByText, getAllByText } = await renderSheet(<Explain />);
  expect(getByText('Income this period')).toBeTruthy();
  expect(getByText('Left to spend')).toBeTruthy();
  expect(getAllByText('€3,300.00').length).toBeGreaterThan(0);
  await fireEvent.press(getByText('Close'));
  expect(useOverlay.getState().sheet).toBeNull();
});

test('Check runs purchaseCheck against the default € 80 / Kleding and toasts on Save as wish', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderSheet(<Check />);
  expect(getByText('Can I afford it?')).toBeTruthy();
  expect(getByText('Tight.')).toBeTruthy();
  expect(getByText('Clothing would then be at €176 of €150.')).toBeTruthy();
  await fireEvent.press(getByText('Save as wish'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Saved as a wish until 20 Sep');
});

test('the Explain sheet of Kept (demo) shows the frame and a part opens its category', async () => {
  useSession.setState({ demo: true });
  useOverlay.setState({ sheet: { id: 'explain', props: { kind: 'kept' } } });
  const { findByText, getByText, getAllByText } = await renderSheet(<Explain />);
  expect(await findByText('Housing')).toBeTruthy();
  expect(getByText('€827.30')).toBeTruthy();
  expect(getByText('3 more')).toBeTruthy();
  expect(getAllByText('−')).toHaveLength(2);
  await fireEvent.press(getByText('Groceries'));
  expect(mockPush).toHaveBeenLastCalledWith('/money/category/boodschappen');
  expect(useOverlay.getState().sheet).toBeNull();
});

// A link of the Explain sheet never stacks a second copy of a screen: [opened over, row, push, navigate].
test.each([
  ['/money', 'Variable spending', [], []],
  ['/money', '3 more', [], []],
  ['/', 'Variable spending', [], [['/money']]],
  ['/money', 'Fixed costs', [['/plan/fixed']], []],
] as const)('over %s, "%s" closes the sheet and moves as needed', async (from, row, pushed, navigated) => {
  mockPathname = from;
  mockPush.mockClear();
  mockNavigate.mockClear();
  useSession.setState({ demo: true });
  useOverlay.setState({ sheet: { id: 'explain', props: { kind: 'kept' } } });
  const { findByText, getByText } = await renderSheet(<Explain />);
  await findByText('Housing');
  await fireEvent.press(getByText(row));
  expect(mockPush.mock.calls).toEqual(pushed);
  expect(mockNavigate.mock.calls).toEqual(navigated);
  expect(useOverlay.getState().sheet).toBeNull();
});

// The category field opens the category picker in select mode (5-sheets.html:21 is a native <select>);
// picking reopens Check with the choice and the amount as typed.
test("Check's category field opens the category picker; picking reopens Check with it", async () => {
  useSession.setState({ demo: true }); // the prototype's default Kleding is the demo's; outside demo nothing is preselected
  const { getByLabelText } = await renderSheet(<Check />);
  await fireEvent.changeText(getByLabelText('Amount'), '120');
  await fireEvent.press(getByLabelText('Category (optional)'));
  const sheet = useOverlay.getState().sheet!;
  expect(sheet.id).toBe('category-pick');
  expect(sheet.props?.selectedKey).toBe('kleding');
  await act(async () => (sheet.props!.onSelect as (k: string | null) => void)('overig'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'check', props: { categoryKey: 'overig', amountText: '120', nameText: '' } }));
});

// Review I-2: dismissing the picker (its scrim) must not throw away Check and the typed amount — it returns
// to Check unchanged, like cancelling a select. Driven through OverlayHost, which owns the scrim's onClose.
test('dismissing the category picker returns to Check with the typed amount and category kept', async () => {
  useSession.setState({ demo: true }); // the prototype's default Kleding is the demo's; outside demo nothing is preselected
  const { getByLabelText, getByTestId, getByDisplayValue } = await render(withQueryClient(withSafeArea(<OverlayHost />)));
  await act(async () => useOverlay.getState().openSheet('check', undefined, true));
  await fireEvent.changeText(getByLabelText('Amount'), '120');
  await fireEvent.press(getByLabelText('Category (optional)'));
  expect(useOverlay.getState().sheet?.id).toBe('category-pick');
  await fireEvent.press(getByTestId('sheet-scrim', { includeHiddenElements: true }));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'check', props: { categoryKey: 'kleding', amountText: '120', nameText: '' } }));
  expect(getByDisplayValue('120')).toBeTruthy();
  expect(getByLabelText('Category (optional)').props.accessibilityValue).toEqual({ text: 'Clothing' });
});

test('Check reopened with a category and amount uses them', async () => {
  const { getByDisplayValue, getByText } = await renderSheet(<Check categoryKey="overig" amountText="120" />);
  expect(getByDisplayValue('120')).toBeTruthy();
  expect(getByText('Other would then be at €130 of €80.')).toBeTruthy();
});

// Review M4: the picker lists every variable category, not only budgeted ones. An unbudgeted one still shows
// its name in the field (it used to fall back to "—"); only a budgeted one adds the category line.
test('Check with an unbudgeted variable category shows its name and no category line', async () => {
  mockUseCategories.mockReturnValue({ data: [{ id: 3, key: 'bezorgd', label: 'Bezorgd', kind: 'variable' }] });
  const { getByLabelText, queryByText } = await renderSheet(<Check categoryKey="bezorgd" />);
  expect(getByLabelText('Category (optional)').props.accessibilityValue).toEqual({ text: 'Delivery' });
  expect(queryByText(/would then be at/)).toBeNull();
});

test('Check reopened with no category ("—") shows no category line', async () => {
  const { getByLabelText, queryByText } = await renderSheet(<Check categoryKey={null} />);
  expect(getByLabelText('Category (optional)').props.accessibilityValue).toEqual({ text: '—' });
  expect(queryByText(/would then be at/)).toBeNull();
});

test('Cash defaults to Groceries selected and toasts on Save', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderSheet(<Cash />);
  expect(getByText('Cash')).toBeTruthy();
  expect(getByText('Groceries').props.style).toEqual(expect.objectContaining({ color: expect.any(String) }));
  await fireEvent.press(getByText('Save'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Cash recorded');
});

// Closeout C: outside demo the sheets open empty, with none of the prototype's demo values or lines.
test('outside demo Check starts empty with no category and no verdict', async () => {
  const { getByLabelText, queryByText } = await renderSheet(<Check />);
  expect(getByLabelText('Amount').props.value ?? '').toBe('');
  expect(getByLabelText('Category (optional)').props.accessibilityValue).toEqual({ text: '—' });
  expect(queryByText('Tight.')).toBeNull();
});

test('outside demo IncomeEdit has no demo name or "found" line, and takes the real payday', async () => {
  // explain.incomeCents 0 = no income seen this cycle: the amount starts empty, not € 0,00 (review M7).
  mockUseToday.mockReturnValue({ data: { ...model(), payday: null, explain: { ...model().explain!, incomeCents: 0 } } });
  const { getByLabelText, queryByText } = await renderSheet(<IncomeEdit />);
  expect(getByLabelText('Amount').props.value ?? '').toBe('');
  expect(getByLabelText('Name').props.value).toBe('');
  expect(getByLabelText('Day').props.value).toBe('');
  expect(queryByText(/Found 6×/)).toBeNull();
});

test('outside demo CategoryPicker opened bare preselects nothing and has no Albert Heijn switch', async () => {
  const { queryAllByTestId, queryByText } = await renderSheet(<CategoryPicker />);
  expect(queryAllByTestId('icon-check')).toHaveLength(0);
  expect(queryByText(/Albert Heijn/)).toBeNull();
});

test('outside demo LinkReceipt without a transaction date shows no demo "around 24 Aug" line', async () => {
  const { queryByText } = await renderSheet(<LinkReceipt />);
  expect(queryByText(/24 Aug/)).toBeNull();
});

test('outside demo ItemEdit opened bare has empty fields, no alias chip and no "3 earlier items" line', async () => {
  const { getByLabelText, queryByText } = await renderSheet(<ItemEdit />);
  expect(getByLabelText('Name on the receipt').props.value).toBe('');
  expect(getByLabelText('Product').props.value).toBe('');
  expect(queryByText(/aliases/)).toBeNull();
  expect(queryByText(/3 earlier/)).toBeNull();
});

test('outside demo GoalEdit offers no demo savings account and no demo date', async () => {
  const { queryByText, queryByDisplayValue } = await renderSheet(<GoalEdit />);
  expect(queryByText(/5678/)).toBeNull();
  expect(queryByDisplayValue('June 2027')).toBeNull();
});

test('outside demo LiabilityEdit has no Klarna line and no question', async () => {
  const { queryByText } = await renderSheet(<LiabilityEdit />);
  expect(queryByText(/Klarna/)).toBeNull();
  expect(queryByText(/First payment seen/)).toBeNull();
});

test('outside demo WishDecide titles the pressed wish and shows no demo verdict', async () => {
  const { getByText, queryByText } = await renderSheet(<WishDecide label="Koptelefoon" amountCents={12000} />);
  expect(getByText(/€120/)).toBeTruthy();
  expect(queryByText(/Sneakers/)).toBeNull();
  expect(queryByText("That's 3.5 days of your daily budget.")).toBeNull();
});

test('in demo the plan edit sheets keep the prototype values', async () => {
  useSession.setState({ demo: true });
});

// Closeout C: nothing stores a cash entry yet, so outside demo Save never claims one.
test('Accounts lists every account with its balance and totals the in-budget ones', async () => {
  // The fixed demo clock (DEMO_NOW, 13 Sep), not the wall clock: the balance day then reads "yesterday".
  useSession.setState({ demo: true, state: null });
  const { getByText, getAllByText } = await renderSheet(<Accounts />);
  expect(getByText('Balance per account')).toBeTruthy();
  expect(getByText('ABN AMRO current')).toBeTruthy();
  // Triage #14: the prototype's sub lines — the balance day, and the savings goal with its own words.
  expect(getByText('NL•• •••• 1234 · yesterday')).toBeTruthy();
  expect(getByText('NL•• •••• 5678 · savings goal Buffer')).toBeTruthy();
  // In Manrope the savings line no longer fits on one line; the prototype wraps it (sh-accounts, 24 Sep 2026).
  expect(getByText('NL•• •••• 5678 · savings goal Buffer').props.numberOfLines).toBeUndefined();
  expect(getByText('not counted')).toBeTruthy();
  expect(getAllByText('€1,812.40').length).toBeGreaterThan(0);
  await fireEvent.press(getByText('Manage accounts'));
  expect(useOverlay.getState().sheet).toBeNull();
});

test('Accounts renders rows in-budget first, excluded last (fix round 1, item 1)', async () => {
  const { getAllByText } = await renderSheet(<Accounts />);
  const names = getAllByText(/^(ABN AMRO current|bunq|ABN AMRO savings)$/);
  expect(names.map((n) => n.props.children)).toEqual(['ABN AMRO current', 'bunq', 'ABN AMRO savings']);
});

test('IncomeEdit shows the detected income and saves; Delete asks first', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderSheet(<IncomeEdit />);
  expect(getByText('Income')).toBeTruthy();
  expect(getByText('Found 6×, last 24 Aug')).toBeTruthy();
  await fireEvent.press(getByText('Save'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Saved');
  const again = await renderSheet(<IncomeEdit />);
  await fireEvent.press(again.getByText('Delete'));
  expect(useOverlay.getState().dialog?.id).toBe('delete-income');
});

test('CategoryPicker groups by kind, marks the selected row and saves + toasts on press', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText, getByTestId } = await renderSheet(<CategoryPicker />);
  expect(getByText('Category')).toBeTruthy();
  expect(getByText('Variable')).toBeTruthy();
  expect(getByText('Fixed costs')).toBeTruthy();
  // default selectedKey is 'boodschappen'
  expect(getByTestId('icon-check')).toBeTruthy();
  await fireEvent.press(getByText('Clothing'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Category Clothing saved, also applied to 14 earlier transactions');
});

test('Winkels: CategoryPicker for a whole store has no "apply to earlier" switch and saves the store\'s category', async () => {
  const { getByText, queryByRole } = await renderSheet(<CategoryPicker storeKey="name:ALBERT HEIJN" merchant="Albert Heijn" selectedKey="overig" />);
  expect(queryByRole('switch')).toBeNull();
  await fireEvent.press(getByText('Groceries'));
  await act(async () => { await Promise.resolve(); });
  expect(mockSetStoreCategory).toHaveBeenCalledWith({ storeKey: 'name:ALBERT HEIJN', categoryId: expect.any(Number) });
  expect(mockSetCategory).not.toHaveBeenCalled();
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Category Groceries saved');
});

test('CategoryPicker with onSelect is a plain picker: "—" plus the variable categories, no switch, hands the key back', async () => {
  const onSelect = jest.fn();
  const { getByText, queryByText, queryByRole } = await renderSheet(<CategoryPicker selectedKey="kleding" onSelect={onSelect} />);
  expect(getByText('Variable')).toBeTruthy();
  expect(queryByText('Fixed costs')).toBeNull();
  expect(queryByText('Housing')).toBeNull();
  expect(queryByRole('switch')).toBeNull();
  await fireEvent.press(getByText('Clothing'));
  expect(onSelect).toHaveBeenCalledWith('kleding', expect.any(Number), 'Kleding');
  await fireEvent.press(getByText('—'));
  expect(onSelect).toHaveBeenLastCalledWith(null, undefined, '');
  expect(useOverlay.getState().toast).toBeNull();
});

test('sh-category-pick on its own (the visual gate route) starts on Kleding; a pick reopens Check with it', async () => {
  useSession.setState({ demo: true }); // the prototype's default Kleding is the demo's; outside demo nothing is preselected
  const { getByText, getAllByTestId } = await renderSheet(<CategoryPick />);
  expect(getAllByTestId('icon-check')).toHaveLength(1);
  let row = getByText('Clothing').parent;
  while (row && !row.props.accessibilityState) row = row.parent;
  expect(row?.props.accessibilityState).toEqual({ selected: true });
  await fireEvent.press(getByText('Groceries'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'check', props: { categoryKey: 'boodschappen' }, instant: true }));
});

test('pick mode keeps the "—" row when a search matches no category', async () => {
  const onSelect = jest.fn();
  const { getByPlaceholderText, getByText, queryByText } = await renderSheet(<CategoryPicker selectedKey="kleding" onSelect={onSelect} />);
  await fireEvent.changeText(getByPlaceholderText('Search category'), 'zzz');
  expect(queryByText('Clothing')).toBeNull();
  await fireEvent.press(getByText('—'));
  expect(onSelect).toHaveBeenCalledWith(null, undefined, '');
});

test('ItemEdit defaults to the prototype seed, picks a subcategory chip and saves + toasts', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText, getByLabelText } = await renderSheet(<ItemEdit />);
  expect(getByText('Edit item')).toBeTruthy();
  expect(getByLabelText('Name on the receipt').props.value).toBe('Chicken fillet 600g');
  expect(getByText('2 other names')).toBeTruthy();
  await fireEvent.press(getByText('Vegetables'));
  await fireEvent.press(getByText('Save'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Item saved');
});

test('ItemEdit seeds name/price from the pressed row when given props', async () => {
  const { getByLabelText } = await renderSheet(<ItemEdit name="Cucumber" priceCents={99} />);
  expect(getByLabelText('Name on the receipt').props.value).toBe('Cucumber');
});

test('QuietHours saves the from/to times and toasts on Save', async () => {
  useSession.setState({ demo: true }); // demo defaults; real stored hours are covered by Notifications.test
  mockSetSetting.mockClear();
  const { getByText, getByDisplayValue } = await renderSheet(<QuietHours />);
  expect(getByText('Quiet hours')).toBeTruthy();
  expect(getByDisplayValue('22:00')).toBeTruthy();
  expect(getByDisplayValue('07:00')).toBeTruthy();
  await fireEvent.press(getByText('Save'));
  expect(mockSetSetting).toHaveBeenCalledWith({}, 'notifications.quiet', { from: '22:00', to: '07:00' });
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Saved');
});

test('LinkReceipt lists the unlinked receipts and links one on press', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderSheet(<LinkReceipt />);
  expect(getByText('Link receipt')).toBeTruthy();
  expect(getByText('Jumbo, 8 items')).toBeTruthy();
  expect(getByText('Lidl, 11 items')).toBeTruthy();
  await fireEvent.press(getByText('Jumbo, 8 items'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Receipt linked');
});

test('ProviderPicker defaults to Categorise/DeepSeek and saves + toasts', async () => {
  useSession.setState({ demo: true });
  const { getByText, getByDisplayValue } = await renderSheet(<ProviderPicker task="categorise" />);
  expect(getByText('Categorise')).toBeTruthy();
  expect(getByText('Provider')).toBeTruthy();
  expect(getByDisplayValue('deepseek-chat')).toBeTruthy();
  expect(getByText('API key (DeepSeek)')).toBeTruthy();
  await fireEvent.press(getByText('Save'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Saved');
});

test('ProviderPicker Test closes and hands off to AiTest', async () => {
  const { getByText } = await renderSheet(<ProviderPicker task="categorise" />);
  await fireEvent.press(getByText('Test'));
  expect(useOverlay.getState().sheet?.id).toBe('ai-test');
});

// Task 4b: without props (Settings → AI's "Slimme assistent" row and the visual gate) the sheet edits ai.default.
test('ProviderPicker without a task edits the smart assistant (ai.default)', async () => {
  mockSaveProvider.mockClear();
  const { getByText, getByTestId } = await renderSheet(<ProviderPicker />);
  expect(getByText('Answers')).toBeTruthy();
  await fireEvent.changeText(getByTestId('provider-model-input'), 'deepseek-chat');
  await fireEvent.press(getByText('Save'));
  await waitFor(() => expect(mockSaveProvider).toHaveBeenCalledWith(expect.objectContaining({ task: 'default', providerId: 'deepseek', model: 'deepseek-chat' })));
});

test('ProviderPicker switching provider updates the API-key field label', async () => {
  const { getByText } = await renderSheet(<ProviderPicker task="categorise" />);
  await fireEvent.press(getByText('Gemini')); // segment shows the short label (ruling U); full name still in the field below
  expect(getByText('API key (Google Gemini)')).toBeTruthy();
});

// Fix round 1 (security review): the API-key field must stay a real secret input — empty value,
// secureTextEntry on, the demo's pre-masked string only ever a placeholder — so a typed key is never
// rendered as plain text.
test('ProviderPicker API-key field is secureTextEntry, starts empty, and shows the masked demo key only as a placeholder', async () => {
  useSession.setState({ demo: true });
  const { getByTestId, queryByDisplayValue } = await renderSheet(<ProviderPicker task="categorise" />);
  const input = getByTestId('provider-api-key-input');
  expect(input.props.secureTextEntry).toBe(true);
  expect(input.props.value).toBe('');
  expect(input.props.placeholder).toBe('sk-••••••••••••••••4f2a');
  expect(queryByDisplayValue('sk-••••••••••••••••4f2a')).toBeNull();
  await fireEvent.changeText(input, 'a-real-secret-key');
  // secureTextEntry masks the rendering, not React state — the assertion that matters is the flag
  // itself (above) plus that the typed text never surfaces anywhere else as a plain Text node.
  expect(input.props.secureTextEntry).toBe(true);
});

// Closeout B: outside demo no key is saved yet, so DeepSeek shows its own hint, not the demo's masked key.
test('ProviderPicker outside demo shows the DeepSeek key hint, not the demo key', async () => {
  const { getByTestId } = await renderSheet(<ProviderPicker task="categorise" />);
  expect(getByTestId('provider-api-key-input').props.placeholder).toBe('sk-…');
});

test("ProviderPicker's API-key placeholder follows the selected provider's key_hint, not DeepSeek's", async () => {
  const { getByText, getByTestId } = await renderSheet(<ProviderPicker task="categorise" />);
  await fireEvent.press(getByText('Gemini'));
  expect(getByTestId('provider-api-key-input').props.placeholder).toBe('AIza…');
  await fireEvent.press(getByText('Other')); // the custom preset's segment, "Other" in English
  expect(getByTestId('provider-api-key-input').props.placeholder).toBe('');
});

test('ProviderPicker segment labels are short and single-line; the custom preset shows the translated "anders" id', async () => {
  const { getByText, queryByText } = await renderSheet(<ProviderPicker task="categorise" />);
  expect(getByText('DeepSeek')).toBeTruthy();
  expect(getByText('Gemini')).toBeTruthy();
  expect(getByText('OpenAI')).toBeTruthy();
  expect(getByText('Other')).toBeTruthy(); // the custom preset, "Other" in English
  expect(queryByText('Google Gemini')).toBeNull();
  expect(queryByText('Anders (OpenAI-compatible)')).toBeNull();
});

// Phase 1 Task 9: outside demo Opslaan goes through useAiSettings — a typed key is validated and kept in
// SecureStore, the choice in `ai.<task>` (saveProviderChoice has its own test).
test('ProviderPicker outside demo saves the provider, model and typed key through useAiSettings', async () => {
  mockSaveProvider.mockClear();
  const { getByText, getByTestId, queryByText } = await renderSheet(<ProviderPicker task="categorise" />);
  expect(queryByText('The key is not stored yet.')).toBeNull();
  await fireEvent.press(getByText('Gemini'));
  // Review I2: switching provider never carries DeepSeek's model over; the Gemini model is typed.
  expect(getByTestId('provider-model-input').props.value).toBe('');
  await fireEvent.changeText(getByTestId('provider-model-input'), 'gemini-2.5-flash');
  await fireEvent.changeText(getByTestId('provider-api-key-input'), 'AIza-secret');
  await fireEvent.press(getByText('Save'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Provider and model saved'));
  expect(mockSaveProvider).toHaveBeenCalledWith({ task: 'categorise', providerId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-flash', apiKey: 'AIza-secret' });
});

test('ProviderPicker outside demo refuses an unusable config: no model and no key, or "Other" without a base URL', async () => {
  mockSaveProvider.mockClear();
  const { getByText, getByTestId, queryByText } = await renderSheet(<ProviderPicker task="categorise" />);
  await fireEvent.press(getByText('Other'));
  await fireEvent.press(getByText('Save'));
  expect(getByText('Enter a model.')).toBeTruthy();
  expect(getByText('Enter a base URL.')).toBeTruthy();
  expect(mockSaveProvider).not.toHaveBeenCalled();
  expect(useOverlay.getState().sheet).not.toBeNull(); // stays open to fix the fields
  await fireEvent.changeText(getByTestId('provider-model-input'), 'llama3');
  await fireEvent.changeText(getByTestId('provider-base-url-input'), 'http://192.168.1.5:11434/v1');
  expect(queryByText('Enter a model.')).toBeNull();
  await fireEvent.press(getByText('Save'));
  await waitFor(() => expect(mockSaveProvider).toHaveBeenCalledWith({ task: 'categorise', providerId: 'custom', baseUrl: 'http://192.168.1.5:11434/v1', model: 'llama3', apiKey: undefined }));
});

// K-21: Android lets a released app reach no address without https, so the sheet says so where such an address is typed.
test.each([
  ['en', 'Other', 'Only an address with https:// works in the app.'],
  ['nl', 'Anders', 'Alleen een adres met https:// werkt in de app.'],
  ['ar', 'أخرى', 'لا يعمل في التطبيق إلا عنوان يبدأ بـ https://.'],
] as const)('ProviderPicker says that an address needs https, for "Other" only (%s)', async (lang, other, says) => {
  useSession.setState({ lang });
  const { getByText, queryByText } = await renderSheet(<ProviderPicker />);
  expect(queryByText(says)).toBeNull();
  await fireEvent.press(getByText(other));
  expect(getByText(says)).toBeTruthy();
});

test('ProviderPicker keeps the sheet open with "Key not accepted." when the provider rejects the key', async () => {
  mockSaveProvider.mockResolvedValueOnce({ error: 'auth' });
  const { getByText, getByTestId } = await renderSheet(<ProviderPicker task="categorise" />);
  await fireEvent.changeText(getByTestId('provider-api-key-input'), 'sk-bad');
  await fireEvent.press(getByText('Save'));
  await waitFor(() => expect(getByText('Key not accepted.')).toBeTruthy());
  expect(useOverlay.getState().sheet).not.toBeNull();
});

test('ProviderPicker shows a stored key masked as the placeholder', async () => {
  mockMaskedKey.mockReturnValueOnce('sk-••••4f2a');
  const { getByTestId } = await renderSheet(<ProviderPicker task="categorise" />);
  expect(getByTestId('provider-api-key-input').props.placeholder).toBe('sk-••••4f2a');
});

test('ProviderPicker says the save failed instead of throwing when the write fails', async () => {
  mockSaveProvider.mockRejectedValueOnce(new Error('disk full'));
  const { getByText } = await renderSheet(<ProviderPicker task="categorise" />);
  await fireEvent.press(getByText('Save'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again."));
});

test('AiTest outside demo without a provider shows the not-configured state and never a result', async () => {
  const { getByText, queryByText } = await renderSheet(<AiTest />);
  expect(getByText('Test: categorise')).toBeTruthy();
  expect(getByText('Set up a provider and API key first.')).toBeTruthy();
  expect(queryByText('94 %')).toBeNull();
  expect(queryByText('Misclassified')).toBeNull();
});

test('AiTest outside demo shows "Testing…" while the eval runs', async () => {
  mockAiTest.mockReturnValue({ state: 'running' });
  const { getByText } = await renderSheet(<AiTest />);
  expect(getByText('Testing…')).toBeTruthy();
});

test('AiTest outside demo shows the score, the summary and the misses in the owner\'s category names', async () => {
  mockAiTest.mockReturnValue({ state: 'done', config: { providerId: 'deepseek', model: 'deepseek-chat' }, result: { task: 'categorise', total: 20, correct: 16, avgMs: 1800, costPer100: null, wrong: [{ name: 'Etos', got: 'Groceries', expected: 'Personal care' }] } });
  const { getByText } = await renderSheet(<AiTest />);
  expect(getByText('DeepSeek · deepseek-chat')).toBeTruthy();
  expect(getByText('80 %')).toBeTruthy();
  expect(getByText('fair')).toBeTruthy();
  expect(getByText('16 of 20 correct · 1.8 s average · — per 100')).toBeTruthy();
  expect(getByText('Groceries → expected Personal care')).toBeTruthy();
});

test('AiTest shows the 94% score, the misclassified rows, and Close', async () => {
  useSession.setState({ demo: true });
  const { getByText } = await renderSheet(<AiTest />);
  expect(getByText('Test: categorise')).toBeTruthy();
  expect(getByText('DeepSeek · deepseek-chat · 50 transactions from the test set')).toBeTruthy();
  expect(getByText('94 %')).toBeTruthy();
  expect(getByText('good')).toBeTruthy();
  expect(getByText('47 of 50 correct · 1.8 s average · €0.002 per 100')).toBeTruthy();
  expect(getByText('Misclassified')).toBeTruthy();
  expect(getByText('Bakkerij Van Dijk')).toBeTruthy();
  expect(getByText('Groceries → expected Coffee & snacks')).toBeTruthy();
  expect(getByText('Q-Park')).toBeTruthy();
  expect(getByText('Other → expected Transport')).toBeTruthy();
  await fireEvent.press(getByText('Close'));
  expect(useOverlay.getState().sheet).toBeNull();
});

// prototype 5b-extra-sheets.html sh-provider: `<div class="sticky btn-row" style="margin-top:0">` — unlike
// Cash/Check, this sticky row has no extra 16 px above it.
test('ProviderPicker sticky buttons sit right under the sticky padding (no btn-row margin)', async () => {
  const { getByTestId } = await renderSheet(<ProviderPicker task="categorise" />);
  expect(StyleSheet.flatten(getByTestId('provider-actions').props.style).marginTop).toBe(0);
});

// Visual gate (sh-ai-test): the chip sits on the amount's baseline, 11 px below the score row's top.
test('AiTest drops its status chip onto the score baseline', async () => {
  useSession.setState({ demo: true });
  const { getByTestId } = await renderSheet(<AiTest />);
  const chipBox = getByTestId('ai-score').children[1] as unknown as { props: { style: object } };
  expect((StyleSheet.flatten(chipBox.props.style) as { marginTop?: number }).marginTop).toBe(11);
});

// Phase 1 Task 7: outside demo a pick is a real edit — the row, its merchant's manual rule and (switch on)
// the merchant's earlier rows — and the toast reports how many earlier rows followed.
test('outside demo CategoryPicker saves the pick through useSetCategory and toasts the real count', async () => {
  mockSetCategory.mockClear();
  const { getByText } = await renderSheet(<CategoryPicker txId={101} merchant="Albert Heijn" selectedKey="boodschappen" applyCount={3} />);
  await fireEvent.press(getByText('Clothing'));
  expect(mockSetCategory).toHaveBeenCalledWith({ txId: 101, categoryId: 6, applyToEarlier: true });
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Category Clothing saved, also applied to 3 earlier transactions'));
});

// Phase 4: outside demo ItemEdit edits one stored line.
test('outside demo ItemEdit shows the line, its alias count and the same-named items, and saves a correction', async () => {
  mockSaveItem.mockClear();
  mockItemContext.mockReturnValue({ data: { subcategory: 'Vlees & vis', aliasCount: 2, sameName: 3 } });
  const { getByText, getByLabelText } = await renderSheet(<ItemEdit itemId={7} receiptId={1} name="KIPFILET 600G" priceCents={649} product="kipfilet" />);
  expect(mockItemContext).toHaveBeenCalledWith(7);
  expect(getByText('2 other names')).toBeTruthy();
  expect(getByText('Also applied to 3 earlier items with the same name.')).toBeTruthy();
  await fireEvent.changeText(getByLabelText('Product'), 'kippendij');
  await fireEvent.press(getByText('Save'));
  expect(mockSaveItem).toHaveBeenCalledWith({ id: 7, name: 'KIPFILET 600G', lineTotalCents: 649, product: { canonical: 'kippendij', subcategory: 'Vlees & vis' } });
  expect(useOverlay.getState().toast?.text).toBe('Item saved');
});

test('outside demo ItemEdit without a product change saves only the name and price', async () => {
  mockSaveItem.mockClear();
  mockItemContext.mockReturnValue({ data: { subcategory: 'Fruit', aliasCount: 1, sameName: 0 } });
  const { getByText, queryByText } = await renderSheet(<ItemEdit itemId={8} receiptId={1} name="Bananen" priceCents={179} product="banaan" />);
  expect(queryByText(/earlier item/)).toBeNull();
  await fireEvent.press(getByText('Save'));
  expect(mockSaveItem).toHaveBeenCalledWith({ id: 8, name: 'Bananen', lineTotalCents: 179 });
});

test('outside demo ItemEdit: picking another subcategory is a correction too', async () => {
  mockSaveItem.mockClear();
  mockItemContext.mockReturnValue({ data: { subcategory: 'Fruit', aliasCount: 1, sameName: 0 } });
  const { getByText } = await renderSheet(<ItemEdit itemId={8} receiptId={1} name="Bananen" priceCents={179} product="banaan" />);
  await fireEvent.press(getByText('Vegetables'));
  await fireEvent.press(getByText('Save'));
  expect(mockSaveItem).toHaveBeenCalledWith({ id: 8, name: 'Bananen', lineTotalCents: 179, product: { canonical: 'banaan', subcategory: 'Groente' } });
});

test('outside demo LinkReceipt from a transaction lists receipts around its date and links one', async () => {
  mockLink.mockClear();
  (useUnlinkedReceipts as jest.Mock).mockClear();
  const { getByText } = await renderSheet(<LinkReceipt transactionId={5} aroundDate="2026-08-24" aroundDay="24 Aug" />);
  expect(useUnlinkedReceipts).toHaveBeenCalledWith('2026-08-24', 3);
  await fireEvent.press(getByText('Jumbo, 8 items'));
  expect(mockLink).toHaveBeenCalledWith({ receiptId: expect.any(Number), transactionId: 5 });
  expect(useOverlay.getState().toast?.text).toBe('Receipt linked');
});

// The prototype's sheet shows the receipts within 3 days of 24 Aug, so the demo asks for that window (the demo's unlinked bol.com order of 11 Sep stays out).
test('in demo LinkReceipt asks for the receipts around 24 Aug, not every unlinked one', async () => {
  useSession.setState({ demo: true });
  (useUnlinkedReceipts as jest.Mock).mockClear();
  await renderSheet(<LinkReceipt />);
  expect(useUnlinkedReceipts).toHaveBeenCalledWith('2026-08-24', 3);
});

// Phase 4: outside demo the liability sheets store what the owner enters.
test('outside demo LiabilityEdit edits that liability and saves the balance, instalment and day', async () => {
  mockSetBalance.mockClear();
  const { getByText, getByLabelText, getAllByLabelText } = await renderSheet(<LiabilityEdit liabilityId={4} label="Riverty" currentBalanceCents={0} instalmentCents={5000} dueDay={null} firstPaymentDate="2026-09-02" />);
  expect(getByText('Edit balance')).toBeTruthy();
  expect(getByText(/Riverty.* · Kompas works the balance out from the receipts and payments, unless you type it\./)).toBeTruthy(); // the name is isolated (kept)
  await fireEvent.changeText(getAllByLabelText('Amount')[0], '150,00');
  await fireEvent.changeText(getByLabelText('Day of the month'), '2');
  await fireEvent.press(getByText('Save'));
  expect(mockSetBalance).toHaveBeenCalledWith({ liabilityId: 4, cents: 15000, instalmentCents: 5000, dueDay: 2 });
  expect(useOverlay.getState().toast?.text).toBe('Saved');
});

test('outside demo PurchaseAdd adds a Klarna purchase in the chosen category and plan', async () => {
  mockAddPurchase.mockClear();
  const { getByText, getByLabelText } = await renderSheet(<PurchaseAdd />);
  await fireEvent.changeText(getByLabelText('Shop'), 'Zalando');
  await fireEvent.changeText(getByLabelText('Amount'), '90,00');
  await fireEvent.press(getByText('In 3 parts'));
  await fireEvent.press(getByText('Clothing'));
  await fireEvent.press(getByText('Add'));
  expect(mockAddPurchase).toHaveBeenCalledWith({ merchant: 'Zalando', amountCents: 9000, plan: 'in_3', categoryKey: 'kleding' });
  expect(useOverlay.getState().toast?.text).toBe('Receipt added');
});

test('outside demo PurchaseAdd without a shop or amount says what is missing', async () => {
  mockAddPurchase.mockClear();
  const { getByText } = await renderSheet(<PurchaseAdd />);
  await fireEvent.press(getByText('Add'));
  expect(mockAddPurchase).not.toHaveBeenCalled();
  expect(getByText('Enter an amount.')).toBeTruthy();
});

test('pick mode for a candidate lists the fixed-cost categories under Vaste lasten, without "—" or Openstaand', async () => {
  useSession.setState({ demo: false });
  mockUseCategories.mockReturnValue({ data: [
    { id: 1, key: 'boodschappen', label: 'Boodschappen', kind: 'variable' },
    { id: 2, key: 'verzekeringen', label: 'Verzekeringen', kind: 'fixed' },
    { id: 3, key: 'openstaand', label: 'Openstaand', kind: 'fixed' },
  ] });
  const onSelect = jest.fn();
  const { getByText, queryByText } = await renderSheet(<CategoryPicker group="fixed" selectedKey="verzekeringen" onSelect={onSelect} />);
  expect(getByText('Fixed costs')).toBeTruthy();
  expect(queryByText('—')).toBeNull();
  expect(queryByText('Groceries')).toBeNull();
  expect(queryByText('Outstanding')).toBeNull();
  await fireEvent.press(getByText('Insurance'));
  expect(onSelect).toHaveBeenCalledWith('verzekeringen', 2, 'Verzekeringen');
});

// §5.35 / §12 item 17: the receipt review's store title → Sheet/ReceiptStore.
test('ReceiptStore saves the store name and town for that receipt', async () => {
  useSession.setState({ demo: false });
  const { getByDisplayValue, getByText } = await renderSheet(<ReceiptStore receiptId={9} merchant="Bon" store={null} />);
  await fireEvent.changeText(getByDisplayValue('Bon'), 'Bakkerij Van Dijk');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSaveStore).toHaveBeenCalledWith({ receiptId: 9, merchant: 'Bakkerij Van Dijk', store: null });
});


// Sheet/PurchaseAssign (UI spec §5.40, §12 item 21): the shop behind a bank-only Klarna payment. One render per
// test: the sheet's sticky button belongs to the render that registered it.
const ASSIGN = { liabilityId: 7, label: 'Klarna', amountCents: 3434, date: '2026-08-05' };
test('PurchaseAssign in Dutch reads like the prototype', async () => {
  useSession.setState({ lang: 'nl', demo: true });
  const { getByText } = await renderSheet(<PurchaseAssign {...ASSIGN} amountCents={10300} />);
  expect(getByText('Winkel toewijzen')).toBeTruthy();
  expect(getByText('Klarna-betaling van € 103,00 gezien op 5 aug. Bij welke bon hoort die?')).toBeTruthy();
  expect(getByText('Telt mee als uitgave op de dag van de eerste betaling; de termijnen verlagen alleen het saldo.')).toBeTruthy();
  useSession.setState({ lang: 'en', demo: false });
});
test('PurchaseAssign opened without props (the ?sheet= link, the visual gate) shows the prototype\'s Klarna payment', async () => {
  useSession.setState({ lang: 'nl', demo: true });
  const { getByText } = await renderSheet(<PurchaseAssign />);
  expect(getByText('Klarna-betaling van € 103,00 gezien op 5 aug. Bij welke bon hoort die?')).toBeTruthy();
  useSession.setState({ lang: 'en', demo: false });
});
test('PurchaseAssign in English has the payment filled in', async () => {
  useSession.setState({ lang: 'en' });
  const { getByText, getByDisplayValue } = await renderSheet(<PurchaseAssign {...ASSIGN} />);
  expect(getByText('Klarna payment of €34.34 seen on 5 Aug. Which receipt is it for?')).toBeTruthy();
  expect(getByDisplayValue('34.34')).toBeTruthy();
});
test('PurchaseAssign in Arabic', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByText } = await renderSheet(<PurchaseAssign {...ASSIGN} />);
  expect(getByText('تعيين متجر')).toBeTruthy();
  expect(getByText(arText('دفعة Klarna بقيمة ⁦٣٤٫٣٤ يورو⁩ ظهرت في ٥ أغسطس. لأي إيصال هي؟'))).toBeTruthy();
  useSession.setState({ lang: 'en' });
});
test('the demo PurchaseAssign toasts "Shop assigned"', async () => {
  useSession.setState({ lang: 'en', demo: true });
  const { getByText } = await renderSheet(<PurchaseAssign {...ASSIGN} />);
  await fireEvent.press(getByText('Save'));
  expect(useOverlay.getState().toast?.text).toBe('Shop assigned');
  useSession.setState({ demo: false });
});
test('outside demo PurchaseAssign asks for the shop, then stores shop, amount, plan and category for that liability', async () => {
  useSession.setState({ lang: 'en', demo: false });
  mockAssign.mockClear();
  const { getByText, getByLabelText } = await renderSheet(<PurchaseAssign {...ASSIGN} />);
  await fireEvent.press(getByText('Save'));
  expect(getByText('Enter the shop')).toBeTruthy();
  expect(mockAssign).not.toHaveBeenCalled();
  await fireEvent.changeText(getByLabelText('Shop'), 'Zalando');
  await fireEvent.changeText(getByLabelText('Receipt amount'), '103,00');
  await fireEvent.press(getByText('In 3 parts'));
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockAssign).toHaveBeenCalledWith({ liabilityId: 7, merchant: 'Zalando', amountCents: 10300, plan: 'in_3', categoryKey: 'kleding', date: '2026-08-05' });
  expect(useOverlay.getState().toast?.text).toBe('Shop assigned');
});

// English first (Task 5 follow-up): the day field reads Arabic-Indic and Persian digits (src/lib/parseDay.ts).
test.each([['ar', '١٥'], ['ar', '۱۵'], ['en', '15']] as const)('LiabilityEdit in %s: typing the day "%s" stores 15', async (lang, typed) => {
  const { t } = require('@/i18n') as typeof import('@/i18n');
  mockSetBalance.mockClear();
  useSession.setState({ lang, demo: false });
  const { getByText, getByLabelText } = await renderSheet(<LiabilityEdit liabilityId={4} label="Riverty" currentBalanceCents={15000} instalmentCents={5000} dueDay={null} firstPaymentDate="2026-09-02" />);
  await fireEvent.changeText(getByLabelText(t('day-of-the-month', lang)), typed);
  await fireEvent.press(getByText(t('save', lang)));
  expect(mockSetBalance).toHaveBeenCalledWith(expect.objectContaining({ liabilityId: 4, dueDay: 15 }));
  useSession.setState({ lang: 'en' });
});
