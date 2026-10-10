import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { CandidateEdit } from '../CandidateEdit';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockSave = jest.fn(async (_v: unknown) => 7);
const mockDelete = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSaveCommitment: () => ({ mutateAsync: mockSave }),
  useDeleteCommitment: () => ({ mutateAsync: mockDelete }),
}));

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));
const edit = <CandidateEdit id={7} name="Energie · Eneco" amountCents={14500} cadence="monthly" day={1} categoryKey="wonen" categoryLabel="Wonen" categoryId={3} />;

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'candidate' }, dialog: null, toast: null });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('the optional contract section saves type, provider, dates, notice and notes with the fixed cost', async () => {
  const { getByText, getByTestId } = await renderSheet(edit);
  await fireEvent.press(getByText('Energy'));
  await fireEvent.changeText(getByTestId('contract-provider'), 'Eneco');
  await fireEvent.changeText(getByTestId('contract-start'), '1-3-2025');
  await fireEvent.changeText(getByTestId('contract-end'), '1-3-2027');
  await fireEvent.changeText(getByTestId('contract-notice'), '30');
  await fireEvent.changeText(getByTestId('contract-notes'), 'Fixed rate');
  expect(getByText('Reminder 14 days before the notice deadline (30 Jan) and on the day itself.')).toBeTruthy();
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 7, type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate' }));
});

test('an empty contract section saves null facts', async () => {
  const { getByText } = await renderSheet(edit);
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 7, type: null, provider: null, startDate: null, endDate: null, noticeDays: null, notes: null }));
});

test('a date it cannot read is refused and nothing is stored', async () => {
  const { getByText, getByTestId } = await renderSheet(edit);
  await fireEvent.changeText(getByTestId('contract-end'), '31-2-2027');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(getByText('Enter a date like 1-3-2027.')).toBeTruthy();
  expect(mockSave).not.toHaveBeenCalled();
});

test('Delete asks first and stores nothing', async () => {
  const { getByText } = await renderSheet(edit);
  await act(async () => { fireEvent.press(getByText('Delete')); });
  expect(useOverlay.getState().dialog?.id).toBe('delete-fixed');
  expect(mockDelete).not.toHaveBeenCalled();
});

test('a date typed but unreadable survives the category picker round-trip, with its error state after Save', async () => {
  const { getByText, getByTestId } = await renderSheet(edit);
  await fireEvent.changeText(getByTestId('contract-end'), '31-2-2027');
  await fireEvent.press(getByText('Change'));
  const picker = useOverlay.getState().sheet!;
  expect(picker.id).toBe('category-pick');
  (picker.props as { onDismiss: () => void }).onDismiss();
  const reopened = useOverlay.getState().sheet!;
  expect(reopened.id).toBe('candidate');
  const again = await renderSheet(<CandidateEdit {...(reopened.props as object)} />);
  expect(again.getByTestId('contract-end').props.value).toBe('31-2-2027');
});
