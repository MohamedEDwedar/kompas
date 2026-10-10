import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { LiabilityEdit } from '../LiabilityEdit';
import { LiabilityAdd } from '../LiabilityAdd';
import { PurchaseEdit } from '../PurchaseEdit';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockSet = jest.fn(async (_v: unknown) => undefined);
const mockClear = jest.fn(async (_id: number) => undefined);
const mockAddL = jest.fn(async (_v: unknown) => 3);
const mockDelL = jest.fn(async (_id: number) => undefined);
const mockUpdP = jest.fn(async (_v: unknown) => undefined);
const mockDelP = jest.fn(async (_id: number) => undefined);
jest.mock('@/hooks/useLiabilityWrites', () => ({
  useSetBalance: () => ({ mutateAsync: mockSet }), useClearBalance: () => ({ mutateAsync: mockClear }), useAddLiability: () => ({ mutateAsync: mockAddL }),
  useDeleteLiability: () => ({ mutateAsync: mockDelL }), useUpdatePurchase: () => ({ mutateAsync: mockUpdP }), useDeletePurchase: () => ({ mutateAsync: mockDelP }), useAddPurchase: () => ({ mutateAsync: jest.fn() }),
}));

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'liability' }, dialog: null, toast: null });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('an unknown balance is saved only when the owner types one; left empty it keeps the balance unknown', async () => {
  const { getByText } = await renderSheet(<LiabilityEdit liabilityId={2} label="Riverty" currentBalanceCents={0} balanceSource="unknown" instalmentCents={5000} dueDay={8} firstPaymentDate="2026-09-02" />);
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSet).toHaveBeenCalledWith({ liabilityId: 2, cents: null, instalmentCents: 5000, dueDay: 8 });
});

test('an owner balance can be given back to the calculation', async () => {
  const { getByText } = await renderSheet(<LiabilityEdit liabilityId={2} label="Riverty" currentBalanceCents={25000} balanceSource="owner" instalmentCents={5000} dueDay={8} firstPaymentDate={null} />);
  await act(async () => { fireEvent.press(getByText('Use the calculated balance')); });
  expect(mockClear).toHaveBeenCalledWith(2);
});

test('the "Use the calculated balance" button only shows for a balance the owner typed', async () => {
  const { queryByText } = await renderSheet(<LiabilityEdit liabilityId={2} label="Riverty" currentBalanceCents={25000} balanceSource="derived" instalmentCents={null} dueDay={null} firstPaymentDate={null} />);
  expect(queryByText('Use the calculated balance')).toBeNull();
});

test("Delete provider asks first; the dialog's Delete removes it", async () => {
  const { getByText } = await renderSheet(<LiabilityEdit liabilityId={2} label="Riverty" currentBalanceCents={0} balanceSource="unknown" instalmentCents={null} dueDay={null} firstPaymentDate={null} />);
  await act(async () => { fireEvent.press(getByText('Delete provider')); });
  const d = useOverlay.getState().dialog!;
  expect(d.id).toBe('delete-liability');
  expect(mockDelL).not.toHaveBeenCalled();
  await act(async () => { await (d.props!.actions as { label: string; onPress: () => void | Promise<void> }[]).find((a) => a.label === 'Delete')!.onPress(); });
  expect(mockDelL).toHaveBeenCalledWith(2);
});

test('Add provider needs a name; a balance is optional', async () => {
  const { getByText, getByTestId } = await renderSheet(<LiabilityAdd />);
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(getByText('Enter a provider.')).toBeTruthy();
  expect(mockAddL).not.toHaveBeenCalled();
  await fireEvent.changeText(getByTestId('liability-add-name'), 'Riverty');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockAddL).toHaveBeenCalledWith({ label: 'Riverty', balanceCents: null, instalmentCents: null, dueDay: null });
});

test('editing a purchase saves its shop, amount, plan and category; Remove from Outstanding asks first', async () => {
  const { getByText, getByTestId } = await renderSheet(<PurchaseEdit liabilityPurchaseId={9} merchant="Coolblue" amountCents={20000} plan="in_3" categoryKey="overig" />);
  await fireEvent.changeText(getByTestId('purchase-edit-shop'), 'Coolblue.nl');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockUpdP).toHaveBeenCalledWith({ id: 9, merchant: 'Coolblue.nl', amountCents: 20000, plan: 'in_3', categoryKey: 'overig' });
  await act(async () => { fireEvent.press(getByText('Remove from Outstanding')); });
  expect(useOverlay.getState().dialog?.id).toBe('delete-purchase');
  // dlg-delete-purchase in the prototype: its exact words
  expect(useOverlay.getState().dialog?.props).toMatchObject({ title: 'Remove from Outstanding?', body: 'It is removed from what you owe. The receipt stays.', actions: [expect.objectContaining({ label: 'Cancel' }), expect.objectContaining({ label: 'Remove' })] });
  expect(mockDelP).not.toHaveBeenCalled();
});

// Decision 7.3: a pay-later purchase counts through its instalments only; the old "counts fully as spend" note is gone.
test('PurchaseEdit says only the instalments count in left to spend', async () => {
  const { getByText, queryByText } = await renderSheet(<PurchaseEdit liabilityPurchaseId={9} merchant="Coolblue" amountCents={20000} plan="in_3" categoryKey="overig" />);
  expect(getByText('Only the instalments count in what is left to spend.')).toBeTruthy();
  expect(queryByText(/Counts fully/)).toBeNull();
});
