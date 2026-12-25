import { useClearReview } from '@/hooks/useClearReview';
import { act, render, fireEvent } from '@testing-library/react-native';
import { TransactionDetail } from '../TransactionDetail';
import { useTransaction, type TxDetailModel } from '@/hooks/useTransaction';
import { useReceipt } from '@/hooks/useReceipt';
import { useMerchantCount } from '@/hooks/useMerchantCount';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true, replace: mockReplace }) }));
jest.mock('@/hooks/useTransaction', () => ({ useTransaction: jest.fn() }));
jest.mock('@/hooks/useReceipt', () => ({ useReceipt: jest.fn() }));
jest.mock('@/hooks/useMerchantCount', () => ({ useMerchantCount: jest.fn() }));
// Clearing the review flag writes to the database; the hook has its own test (useClearReview.test.tsx).
jest.mock('@/hooks/useClearReview', () => ({ useClearReview: jest.fn() }));
// Winkels Task 7: the store a row's name opens (its own test: src/hooks/__tests__/useStoreLink.test.tsx).
let mockStoreLink: string | null = '/shopping/shops/albert%20heijn';
const mockUseStoreLink = jest.fn((_o: unknown) => mockStoreLink);
jest.mock('@/hooks/useStoreLink', () => ({ useStoreLink: (o: unknown) => mockUseStoreLink(o) }));
jest.mock('@/components/SharedSwitchRow', () => ({ SharedSwitchRow: (p: { target: { kind: string; id: number }; label: string }) => require('react').createElement(require('react-native').Text, { testID: 'shared-switch' }, `${p.target.kind} ${p.target.id} ${p.label}`) }));
const mockCandidate = jest.fn(async (_v: unknown) => 1);
const mockUnlink = jest.fn(async (_id: number) => undefined);
const mockRelink = jest.fn(async (_id: number) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useCandidateFromTransaction: () => ({ mutateAsync: mockCandidate }),
  useUnlinkFromCommitment: () => ({ mutateAsync: mockUnlink }),
  useRelinkToCommitment: () => ({ mutateAsync: mockRelink }),
}));
const mockSettling = { settled: null as { shareId: string; name: string; received: boolean } | null, offers: [] as { shareId: string; name: string }[], takeBack: jest.fn(), mark: jest.fn() };
jest.mock('@/hooks/useSettling', () => ({ useSettling: () => mockSettling }));
const mockUseTransaction = useTransaction as unknown as jest.Mock;
const mockUseReceipt = useReceipt as unknown as jest.Mock;
const mockUseMerchantCount = useMerchantCount as unknown as jest.Mock;

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test (same reasoning
// as src/components/sheets/__tests__/sheets.test.tsx).
beforeEach(() => { jest.useFakeTimers(); Object.assign(mockSettling, { settled: null, offers: [] }); });
afterEach(() => jest.useRealTimers());

function base(overrides: Partial<TxDetailModel> = {}): TxDetailModel {
  return {
    id: 101, name: 'Albert Heijn', merchantKey: 'albert heijn', searchHaystack: 'albert heijn',
    initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Boodschappen', commitmentLabel: null, amountCents: -6742,
    income: false, dateLabel: 'yesterday', hasReceipt: true, receiptId: 2, needsReview: false,     refunded: false, accountShort: 'Current',
    accountRoleLabel: 'Current account', accountIbanMasked: 'NL•• •••• 1234', method: null,
    counterpartyName: null, counterpartyIban: null, valueDate: null,
    descriptionRaw: 'BEA, Betaalpas · ALBERT HEIJN 1633 VEGHEL,PAS123 · NR:8H2K3L 12.09.26/14:31',
    ...overrides,
  };
}

function renderScreen(tx: TxDetailModel | null, receipt: unknown = null) {
  useSession.setState({ lang: 'en' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseTransaction.mockReturnValue({ data: tx });
  mockUseReceipt.mockReturnValue({ data: receipt });
  mockUseMerchantCount.mockReturnValue({ data: 14 });
  return render(<TransactionDetail id="101" />);
}

test('plain variant: amount, receipt link, Category section and both "mark as" actions', async () => {
  const receipt = { id: 2, merchant: 'Albert Heijn', store: 'Veghel', purchasedAt: '2026-09-12T12:31:00.000Z', totalCents: 6742, items: new Array(14).fill({ name: 'x' }), transactionId: 101 };
  const { getByTestId, getAllByText, getByText } = await renderScreen(base(), receipt);
  expect(getByTestId('screen-tx-detail')).toBeTruthy();
  // The hero amount (no minus, prototype/parts/2-shell.html:151) and the receipt row's own MoneyText
  // both read "€ 67,42" now that neither carries a sign.
  expect(getAllByText('€67.42').length).toBeGreaterThan(0);
  expect(getByText('Albert Heijn, 14 items')).toBeTruthy();
  expect(getByText('Groceries')).toBeTruthy(); // Category chip
  expect(getByText('Mark as fixed cost')).toBeTruthy();
  expect(getByText('Mark as income')).toBeTruthy();
  await fireEvent.press(getByText('Albert Heijn, 14 items'));
  expect(mockPush).toHaveBeenCalledWith('/money/receipts/2');
});

test('commitment variant: switch card present, no "mark as" actions', async () => {
  const { getByText, queryByText, getByTestId } = await renderScreen(base({ id: 2, name: 'Huur · Woningstichting', merchantKey: 'woningstichting', categoryKey: 'wonen', categoryLabel: 'Wonen', commitmentLabel: 'Huur', amountCents: -115000, hasReceipt: false, receiptId: null, dateLabel: '23 Aug', accountShort: null }));
  expect(getByTestId('screen-tx-detail-commit')).toBeTruthy();
  expect(getByText('Part of fixed cost: Rent')).toBeTruthy();
  expect(getByText('Link receipt')).toBeTruthy();
  expect(queryByText('Mark as fixed cost')).toBeNull();
  expect(queryByText('Mark as income')).toBeNull();
  await fireEvent.press(getByText('Link receipt'));
  expect(useOverlay.getState().sheet?.id).toBe('link-receipt');
});

// An unknown id: header with a way back, and a not-found state with one button (like PlanFixedDetail).
test('an unknown transaction shows the not-found state; its button goes to Transactions', async () => {
  const { getByText, getByTestId } = await renderScreen(null);
  expect(getByTestId('screen-tx-detail-notfound')).toBeTruthy(); // the prototype's own state id
  expect(getByText('This transaction was not found.')).toBeTruthy();
  expect(getByText('Transactions')).toBeTruthy(); // the back header
  await fireEvent.press(getByText('To transactions'));
  expect(mockReplace).toHaveBeenCalledWith('/money/transactions');
});

test('nothing renders while the transaction is still loading', async () => {
  mockUseTransaction.mockReturnValue({ data: undefined });
  mockUseReceipt.mockReturnValue({ data: undefined });
  mockUseMerchantCount.mockReturnValue({ data: undefined });
  const { toJSON } = await render(<TransactionDetail id="101" />);
  expect(toJSON()).toBeNull();
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));

test('the screen hands its row to useClearReview, so opening a categorised row clears its "?"', async () => {
  const tx = base({ needsReview: true });
  await renderScreen(tx);
  expect(useClearReview).toHaveBeenCalledWith(tx);
});

test('Winkels: the store name opens the store', async () => {
  mockStoreLink = '/shopping/shops/albert%20heijn';
  const r = await renderScreen(base());
  expect(mockUseStoreLink).toHaveBeenLastCalledWith({ key: 'albert heijn', hasDocs: true });
  fireEvent.press(r.getByText('Albert Heijn'));
  expect(mockPush).toHaveBeenCalledWith('/shopping/shops/albert%20heijn');
  expect(r.getByRole('link', { name: 'Albert Heijn' })).toBeTruthy();
});

test('Winkels: a payee that is not a store is plain text', async () => {
  mockPush.mockClear();
  mockStoreLink = null;
  const r = await renderScreen(base({ name: 'J. Jansen', merchantKey: 'iban:NL99BANK0000009876', receiptId: null, hasReceipt: false }));
  expect(mockUseStoreLink).toHaveBeenLastCalledWith({ key: 'iban:NL99BANK0000009876', hasDocs: false });
  fireEvent.press(r.getByText('J. Jansen'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(r.queryByRole('link')).toBeNull();
});

test('a debit has the one Shared switch, for this payment; a credit has none', async () => {
  const r = await renderScreen(base());
  expect(r.getByTestId('shared-switch').children).toEqual(['transaction 101 Albert Heijn']);
  await r.unmount();
  expect((await renderScreen(base({ amountCents: 5000 }))).queryByTestId('shared-switch')).toBeNull();
});

// U2: outside demo the two links make a candidate for Plan > To confirm and the switch unlinks the row.
describe('outside demo', () => {
  beforeEach(() => { useSession.setState({ demo: false }); mockCandidate.mockClear(); mockUnlink.mockClear(); mockRelink.mockClear(); });
  afterEach(() => useSession.setState({ demo: false }));

  test('Mark as fixed cost and Mark as income create the candidate and say so', async () => {
    const { getByText } = await renderScreen(base());
    await fireEvent.press(getByText('Mark as fixed cost'));
    expect(mockCandidate).toHaveBeenCalledWith({ txId: 101, kind: 'commitment' });
    await act(async () => {});
    expect(useOverlay.getState().toast?.text).toBe('Added to Plan, confirm it there');
    await fireEvent.press(getByText('Mark as income'));
    expect(mockCandidate).toHaveBeenLastCalledWith({ txId: 101, kind: 'income' });
  });

  test('a failed write toasts the failure, not the candidate', async () => {
    mockCandidate.mockRejectedValueOnce(new Error('disk'));
    const { getByText } = await renderScreen(base());
    await fireEvent.press(getByText('Mark as fixed cost'));
    await act(async () => {});
    expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again.");
  });

  test('the "part of fixed cost" switch unlinks the row', async () => {
    const { getByRole, getByText } = await renderScreen(base({ id: 2, commitmentLabel: 'Huur', receiptId: null, hasReceipt: false }));
    expect(getByText('Part of fixed cost: Rent')).toBeTruthy();
    await fireEvent.press(getByRole('switch'));
    expect(mockUnlink).toHaveBeenCalledWith(2);
    expect(mockRelink).not.toHaveBeenCalled();
  });

  test('an unlinked row keeps the card with the switch off; switching it on re-links', async () => {
    mockRelink.mockClear();
    const { getByRole, getByText } = await renderScreen(base({ id: 2, commitmentLabel: null, unlinkedCommitmentLabel: 'Huur', receiptId: null, hasReceipt: false }));
    expect(getByText('Part of fixed cost: Rent')).toBeTruthy();
    expect(getByRole('switch').props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(getByRole('switch'));
    expect(mockRelink).toHaveBeenCalledWith(2);
    expect(mockUnlink).not.toHaveBeenCalled();
  });
});

describe('a payment between members', () => {
  test('that settled up counts in no figure: it says with whom, has no category, no receipt, no Shared switch and nothing to mark, and one link takes it back', async () => {
    mockSettling.settled = { shareId: 's', name: 'Sara', received: false };
    const r = await renderScreen(base({ name: 'S. Example', amountCents: -4500, receiptId: null, hasReceipt: false }));
    expect(r.getByTestId('screen-tx-detail-settled')).toBeTruthy();
    expect([r.getByText('Settled up with ⁨Sara⁩'), r.getByText('Not counted as spending or income'), r.getByText('Bank description')]).toHaveLength(3);
    for (const gone of ['Category', 'Receipt', 'Mark as fixed cost', 'Mark as income']) expect(r.queryByText(gone)).toBeNull();
    await act(async () => { fireEvent.press(r.getByText('Not this one')); });
    expect(mockSettling.takeBack).toHaveBeenCalledTimes(1);
  });
  test('that came in here is taken back by the name of who paid', async () => {
    mockSettling.settled = { shareId: 's', name: 'Sara', received: true };
    const r = await renderScreen(base({ name: 'S. Example', amountCents: 4500, income: true, receiptId: null }));
    expect(r.getByText('Not from ⁨Sara⁩')).toBeTruthy();
    expect(r.queryByText('Not this one')).toBeNull();
  });
  test('that may have paid a settle-up of mine: offered by hand beside the other two', async () => {
    mockSettling.offers = [{ shareId: 'e1', name: 'Sara' }];
    const r = await renderScreen(base({ receiptId: null }));
    await act(async () => { fireEvent.press(r.getByText('Mark as settled up with ⁨Sara⁩')); });
    expect(mockSettling.mark).toHaveBeenCalledWith('e1');
    expect(r.getByText('Mark as fixed cost')).toBeTruthy();
  });
});
