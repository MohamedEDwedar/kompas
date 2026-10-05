import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { CandidateEdit } from '../CandidateEdit';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockSave = jest.fn(async (_v: unknown) => undefined);
const mockDelete = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useSaveCommitment: () => ({ mutateAsync: mockSave }),
  useDeleteCommitment: () => ({ mutateAsync: mockDelete }),
}));

const renderSheet = (props: Record<string, unknown>) =>
  render(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><CandidateEdit {...props} /></Sheet>));

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'candidate' }, dialog: null, toast: null });
  mockSave.mockClear(); mockDelete.mockClear();
});
afterEach(() => jest.useRealTimers());

const row = { id: 4, name: 'Ziggo', amountCents: 5200, cadence: 'monthly', day: 10, month: null, categoryLabel: 'Internet & tv', categoryKey: 'internet-tv', seen: [{ date: '2026-09-10', cents: 5200 }, { date: '2026-08-10', cents: 5200 }] };

test('Save stores the edited name, amount, cadence and day for that row', async () => {
  const { getByDisplayValue, getByText } = await renderSheet(row);
  await fireEvent.changeText(getByDisplayValue('Ziggo'), 'Internet');
  await fireEvent.press(getByText('Quarterly'));
  await fireEvent.changeText(getByDisplayValue(/^10/), '12');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 4, label: 'Internet', amountCents: 5200, cadence: 'quarterly', dueDay: 12, categoryKey: 'internet-tv' }));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Saved');
});

test('there is no Confirm or Dismiss any more: Save and Delete', async () => {
  const { getByText, queryByText } = await renderSheet(row);
  expect(queryByText('Confirm')).toBeNull();
  expect(queryByText('Dismiss')).toBeNull();
  expect(getByText('Save')).toBeTruthy();
  expect(getByText('Delete')).toBeTruthy();
});

test('Delete asks first with Cancel as the safe default; confirming deletes the row, closes the sheet and toasts', async () => {
  const { getByText } = await renderSheet(row);
  await act(async () => { fireEvent.press(getByText('Delete')); });
  const d = useOverlay.getState().dialog!;
  expect(d.id).toBe('delete-fixed');
  const p = d.props as { title: string; actions: { label: string; autofocus?: boolean; onPress: () => void }[] };
  expect(p.title).toBe('Delete this fixed cost?');
  expect(p.actions[0]).toMatchObject({ label: 'Cancel', autofocus: true });
  await act(async () => p.actions[0].onPress());
  expect(mockDelete).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(getByText('Delete')); });
  const p2 = useOverlay.getState().dialog!.props as typeof p;
  await act(async () => p2.actions[1].onPress());
  expect(mockDelete).toHaveBeenCalledWith(4);
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Fixed cost deleted');
});

test('a new fixed cost (no row): empty fields, no Delete; Save asks for an amount first', async () => {
  const { getByText, queryByText } = await renderSheet({});
  expect(queryByText('Delete')).toBeNull();
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSave).not.toHaveBeenCalled();
  expect(getByText('Enter an amount.')).toBeTruthy();
});

test('the seen list shows real dates as days', async () => {
  const { getByText } = await renderSheet(row);
  expect(getByText('10 Sep')).toBeTruthy();
  expect(getByText('10 Aug')).toBeTruthy();
});

// Wijzig picks among the fixed-cost categories and comes back with the edits kept.
test('Wijzig picks a fixed-cost category and returns to the sheet with its edits; Save stores it', async () => {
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
  expect(back.props).toEqual(expect.objectContaining({ id: 4, name: 'Ziggo Internet', categoryKey: 'verzekeringen', categoryLabel: 'Verzekeringen', categoryId: 12 }));
  const again = await renderSheet(back.props!);
  expect(again.getAllByText('Insurance')).toHaveLength(2); // the category chip and the contract section's Insurance type chip
  await act(async () => { fireEvent.press(again.getByText('Save')); });
  expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 4, label: 'Ziggo Internet', categoryId: 12 }));
});

test('dismissing the picker returns to the sheet unchanged, edits kept', async () => {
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
  await act(async () => { fireEvent.press(getByText(t('save', lang))); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 4, dueDay: 15 }));
});

test('in Arabic the seeded day (Arabic-Indic digits) is kept when not edited', async () => {
  const { t } = require('@/i18n') as typeof import('@/i18n');
  useSession.setState({ lang: 'ar', digits: 'auto' });
  const { getByText } = await renderSheet({ ...row, day: 23 });
  await act(async () => { fireEvent.press(getByText(t('save', 'ar'))); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 4, dueDay: 23 }));
});

// A quarterly or yearly cost is due in one month: the sheet asks for it (prototype sh-candidate).
test('a new yearly fixed cost saves the month that was picked', async () => {
  const { getByText, queryByText, getByLabelText } = await renderSheet({});
  expect(queryByText('Mar')).toBeNull(); // monthly: no month field
  await fireEvent.press(getByText('Yearly'));
  await fireEvent.press(getByText('Mar'));
  await fireEvent.changeText(getByLabelText('Name'), 'Insurance');
  await fireEvent.changeText(getByLabelText('Amount'), '120');
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ cadence: 'yearly', dueMonth: 3 }));
});

test('a detected yearly row keeps its month when saved and shows it picked', async () => {
  const { getByText } = await renderSheet({ ...row, cadence: 'yearly', month: 3 });
  await act(async () => { fireEvent.press(getByText('Save')); });
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ cadence: 'yearly', dueMonth: 3 }));
});
