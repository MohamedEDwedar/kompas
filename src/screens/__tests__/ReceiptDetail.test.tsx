import { render, fireEvent, act } from '@testing-library/react-native';
import { ReceiptDetail } from '../ReceiptDetail';
import { useReceipt } from '@/hooks/useReceipt';
import { useTransaction, type TxDetailModel } from '@/hooks/useTransaction';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import type { ReceiptModel as ReceiptDetailModel } from '@/hooks/useReceipt';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true, replace: mockReplace }) }));
jest.mock('@/hooks/useReceipt', () => ({ useReceipt: jest.fn() }));
jest.mock('@/hooks/useTransaction', () => ({ useTransaction: jest.fn() }));
const mockMissing = jest.fn((_m: unknown) => undefined);
jest.mock('@/hooks/useTranslateMissing', () => ({ useTranslateMissing: (m: unknown) => mockMissing(m) }));
// Winkels Task 7: the shop's name opens its store.
const mockUseStoreLink = jest.fn((_o: unknown) => '/shopping/shops/lidl' as string | null);
jest.mock('@/hooks/useStoreLink', () => ({ useStoreLink: (o: unknown) => mockUseStoreLink(o) }));
const mockUseReceipt = useReceipt as unknown as jest.Mock;
const mockUseTransaction = useTransaction as unknown as jest.Mock;
const mockDelete = jest.fn(async (_id: number) => undefined);
const mockAdd = jest.fn(async (_id: number) => 77);
const mockUndo = jest.fn(async (_id: number) => undefined);
jest.mock('@/hooks/useReceiptWrites', () => ({ useDeleteReceipt: () => ({ mutateAsync: mockDelete }), useAddItem: () => ({ mutateAsync: mockAdd }), useUndoPayLater: () => ({ mutateAsync: mockUndo }) }));

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test.
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

// The Albert Heijn receipt (id 2): 14 products + 1 discount, prototype/parts/3-scan-plan.html:52-65.
type LooseItem = { nameEn?: string; nameAr?: string; canonicalName?: string; name: string; qty: number; kind: string | null; priceCents: number; discount: boolean; discountCents?: number };
type Overrides = Omit<Partial<ReceiptDetailModel>, 'items'> & { items?: LooseItem[] };
function receipt(overrides: Overrides = {}): ReceiptDetailModel {
  const items = [
    { name: 'Halfvolle melk 1,5L', qty: 2, kind: 'staple', priceCents: 258, discount: false },
    { name: 'Komkommer', qty: 1, kind: 'fresh', priceCents: 99, discount: false },
    { name: 'Kipfilet 500g', qty: 1, kind: 'fresh', priceCents: 649, discount: false },
    { name: 'Doritos nacho', qty: 1, kind: 'snack', priceCents: 219, discount: false },
    { name: 'Cola zero 1,5L', qty: 1, kind: 'drink', priceCents: 209, discount: false },
    { name: 'Bonus korting', qty: 1, kind: 'other', priceCents: -120, discount: true },
    ...Array.from({ length: 9 }, (_, i) => ({ name: `Item ${i}`, qty: 1, kind: 'other', priceCents: 100, discount: false })),
  ];
  const full = (xs: LooseItem[]) => xs.map((it, n) => ({ id: n + 1, discountCents: 0, needsReview: false, productId: null, subcategoryId: null, canonicalName: null, nameEn: null as string | null, nameAr: null as string | null, ...it }));
  return { id: 2, merchant: 'Albert Heijn', store: 'Veghel', purchasedAt: '2026-09-12T12:31:00.000Z', totalCents: 6742, transactionId: 101, note: null, source: 'ah', manual: false, imagePath: null, orderId: null, paymentMethod: null, refundedAt: null, payLater: null, ...overrides, items: full(overrides.items ?? items) };
}

function tx(): TxDetailModel {
  return {
    id: 101, name: 'Albert Heijn', merchantKey: 'albert heijn', searchHaystack: 'albert heijn x', initials: 'AH',
    categoryKey: 'boodschappen', categoryLabel: 'Boodschappen', commitmentLabel: null, amountCents: -6742,
    income: false, dateLabel: 'yesterday', hasReceipt: true, receiptId: 2, needsReview: false, 
    refunded: false, accountShort: null,
    accountRoleLabel: 'Current account', accountIbanMasked: 'NL•• •••• 1234', method: null,
    counterpartyName: null, counterpartyIban: null, valueDate: null, descriptionRaw: 'x',
  };
}

