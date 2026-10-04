import { render, fireEvent, act } from '@testing-library/react-native';
import { ReceiptReview } from '../ReceiptReview';
import { useReceipt } from '@/hooks/useReceipt';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import type { ReceiptDetail } from '@/data/repos/receipts';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace }) }));
jest.mock('@/hooks/useReceipt', () => ({ useReceipt: jest.fn() }));
const mockUseReceipt = useReceipt as unknown as jest.Mock;
const mockConfirm = jest.fn(async () => undefined);
const mockAdd = jest.fn(async () => 99);
jest.mock('@/hooks/useReceiptWrites', () => ({ useConfirmReceipt: () => ({ mutateAsync: mockConfirm }), useAddItem: () => ({ mutateAsync: mockAdd }) }));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

// The demo's linked Lidl receipt (id 1): 11 lines summing to exactly its own € 34,18 total
// (src/data/demo/fixture.ts's receiptItems), so the default fixture below exercises the "sum ok" branch.
type LooseItem = { name: string; qty: number; kind: string | null; priceCents: number; discount: boolean };
type Overrides = Omit<Partial<ReceiptDetail>, 'items'> & { items?: LooseItem[] };
function receipt(overrides: Overrides = {}): ReceiptDetail {
  const items = [
    { name: 'Halfvolle melk 2L', qty: 1, kind: 'staple', priceCents: 229, discount: false },
    { name: 'Chips paprika', qty: 1, kind: 'snack', priceCents: 149, discount: false },
    { name: 'Bananen 1kg', qty: 1, kind: 'fresh', priceCents: 179, discount: false },
    { name: 'Kipfilet 600g', qty: 1, kind: 'fresh', priceCents: 699, discount: false },
    { name: 'Cola zero 1,5L', qty: 1, kind: 'drink', priceCents: 189, discount: false },
    { name: 'Pizza salami', qty: 1, kind: 'ready_meal', priceCents: 349, discount: false },
    { name: 'Chocolade reep', qty: 1, kind: 'snack', priceCents: 129, discount: false },
    { name: 'Wasmiddel', qty: 1, kind: 'household', priceCents: 799, discount: false },
    { name: 'Bonus korting', qty: 1, kind: 'other', priceCents: -50, discount: true },
    { name: 'Brood volkoren', qty: 1, kind: 'staple', priceCents: 219, discount: false },
    { name: 'Kaas jong belegen', qty: 1, kind: 'staple', priceCents: 527, discount: false },
  ];
  const full = (xs: LooseItem[]) => xs.map((it, n) => ({ id: n + 1, discountCents: 0, needsReview: false, productId: null, subcategoryId: null, canonicalName: null, nameEn: null, nameAr: null, ...it }));
  return { id: 1, merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-09-12T17:41:00.000Z', totalCents: 3418, transactionId: 101, status: 'parsed' as const, imagePath: null, ...overrides, items: full(overrides.items ?? items) };
}

function renderScreen(overrides: Overrides = {}, demo = true) {
  // demo: true pins useClock() to the fixed demo "now" (2026-09-13, src/lib/clock.ts), so the receipt's
  // 12 Sep purchasedAt renders as "yesterday" regardless of the real calendar date.
  useSession.setState({ lang: 'en', demo, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseReceipt.mockReturnValue({ data: receipt(overrides) });
  return render(<ReceiptReview id="1" />);
}

// Audited against the prototype (open-items #32): every `.item-row` in #s-scan-review renders 48px tall
// with its 1px separator inside that height (min-height:48px under box-sizing:border-box; measured in the
// built prototype, all 11 rows 48px). That is List's default (no autoHeight): each separator wrapper pulls
// the next row up by its 1px, so rows keep their 48px pitch instead of growing to 49.
test('item rows sit in a default (not autoHeight) List: separators inside the 48px row pitch', async () => {
  const { toJSON } = await renderScreen();
  type N = { props: { style?: unknown }; children: (N | string)[] | null };
  const flat = (st: unknown) => Object.assign({}, ...[st].flat(Infinity as 1).filter(Boolean));
  const all: N[] = [];
  const walk = (n: N | string) => { if (typeof n === 'string') return; all.push(n); n.children?.forEach(walk); };
  walk(toJSON() as unknown as N);
  const separators = all.filter((n) => { const st = flat(n.props.style); return st.borderTopWidth === 1 && st.marginBottom === -1; });
  expect(separators).toHaveLength(10); // 11 rows, a separator above every row but the first
  expect(all.filter((n) => flat(n.props.style).minHeight === 48)).toHaveLength(11);
});

test('shows the merchant, total, linked line and every one of the 11 rows', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen();
  expect(getByTestId('screen-scan-review')).toBeTruthy();
  expect(getByText('Lidl, Veghel')).toBeTruthy();
  expect(getByText('Mon 12 Sep')).toBeTruthy();
  expect(getAllByText('€34.18').length).toBeGreaterThan(0);
  expect(getByText('total')).toBeTruthy();
  expect(getByText('Linked to: Lidl €34.18 yesterday')).toBeTruthy();
  expect(getByText('Chicken fillet 600g')).toBeTruthy();
  expect(getByText('−€0.50')).toBeTruthy();
  expect(getByText('Item sum €34.18 ✓')).toBeTruthy();
});

test('pressing an item row opens the ItemEdit sheet seeded with that row', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Chicken fillet 600g'));
  const sheet = useOverlay.getState().sheet;
  expect(sheet?.id).toBe('item-edit');
  expect(sheet?.props).toEqual({ name: 'Chicken fillet 600g', priceCents: 699 });
});

test('a mismatched sum shows the tight variant with the correction hint', async () => {
  const items = [{ name: 'Komkommer', qty: 1, kind: 'fresh', priceCents: 99, discount: false }];
  const { getByText } = await renderScreen({ items, totalCents: 149 });
  expect(getByText('Sum €0.99 ≠ total €1.49')).toBeTruthy();
  expect(getByText('· tap an item to correct')).toBeTruthy();
});

test('Add item toasts; Confirm navigates home and toasts the saved-and-linked message', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('+ Add item'));
  expect(useOverlay.getState().toast?.text).toBe('Item added');
  await fireEvent.press(getByText('Confirm'));
  expect(mockPush).toHaveBeenCalledWith('/');
  expect(useOverlay.getState().toast?.text).toBe('Receipt saved, linked to Lidl €34.18');
});

