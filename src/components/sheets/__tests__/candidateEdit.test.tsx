import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { CandidateEdit } from '../CandidateEdit';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockConfirm = jest.fn(async (_v: unknown) => undefined);
const mockDismiss = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useConfirmCandidate: () => ({ mutateAsync: mockConfirm }),
  useDismissCandidate: () => ({ mutateAsync: mockDismiss }),
}));

const renderSheet = (props: Record<string, unknown>) =>
  render(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><CandidateEdit {...props} /></Sheet>));

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'candidate' }, toast: null });
  mockConfirm.mockClear(); mockDismiss.mockClear();
});
afterEach(() => jest.useRealTimers());

const row = { kind: 'commitment', id: 4, name: 'Ziggo', amountCents: 5200, cadence: 'monthly', day: 10, categoryLabel: 'Internet & tv', categoryKey: 'internet-tv', seen: [{ date: '2026-09-10', cents: 5200 }, { date: '2026-08-10', cents: 5200 }] };

test('Confirm stores the edited name, amount, cadence and day for that row', async () => {
  const { getByDisplayValue, getByText } = await renderSheet(row);
  await fireEvent.changeText(getByDisplayValue('Ziggo'), 'Internet');
  await fireEvent.press(getByText('Quarterly'));
  await fireEvent.changeText(getByDisplayValue(/^10/), '12');
  await act(async () => { fireEvent.press(getByText('Confirm')); });
  expect(mockConfirm).toHaveBeenCalledWith({ kind: 'commitment', id: 4, patch: { label: 'Internet', amountCents: 5200, cadence: 'quarterly', day: 12 } });
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Confirmed');
});

test('Dismiss forgets the row', async () => {
  const { getByText } = await renderSheet(row);
  await act(async () => { fireEvent.press(getByText('Dismiss')); });
  expect(mockDismiss).toHaveBeenCalledWith({ kind: 'commitment', id: 4 });
  expect(useOverlay.getState().toast?.text).toBe('Dismissed');
});

test('the seen list shows real dates as days', async () => {
  const { getByText } = await renderSheet(row);
  expect(getByText('10 Sep')).toBeTruthy();
  expect(getByText('10 Aug')).toBeTruthy();
});

test('editing a confirmed fixed cost saves under "Save" and "Cancel" never forgets it', async () => {
  const { getByText, queryByText } = await renderSheet({ ...row, confirmed: true });
  expect(queryByText('Dismiss')).toBeNull();
  await act(async () => { fireEvent.press(getByText('Cancel')); });
  expect(mockDismiss).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({ kind: 'commitment', id: 4 }));
  expect(useOverlay.getState().toast?.text).toBe('Saved');
});