function renderScreen() {
  useSession.setState({ lang: 'en' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseReceipt.mockReturnValue({ data: receipt() });
  mockUseTransaction.mockReturnValue({ data: tx() });
  return render(<ReceiptDetail id="2" />);
}

test('shows the total, item count and every item', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen();
  expect(getByTestId('screen-receipt-detail')).toBeTruthy();
  expect(getAllByText('€67.42').length).toBeGreaterThan(0);
  expect(getByText('14 items')).toBeTruthy();
  expect(getByText('Semi-skimmed milk 1.5L')).toBeTruthy();
  expect(getByText('staple')).toBeTruthy();
  expect(getByText('−€1.20')).toBeTruthy();
  expect(getByText('Item 8')).toBeTruthy();
});

test('a product with a Bonus keeps its chip row, its discount row sits under it, a negative line is a discount row, and the count skips it', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ items: [
    { name: 'Pizza', qty: 1, kind: 'ready_meal', priceCents: 399, discountCents: 100, discount: false },
    { name: 'Bonus X', qty: 1, kind: 'other', priceCents: -769, discount: true },
  ] }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getAllByTestId, getByText, queryByText } = await render(<ReceiptDetail id="2" />);
  expect(getAllByTestId('receipt-item')).toHaveLength(3);
  expect(getByText('ready-made')).toBeTruthy();
  expect(getByText('€3.99')).toBeTruthy();
  expect(getByText('−€1.00')).toBeTruthy();
  expect(getByText('Bonus discount')).toBeTruthy();
  expect(getByText('−€7.69')).toBeTruthy();
  expect(getByText('1 item')).toBeTruthy();
  expect(queryByText('other')).toBeNull();
});

test('a 40-line receipt lists every line and no "more" row', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ items: Array.from({ length: 40 }, (_, i) => ({ name: `Thing ${i}`, qty: 1, kind: 'other', priceCents: 100 + i, discount: false })) }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { queryByText, getAllByTestId } = await render(<ReceiptDetail id="2" />);
  expect(queryByText(/more$/)).toBeNull();
  expect(getAllByTestId('receipt-item')).toHaveLength(40);
});

test('identical lines are one row with a count and the summed price', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ items: [{ name: 'Kinder jurk', qty: 1, kind: 'nonfood', priceCents: 699, discount: false }, { name: 'Kinder jurk', qty: 1, kind: 'nonfood', priceCents: 699, discount: false }] }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getAllByTestId, getByText } = await render(<ReceiptDetail id="2" />);
  expect(getAllByTestId('receipt-item')).toHaveLength(1);
  expect(getByText('2×')).toBeTruthy();
  expect(getByText('€13.98')).toBeTruthy();
});

test('the transaction row links to /transactions/<id>', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Albert Heijn'));
  expect(mockPush).toHaveBeenCalledWith('/money/transactions/101');
});

test('Delete receipt opens the confirm dialog; confirming closes it and toasts', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Delete receipt'));
  const dialog = useOverlay.getState().dialog;
  expect(dialog?.id).toBe('delete-receipt');
  const props = dialog?.props as { title: string; body: string; actions: { label: string; onPress: () => void }[] };
  expect(props.title).toBe('Delete receipt?');
  expect(props.body).toBe('The 14 items disappear from your insights. The transaction stays.');
  await act(async () => props.actions[1].onPress()); // "Delete"
  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Receipt deleted');
});

// An unknown id: header with a way back, and a not-found state with one button (like PlanFixedDetail).
test('an unknown receipt shows the not-found state; its button goes to Transactions', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: null });
  mockUseTransaction.mockReturnValue({ data: undefined });
  const { getByText } = await render(<ReceiptDetail id="999" />);
  expect(getByText('This receipt was not found.')).toBeTruthy();
  expect(getByText('Back')).toBeTruthy();
  await fireEvent.press(getByText('To transactions'));
  expect(mockReplace).toHaveBeenCalledWith('/money/transactions');
});

