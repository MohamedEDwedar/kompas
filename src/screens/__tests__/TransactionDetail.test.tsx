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
let mockStoreLink: string | null = '/stores/albert%20heijn';
const mockUseStoreLink = jest.fn((_o: unknown) => mockStoreLink);
jest.mock('@/hooks/useStoreLink', () => ({ useStoreLink: (o: unknown) => mockUseStoreLink(o) }));
const mockSettle = jest.fn(async (_id: number) => undefined);
const mockDismissPurchase = jest.fn(async (_id: number) => undefined);
let mockTxSplit: unknown = null;
jest.mock('@/hooks/useSharingSplit', () => ({ useTxSplit: () => ({ data: mockTxSplit }) }));
const mockCandidate = jest.fn(async (_v: unknown) => 1);
const mockUnlink = jest.fn(async (_id: number) => undefined);
const mockRelink = jest.fn(async (_id: number) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSettlePurchase: () => ({ mutateAsync: mockSettle }),
  useDismissPurchase: () => ({ mutateAsync: mockDismissPurchase }),
  useCandidateFromTransaction: () => ({ mutateAsync: mockCandidate }),
  useUnlinkFromCommitment: () => ({ mutateAsync: mockUnlink }),
  useRelinkToCommitment: () => ({ mutateAsync: mockRelink }),
}));
const mockUseTransaction = useTransaction as unknown as jest.Mock;
const mockUseReceipt = useReceipt as unknown as jest.Mock;
const mockUseMerchantCount = useMerchantCount as unknown as jest.Mock;

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test (same reasoning
// as src/components/sheets/__tests__/sheets.test.tsx).
beforeEach(() => { jest.useFakeTimers(); mockTxSplit = null; });
afterEach(() => jest.useRealTimers());

function base(overrides: Partial<TxDetailModel> = {}): TxDetailModel {
  return {
    id: 101, kind: 'transaction', name: 'Albert Heijn', merchantKey: 'albert heijn', searchHaystack: 'albert heijn',
    initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Boodschappen', commitmentLabel: null, amountCents: -6742,
    income: false, dateLabel: 'yesterday', hasReceipt: true, receiptId: 2, needsReview: false, pending: false,
    mail: false, refunded: false, klarnaPlan: null, accountShort: 'Current',
    accountRoleLabel: 'Current account', accountIbanMasked: 'NL•• •••• 1234', method: null,
    counterpartyName: null, counterpartyIban: null, valueDate: null,
    descriptionRaw: 'BEA, Betaalpas · ALBERT HEIJN 1633 VEGHEL,PAS123 · NR:8H2K3L 12.09.26/14:31',
    klarnaInstalments: null, klarnaPerInstalmentCents: null, klarnaNextDate: null,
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
  expect(mockPush).toHaveBeenCalledWith('/receipts/2');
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

test('pending purchase variant: Klarna chip, Category section, its own two actions, no receipt/bank-description sections', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByTestId, getByText, queryByText } = await renderScreen(base({
    id: 44, name: 'bol.com', merchantKey: 'bol.com', categoryKey: 'kleding', categoryLabel: 'Kleding', commitmentLabel: null,
    amountCents: -10300, hasReceipt: false, receiptId: null, pending: true, mail: true, dateLabel: '11 Sep', accountShort: null,
    descriptionRaw: 'E-mail · bol.com · bestelnummer 1027 4431 88 · Klarna, 3 x EUR 34,33',
    klarnaInstalments: 3, klarnaPerInstalmentCents: 3433, klarnaNextDate: '2026-10-05',
  }));
  expect(getByTestId('screen-tx-detail-pending')).toBeTruthy();
  expect(getByText('Pay later · due 5 Oct')).toBeTruthy(); // a pay-later purchase is not in doubt: it says when it is due
  expect(getByText('Klarna')).toBeTruthy();
  expect(getByText('Clothing')).toBeTruthy(); // Category section's chip
  expect(getByText('3 × €34.33')).toBeTruthy();
  expect(getByText('1027 4431 88')).toBeTruthy();
  expect(getByText('Paid with gift card or cash')).toBeTruthy();
  expect(getByText('Dismiss this purchase')).toBeTruthy();
  expect(queryByText('Bank description')).toBeNull();
  expect(queryByText('Receipt')).toBeNull();
  expect(queryByText('Link receipt')).toBeNull();
  await fireEvent.press(getByText('Dismiss this purchase'));
  expect(useOverlay.getState().toast?.text).toBe('Purchase dismissed');
});

test('outside demo a pending purchase shows no demo items, and no Klarna chip without a plan', async () => {
  const { getByTestId, queryByText } = await renderScreen(base({
    id: 45, name: 'Coolblue', merchantKey: 'coolblue', commitmentLabel: null, amountCents: -9000, hasReceipt: false, receiptId: null,
    pending: true, mail: true, dateLabel: '11 Sep', accountShort: null, descriptionRaw: 'Coolblue', klarnaInstalments: null, klarnaPerInstalmentCents: null, klarnaNextDate: null,
  }));
  expect(getByTestId('screen-tx-detail-pending')).toBeTruthy();
  expect(queryByText('Items')).toBeNull();
  expect(queryByText(/Sneakers/)).toBeNull();
  expect(queryByText('Klarna')).toBeNull();
});

test('outside demo the pending actions store the choice: settled stays, dismissed goes back to the list', async () => {
  const { getByText } = await renderScreen(base({
    id: 46, name: 'Coolblue', merchantKey: 'coolblue', commitmentLabel: null, amountCents: -9000, hasReceipt: false, receiptId: null,
    pending: true, mail: true, dateLabel: '11 Sep', accountShort: null, descriptionRaw: 'Coolblue', klarnaInstalments: null, klarnaPerInstalmentCents: null, klarnaNextDate: null,
  }));
  await act(async () => { fireEvent.press(getByText('Paid with gift card or cash')); });
  expect(mockSettle).toHaveBeenCalledWith(46);
  expect(useOverlay.getState().toast?.text).toBe('Marked as paid with gift card');
  await act(async () => { fireEvent.press(getByText('Dismiss this purchase')); });
  expect(mockDismissPurchase).toHaveBeenCalledWith(46);
  expect(useOverlay.getState().toast?.text).toBe('Purchase dismissed');
  expect(mockBack).toHaveBeenCalled();
});

// An unknown id: header with a way back, and a not-found state with one button (like PlanFixedDetail).
test('an unknown transaction shows the not-found state; its button goes to Transactions', async () => {
  const { getByText, getByTestId } = await renderScreen(null);
  expect(getByTestId('screen-tx-detail-notfound')).toBeTruthy(); // the prototype's own state id
  expect(getByText('This transaction was not found.')).toBeTruthy();
  expect(getByText('Transactions')).toBeTruthy(); // the back header
  await fireEvent.press(getByText('To transactions'));
  expect(mockReplace).toHaveBeenCalledWith('/transactions');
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
  mockStoreLink = '/stores/albert%20heijn';
  const r = await renderScreen(base());
  expect(mockUseStoreLink).toHaveBeenLastCalledWith({ key: 'albert heijn', hasDocs: true });
  fireEvent.press(r.getByText('Albert Heijn'));
  expect(mockPush).toHaveBeenCalledWith('/stores/albert%20heijn');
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

test('household on, not split yet: one entry opens the purchase split sheet with the purchase', async () => {
  mockTxSplit = { purchase: { attachedId: 5, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12', purchaseShareId: 'd'.repeat(32) }, split: null };
  const r = await renderScreen(base());
  await fireEvent.press(r.getByText('Split with the household'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-split-purchase', props: { purchase: { attachedId: 5 } } });
});

test('split: the card shows the ratio, your share and what the other member owes', async () => {
  mockTxSplit = { purchase: { attachedId: 5, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12', purchaseShareId: 'd'.repeat(32) }, split: { ratio: '50 / 50', yourShareCents: 3371, owes: [{ name: 'Sara', cents: 3371 }] } };
  const r = await renderScreen(base());
  expect(r.getByTestId('screen-tx-detail-split')).toBeTruthy();
  expect(r.getByText('50 / 50')).toBeTruthy();
  expect(r.getByText('Your share')).toBeTruthy();
  expect(r.getByText('⁨Sara⁩ owes you')).toBeTruthy();
  expect(r.queryByText('Split with the household')).toBeTruthy(); // the card's own title, not an entry button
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
    expect(useOverlay.getState().toast?.text).toBe('Candidate created, confirm in Plan');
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
