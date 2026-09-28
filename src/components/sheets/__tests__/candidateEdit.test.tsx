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

// §5.10 / §12 item 17: "Wijzig" picks among the fixed-cost categories and comes back with the edits kept.
test('Wijzig picks a fixed-cost category and returns to the candidate with its edits; Confirm stores it', async () => {
  const { getByDisplayValue, getByText } = await renderSheet(row);
  await fireEvent.changeText(getByDisplayValue('Ziggo'), 'Ziggo Internet');
  await act(async () => { fireEvent.press(getByText('Change')); });
  const pick = useOverlay.getState().sheet!;
  expect(pick.id).toBe('category-pick');
  expect(pick.props).toEqual(expect.objectContaining({ group: 'fixed', selectedKey: 'internet-tv' }));
  const onSelect = pick.props!.onSelect as (key: string, id: number, label: string) => void;
  await act(async () => onSelect('verzekeringen', 12, 'Verzekeringen'));
  const back = useOverlay.getState().sheet!;
  expect(back.id).toBe('candidate');
  expect(back.props).toEqual(expect.objectContaining({ kind: 'commitment', id: 4, name: 'Ziggo Internet', categoryKey: 'verzekeringen', categoryLabel: 'Verzekeringen', categoryId: 12 }));
  const again = await renderSheet(back.props!);
  expect(again.getByText('Insurance')).toBeTruthy();
  await act(async () => { fireEvent.press(again.getByText('Confirm')); });
  expect(mockConfirm).toHaveBeenLastCalledWith({ kind: 'commitment', id: 4, patch: expect.objectContaining({ label: 'Ziggo Internet', categoryId: 12 }) });
});

test('dismissing the picker returns to the candidate unchanged, edits kept', async () => {
  const { getByDisplayValue, getByText } = await renderSheet(row);
  await fireEvent.changeText(getByDisplayValue('Ziggo'), 'Ziggo 2');
  await act(async () => { fireEvent.press(getByText('Change')); });
  const onDismiss = useOverlay.getState().sheet!.props!.onDismiss as () => void;
  await act(async () => onDismiss());
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'candidate', props: expect.objectContaining({ name: 'Ziggo 2', categoryKey: 'internet-tv' }) }));
});

// English first (Task 5 follow-up): the day field reads Arabic-Indic and Persian digits (src/lib/parseDay.ts).
test.each([['ar', '١٥'], ['ar', '۱۵'], ['en', '15']] as const)('in %s typing the day "%s" stores 15', async (lang, typed) => {
  const { t } = require('@/i18n') as typeof import('@/i18n');
  useSession.setState({ lang });
  const { getByLabelText, getByText } = await renderSheet(row);
  await fireEvent.changeText(getByLabelText(t('day', lang)), typed);
  await act(async () => { fireEvent.press(getByText(t('confirm', lang))); });
  expect(mockConfirm).toHaveBeenCalledWith({ kind: 'commitment', id: 4, patch: expect.objectContaining({ day: 15 }) });
});

test('in Arabic the seeded day (Arabic-Indic digits) is kept when not edited', async () => {
  const { t } = require('@/i18n') as typeof import('@/i18n');
  useSession.setState({ lang: 'ar', digits: 'auto' });
  const { getByText } = await renderSheet({ ...row, day: 23 });
  await act(async () => { fireEvent.press(getByText(t('confirm', 'ar'))); });
  expect(mockConfirm).toHaveBeenCalledWith({ kind: 'commitment', id: 4, patch: expect.objectContaining({ day: 23 }) });
});