test('nothing renders while the receipt is still loading', async () => {
  mockUseReceipt.mockReturnValue({ data: undefined });
  mockUseTransaction.mockReturnValue({ data: undefined });
  const { toJSON } = await render(<ReceiptDetail id="2" />);
  expect(toJSON()).toBeNull();
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));

test('outside demo Delete removes the stored receipt, goes back and toasts', async () => {
  useSession.setState({ demo: false });
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Delete receipt'));
  const props = useOverlay.getState().dialog?.props as { actions: { onPress: () => void }[] };
  await act(async () => props.actions[1].onPress());
  expect(mockDelete).toHaveBeenCalledWith(2);
  expect(mockBack).toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Receipt deleted');
});

test('Winkels: the shop\'s name opens its store', async () => {
  mockUseStoreLink.mockReturnValue('/shopping/shops/albert%20heijn');
  const r = await renderScreen();
  expect(mockUseStoreLink).toHaveBeenLastCalledWith({ name: 'Albert Heijn', key: 'albert heijn', hasDocs: true });
  fireEvent.press(r.getByText('Albert Heijn, Veghel'));
  expect(mockPush).toHaveBeenCalledWith('/shopping/shops/albert%20heijn');
});

test('a translated item shows its name with the printed Dutch line under it', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ items: [{ name: 'Vijgen vers', nameEn: 'Fresh figs', qty: 1, kind: 'fresh', priceCents: 199, discount: false }] }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getByText } = await render(<ReceiptDetail id="2" />);
  expect(getByText('Fresh figs')).toBeTruthy();
  expect(getByText('Vijgen vers')).toBeTruthy();
});

test('a merged row keeps the quantity or weight of its lines (A4)', async () => {
  useSession.setState({ lang: 'en' });
  const l = (name: string, qty: number) => ({ name, qty, kind: 'fresh', priceCents: 150, discount: false });
  mockUseReceipt.mockReturnValue({ data: receipt({ items: [l('Appels', 0.5), l('Appels', 0.5), l('Blikjes', 3), l('Blikjes', 3)] }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getByText } = await render(<ReceiptDetail id="2" />);
  expect(getByText('2× · 0.5 kg')).toBeTruthy();
  expect(getByText('2× · 3×')).toBeTruthy();
});

test('a discount line that carries its own discountCents is one row, not two (the demo AH receipt)', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ items: [
    { name: 'Cola', qty: 1, kind: 'drink', priceCents: 209, discount: false },
    { name: 'Bonus korting', qty: 1, kind: 'other', priceCents: -120, discountCents: 120, discount: true },
  ] }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getAllByTestId, getAllByText } = await render(<ReceiptDetail id="2" />);
  expect(getAllByTestId('receipt-item')).toHaveLength(2);
  expect(getAllByText('Bonus discount')).toHaveLength(1);
});

// Auto-record: the receipt is already recorded; Edit, the items and "+ Add item" are on the detail itself.
test('Edit opens the shop sheet, an item opens ItemEdit and "+ Add item" adds a line then opens it', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Edit'));
  expect(useOverlay.getState().sheet?.id).toBe('receipt-store');
  expect(mockPush).not.toHaveBeenCalledWith(expect.stringContaining('/scan/review'));
  useOverlay.setState({ sheet: null });
  await fireEvent.press(getByText('Cucumber'));
  expect(useOverlay.getState().sheet?.id).toBe('item-edit');
  useOverlay.setState({ sheet: null });
  await act(async () => { fireEvent.press(getByText('+ Add item')); });
  expect(mockAdd).toHaveBeenCalledWith(2);
  expect(useOverlay.getState().sheet?.id).toBe('item-edit');
});

test('a receipt with a note shows the quiet line, the total label and every item; there is no Confirm', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ note: { reason: 'sum_mismatch', diffCents: 50 } }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getByText, queryByText, getAllByTestId } = await render(<ReceiptDetail id="2" />);
  expect(getByText('The total and the lines differ by €0.50')).toBeTruthy();
  expect(getByText('total')).toBeTruthy();
  expect(getAllByTestId('receipt-item')).toHaveLength(15);
  expect(queryByText('Confirm')).toBeNull();
  expect(getByText('+ Add item')).toBeTruthy();
});