test('Back goes back', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Back'));
  expect(mockBack).toHaveBeenCalled();
});

test('an unknown receipt shows the not-found state; its button goes to Transactions', async () => {
  useSession.setState({ lang: 'en', demo: true, state: null });
  mockUseReceipt.mockReturnValue({ data: null });
  const { getByText } = await render(<ReceiptReview id="999" />);
  expect(getByText('This receipt was not found.')).toBeTruthy();
  await fireEvent.press(getByText('To transactions'));
  expect(mockReplace).toHaveBeenCalledWith('/transactions');
});

// Phase 4: outside demo the review stores what the owner does.
const renderReal = (overrides: Overrides = {}) => renderScreen(overrides, false);

test('outside demo: Confirm stores the receipt, goes home and toasts the link', async () => {
  const { getByText } = await renderReal();
  await fireEvent.press(getByText('Confirm'));
  expect(mockConfirm).toHaveBeenCalledWith(1);
  expect(mockPush).toHaveBeenCalledWith('/');
  expect(useOverlay.getState().toast?.text).toBe('Receipt saved, linked to Lidl €34.18');
});

test('outside demo: an unlinked receipt toasts "Receipt saved"', async () => {
  const { getByText } = await renderReal({ transactionId: null });
  await fireEvent.press(getByText('Confirm'));
  expect(useOverlay.getState().toast?.text).toBe('Receipt saved');
});

test('outside demo: a row opens ItemEdit for that item; + Add item opens a new empty line', async () => {
  const { getByText } = await renderReal();
  await fireEvent.press(getByText('Chicken fillet 600g'));
  expect(useOverlay.getState().sheet?.props).toMatchObject({ itemId: 4, receiptId: 1, name: 'Kipfilet 600g', priceCents: 699 });
  await fireEvent.press(getByText('+ Add item'));
  expect(mockAdd).toHaveBeenCalledWith(1);
  expect(useOverlay.getState().sheet?.props).toMatchObject({ itemId: 99, receiptId: 1, name: '', priceCents: 0 });
});

test('a receipt typed in by hand has no merchant yet: the header says Receipt', async () => {
  const { getByText } = await renderReal({ merchant: '', store: null, items: [], totalCents: 0, transactionId: null });
  expect(getByText('Receipt')).toBeTruthy();
});

// §5.35 / §12 item 17: the store title opens Sheet/ReceiptStore for that receipt.
test('outside demo the store title opens the store sheet for this receipt; a hand-typed one starts empty', async () => {
  const { getByText } = await renderReal({ merchant: '', store: null, items: [], totalCents: 0, transactionId: null });
  await fireEvent.press(getByText('Receipt'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'receipt-store', props: expect.objectContaining({ merchant: '', store: null }) }));
  expect((useOverlay.getState().sheet!.props as { receiptId: number }).receiptId).toEqual(expect.any(Number));
});
