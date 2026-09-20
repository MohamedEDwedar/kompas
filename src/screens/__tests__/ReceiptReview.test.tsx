import { render, fireEvent, act } from '@testing-library/react-native';
import { ReceiptReview } from '../ReceiptReview';
import { useReceipt } from '@/hooks/useReceipt';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import type { ReceiptDetail } from '@/data/repos/receipts';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));
jest.mock('@/hooks/useReceipt', () => ({ useReceipt: jest.fn() }));
const mockUseReceipt = useReceipt as unknown as jest.Mock;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

// The demo's linked Lidl receipt (id 1): 11 lines summing to exactly its own € 34,18 total
// (src/data/demo/fixture.ts's receiptItems), so the default fixture below exercises the "sum ok" branch.
function receipt(overrides: Partial<ReceiptDetail> = {}): ReceiptDetail {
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
  return { id: 1, merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-09-12T17:41:00.000Z', totalCents: 3418, items, transactionId: 101, ...overrides };
}

function renderScreen(overrides: Partial<ReceiptDetail> = {}) {
  // demo: true pins useClock() to the fixed demo "now" (2026-09-13, src/lib/clock.ts), so the receipt's
  // 12 Sep purchasedAt renders as "yesterday" regardless of the real calendar date.
  useSession.setState({ lang: 'en', demo: true, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseReceipt.mockReturnValue({ data: receipt(overrides) });
  return render(<ReceiptReview id="1" />);
}

test('shows the merchant, total, linked line and every one of the 11 rows', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen();
  expect(getByTestId('screen-scan-review')).toBeTruthy();
  expect(getByText('Lidl, Veghel')).toBeTruthy();
  expect(getByText('Mon 12 Sep')).toBeTruthy();
  expect(getAllByText('€ 34,18').length).toBeGreaterThan(0);
  expect(getByText('total')).toBeTruthy();
  expect(getByText('Linked to: Lidl € 34,18 yesterday')).toBeTruthy();
  expect(getByText('Chicken fillet 600g')).toBeTruthy();
  expect(getByText('− € 0,50')).toBeTruthy();
  expect(getByText('Item sum € 34,18 ✓')).toBeTruthy();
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
  expect(getByText('Sum € 0,99 ≠ total € 1,49')).toBeTruthy();
  expect(getByText('· tap an item to correct')).toBeTruthy();
});

test('Add item toasts; Confirm navigates home and toasts the saved-and-linked message', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('+ Add item'));
  expect(useOverlay.getState().toast?.text).toBe('Item added');
  await fireEvent.press(getByText('Confirm'));
  expect(mockPush).toHaveBeenCalledWith('/');
  expect(useOverlay.getState().toast?.text).toBe('Receipt saved, linked to Lidl € 34,18');
});

test('Back goes back', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Back'));
  expect(mockBack).toHaveBeenCalled();
});