test('a date note says "Check the date"', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ note: { reason: 'date_invalid', diffCents: 0 } }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getByText, queryByText } = await render(<ReceiptDetail id="2" />);
  expect(getByText('Check the date')).toBeTruthy();
  expect(queryByText(/differ by/)).toBeNull();
});

test('a no-items note says so and its "+ Add item" adds a line', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ items: [], note: { reason: 'no_items', diffCents: 6742 } }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getByText, queryByText } = await render(<ReceiptDetail id="2" />);
  expect(queryByText(/differ by/)).toBeNull();
  await act(async () => { fireEvent.press(getByText('No items read · + Add item')); });
  expect(mockAdd).toHaveBeenCalledWith(2);
});

test.each([
  [{}, 'Shop · Albert Heijn'], [{ source: 'photo' }, 'Scan'], [{ source: 'mail', merchant: 'bol.com' }, 'Email · bol.com'], [{ source: 'photo', manual: true }, 'Added by hand'],
] as [Overrides, string][])('the header names the receipt source %#', async (over, text) => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt(over) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  const { getByText } = await render(<ReceiptDetail id="2" />);
  expect(getByText(new RegExp(`^${text.replace(' · ', ' · [⁨]?')}[⁩]?$`))).toBeTruthy(); // the name sits in an isolate
});

// Clarity C1, decision 4: an order e-mail is a normal receipt; one quiet line while its bank payment has not arrived.
test('an order mail that is not linked says so, quietly', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ source: 'mail', merchant: 'bol.com', store: null, transactionId: null }) });
  mockUseTransaction.mockReturnValue({ data: undefined });
  const { getByText, queryByText } = await render(<ReceiptDetail id="3" />);
  expect(getByText('Not linked to a payment yet')).toBeTruthy();
  expect(getByText('The bank payment has not appeared yet. It links by itself when it does.')).toBeTruthy();
  expect(queryByText('Remove from Outstanding')).toBeNull();
});

test('a linked order mail does not say it is unlinked', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ source: 'mail', merchant: 'bol.com', store: null, transactionId: 101 }) });
  mockUseTransaction.mockReturnValue({ data: tx() });
  expect((await render(<ReceiptDetail id="3" />)).queryByText('Not linked to a payment yet')).toBeNull();
});

test('a pay-later order shows its plan, and "Remove from Outstanding" takes the debt away', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ id: 4, source: 'mail', merchant: 'bol.com', store: null, transactionId: 12, totalCents: 10300, orderId: '1027 4431 88', payLater: { provider: 'klarna', amountCents: 10300, parts: 3, perPartCents: 3433, nextDue: '2026-10-05' } }) });
  mockUseTransaction.mockReturnValue({ data: undefined });
  const { getByText, queryByText } = await render(<ReceiptDetail id="4" />);
  expect(getByText('3 × €34.33')).toBeTruthy();
  expect(getByText('1027 4431 88')).toBeTruthy();
  expect(getByText('Outstanding · due 5 Oct')).toBeTruthy();
  expect(getByText('Klarna')).toBeTruthy();
  expect(queryByText('Not linked to a payment yet')).toBeNull();
  await act(async () => { fireEvent.press(getByText('Remove from Outstanding')); });
  expect(mockUndo).toHaveBeenCalledWith(4);
  expect(useOverlay.getState().toast).toBeTruthy();
});

test('a mail order line has no kind chip (its lines are not classified)', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ source: 'mail', merchant: 'bol.com', store: null, transactionId: null, items: [{ name: 'Desk lamp', qty: 1, kind: null, priceCents: 4650, discount: false }] }) });
  mockUseTransaction.mockReturnValue({ data: undefined });
  const { getByText, queryByText } = await render(<ReceiptDetail id="3" />);
  expect(getByText('Desk lamp')).toBeTruthy();
  expect(queryByText('non-food')).toBeNull();
});

// The routes' frames (tools/design-sync/tests/routes.json) find their screen by this id.
test.each([
  [{ source: 'mail', merchant: 'bol.com', store: null, transactionId: null }, 'screen-receipt-detail-mail'],
  [{ source: 'mail', merchant: 'bol.com', store: null, transactionId: 12, payLater: { provider: 'klarna', amountCents: 10300, parts: 3, perPartCents: 3433, nextDue: '2026-10-05' } }, 'screen-receipt-detail-paylater'],
  [{ source: 'lidl' }, 'screen-receipt-detail'],
] as [Overrides, string][])('the screen id of receipt %#', async (over, id) => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt(over) });
  mockUseTransaction.mockReturnValue({ data: undefined });
  expect((await render(<ReceiptDetail id="3" />)).getByTestId(id)).toBeTruthy();
});

// A pay-later-30 order is one instalment: the plan card says "Pay later" and the amount, not "1 ×".
test('a pay-later-30 order shows its amount, not "1 ×"', async () => {
  useSession.setState({ lang: 'en' });
  mockUseReceipt.mockReturnValue({ data: receipt({ id: 4, source: 'mail', merchant: 'bol.com', store: null, transactionId: null, totalCents: 10300, orderId: 'X', payLater: { provider: 'klarna', amountCents: 10300, parts: 1, perPartCents: 10300, nextDue: '2026-10-05' } }) });
  mockUseTransaction.mockReturnValue({ data: undefined });
  const { getAllByText, queryByText } = await render(<ReceiptDetail id="4" />);
  expect(getAllByText('€103.00').length).toBeGreaterThan(0);
  expect(queryByText(/^1 ×/)).toBeNull();
});

// Incoming text (UI spec §5.56).
describe('lines in the language of the app', () => {
  const lamp = { name: 'Bureaulamp', qty: 1, kind: null, priceCents: 4650, discount: false };
  const order = (over: Overrides = {}) => receipt({ source: 'mail', merchant: 'bol.com', store: null, transactionId: null, items: [lamp], shown: { 1: { text: 'Desk lamp', original: 'Bureaulamp', by: 'google' } }, ...over });
  const show = async (data: ReceiptDetailModel) => {
    useSession.setState({ lang: 'en' });
    mockUseReceipt.mockReturnValue({ data });
    mockUseTransaction.mockReturnValue({ data: undefined });
    return render(<ReceiptDetail id="6" />);
  };
  test('the translation with what was received and Google’s badge; "Original" shows only what was received; the edit sheet opens with that', async () => {
    useSession.setState({ demo: false });
    const missing = [{ key: 1 }] as unknown as ReceiptDetailModel['missing'];
    const r = await show(order({ missing }));
    for (const text of ['Desk lamp', 'Bureaulamp']) expect(r.getByText(text)).toBeTruthy();
    expect(r.getByTestId('translated-by')).toBeTruthy();
    expect(mockMissing).toHaveBeenLastCalledWith(missing);
    await fireEvent.press(r.getByText('Original'));
    expect([r.queryByText('Desk lamp'), r.queryByTestId('translated-by'), r.getAllByText('Bureaulamp').length]).toEqual([null, null, 1]);
    await fireEvent.press(r.getByText('Translated'));
    await fireEvent.press(r.getByText('Desk lamp'));
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'item-edit', props: { name: 'Bureaulamp' } });
  });
  test('the frame with a note does the same', async () => {
    const r = await show(order({ note: { reason: 'sum_mismatch', diffCents: 50 } as ReceiptDetailModel['note'] }));
    expect(r.getByTestId('screen-receipt-detail-note')).toBeTruthy();
    for (const text of ['Desk lamp', 'Bureaulamp', 'Original']) expect(r.getByText(text)).toBeTruthy();
  });
  test('a product’s name needs no badge, but has the print and the button; "As received" shows the print alone, without a button', async () => {
    const fillet = { name: 'AH Kipfilet 500g', qty: 1, kind: 'fresh', priceCents: 649, discount: false, nameEn: 'Chicken fillet 500g', canonicalName: 'kipfilet 500g' };
    let r = await show(receipt({ items: [fillet], shown: {} }));
    expect([!!r.getByText('Chicken fillet 500g'), !!r.getByText('AH Kipfilet 500g'), !!r.getByText('Original'), r.queryByTestId('translated-by')]).toEqual([true, true, true, null]);
    await r.unmount();
    r = await show(receipt({ items: [fillet], shown: {}, asReceived: true }));
    expect([r.queryByText('Chicken fillet 500g'), !!r.getByText('AH Kipfilet 500g'), r.queryByText('Original')]).toEqual([null, true, null]);
  });
});
