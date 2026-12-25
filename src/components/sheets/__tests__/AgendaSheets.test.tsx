import type { ReactNode } from 'react';
import { Linking } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { AgendaItem, fromTask, toTaskFields, type AgendaForm } from '../AgendaItem';
import { AgendaDetail } from '../AgendaDetail';
import { OverlayHost } from '../../OverlayHost';
import { useOverlay, sheetIdFromPrototype, sheetPropsFromPrototype } from '@/state/overlay';
import { useSession } from '@/state/session';
import type { AgendaTask } from '@/engine/agenda';

// Clarity C4 Task 10: the item sheet (new and edit) and the detail sheet, with the mail triage the old Task sheet had.
const mockDb = { tag: 'db' };
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockSetFeedback = jest.fn(async (..._a: unknown[]) => undefined);
const mockSetStatus = jest.fn(async (..._a: unknown[]) => undefined);
const mockUpdate = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@/data/repos/tasks', () => ({
  ...jest.requireActual('@/data/repos/tasks'),
  setTaskStatus: (...a: unknown[]) => mockSetStatus(...a),
  setTaskFeedback: (...a: unknown[]) => mockSetFeedback(...a),
  updateTask: (...a: unknown[]) => mockUpdate(...a),
  getTask: async () => ({ id: 7, needsCheck: 1 }), // asked because the mail was read with low confidence
}));
jest.mock('@/services/alerts/tasks', () => ({ dropTaskAlerts: jest.fn(async () => undefined) }));
jest.mock('@/services/notifications/Scheduler', () => ({ requestReschedule: jest.fn() }));

const mockItem = jest.fn<AgendaTask | null | undefined, [number | undefined]>();
const mockMailUrl = jest.fn<string | null, [number | undefined, boolean]>(() => null);
const mockSave = jest.fn(async (..._a: unknown[]) => 1);
const mockRemove = jest.fn(async (..._a: unknown[]) => undefined);
const mockSetDone = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@/hooks/useAgenda', () => ({
  useAgendaItem: (id: number | undefined) => mockItem(id),
  useAgendaMailUrl: (id: number | undefined, on: boolean) => mockMailUrl(id, on),
  useAgendaWrites: () => ({ save: mockSave, remove: mockRemove, setDone: mockSetDone }),
}));

const form = (o: Partial<AgendaForm> = {}): AgendaForm => ({ kind: 'appointment', title: ' Dentist ', date: '2026-10-08', time: '10:30', place: '', alert: null, notes: '', ...o });
const row = (o: Partial<AgendaTask> = {}): AgendaTask => ({
  id: 3, source: 'manual', kind: 'action', title: 'Call', startsAt: null, endsAt: null, dueAt: '2026-10-08', dueTime: '17:00', place: null, notes: 'n',
  alertMode: '15m', status: 'open', urgency: 0, sender: '', ...o,
});
const mail = (o: Partial<AgendaTask> = {}) => row({ id: 7, source: 'mail', kind: 'appointment', title: 'Controle tandarts', startsAt: '2026-10-06T10:30', endsAt: '2026-10-06T11:00', dueAt: null, dueTime: null, place: 'Praktijk', sender: 'praktijk@tandarts.nl', alertMode: null, notes: 'Neem je zorgpas mee.', ...o });

describe('form to row', () => {
  test('an appointment with a time becomes startsAt; without a time it is known by its day', () => {
    expect(toTaskFields(form())).toEqual({ kind: 'appointment', title: 'Dentist', startsAt: '2026-10-08T10:30', endsAt: null, dueAt: null, dueTime: null, place: null, notes: null, alertMode: null });
    expect(toTaskFields(form({ time: '' }))).toMatchObject({ startsAt: null, dueAt: '2026-10-08', dueTime: null });
  });
  test('a reminder is an action with a day and an optional time', () => {
    expect(toTaskFields(form({ kind: 'reminder', time: '17:00', place: 'Bank', notes: 'card' }))).toEqual({ kind: 'action', title: 'Dentist', startsAt: null, endsAt: null, dueAt: '2026-10-08', dueTime: '17:00', place: 'Bank', notes: 'card', alertMode: null });
  });
  test('an invalid time is ignored rather than stored; one-digit hours and Arabic digits are read', () => {
    expect(toTaskFields(form({ time: '25:99' }))).toMatchObject({ startsAt: null, dueAt: '2026-10-08' });
    expect(toTaskFields(form({ time: '9:05' }))).toMatchObject({ startsAt: '2026-10-08T09:05' });
    expect(toTaskFields(form({ date: '٨-١٠-٢٠٢٦', time: '١٠:٣٠' }))).toMatchObject({ startsAt: '2026-10-08T10:30' });
  });
  test('the date reads the forms parseEndDate reads', () => {
    for (const d of ['8-10-2026', '8 okt 2026', '2026-10-08']) expect(toTaskFields(form({ date: d, time: '' })).dueAt).toBe('2026-10-08');
    expect(toTaskFields(form({ date: 'soon', time: '' })).dueAt).toBeNull();
  });
  test('an edit keeps the mail appointment\'s end while it stays timed on the same day, and drops it otherwise', () => {
    const end = '2026-10-06T11:00';
    expect(toTaskFields(form({ date: '6-10-2026', time: '10:45' }), end).endsAt).toBe(end);
    expect(toTaskFields(form({ date: '7-10-2026', time: '10:45' }), end).endsAt).toBeNull();
    expect(toTaskFields(form({ date: '6-10-2026', time: '' }), end).endsAt).toBeNull();
  });
  test('an edit drops the end unless it is still later than the new start on the same day', () => {
    const end = '2026-10-06T11:00';
    expect(toTaskFields(form({ date: '6-10-2026', time: '18:00' }), end).endsAt).toBeNull();
    expect(toTaskFields(form({ date: '6-10-2026', time: '11:00' }), end).endsAt).toBeNull();
    expect(toTaskFields(form({ date: '6-10-2026', time: '10:59' }), end).endsAt).toBe(end);
  });
  test('an undated reminder stores no day, no time and no alert', () => {
    expect(toTaskFields(form({ kind: 'reminder', date: '', time: '17:00', alert: '15m' }))).toMatchObject({ kind: 'action', dueAt: null, dueTime: null, startsAt: null, alertMode: 'none' });
  });
  test('fromTask is the inverse for the editable fields (the date as it is typed)', () => {
    expect(fromTask(row())).toEqual({ kind: 'reminder', title: 'Call', date: '8-10-2026', time: '17:00', place: '', alert: '15m', notes: 'n' });
    expect(toTaskFields(fromTask(row()))).toMatchObject({ kind: 'action', dueAt: '2026-10-08', dueTime: '17:00', alertMode: '15m' });
  });
});

// A filter chip says whether it is pressed on the button that wraps its label.
type N = { props: { accessibilityState?: { selected?: boolean } }; parent: N | null };
function pressed(r: { getByText: (s: string) => unknown }, label: string): boolean {
  for (let n = r.getByText(label) as N | null; n; n = n.parent) if (n.props.accessibilityState) return !!n.props.accessibilityState.selected;
  throw new Error(`no chip ${label}`);
}

let client: QueryClient;
const wrap = (node: ReactNode) => <QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)}</QueryClientProvider>;
function renderSheet(node: ReactNode) { return render(wrap(node)); }

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'agenda-item' }, dialog: null, toast: null });
  jest.clearAllMocks();
  mockItem.mockReturnValue(undefined);
  mockMailUrl.mockReturnValue(null);
});
afterAll(() => useSession.setState({ lang: 'en' }));

describe('AgendaItem', () => {
  test.each([['appointment', 'New appointment'], ['reminder', 'New reminder']] as const)('a new %s carries its own title', async (kind, title) => {
    const r = await renderSheet(<AgendaItem kind={kind} />);
    expect(r.getByText(title)).toBeTruthy();
  });

  test('Save with an empty title shows the error and writes nothing', async () => {
    const r = await renderSheet(<AgendaItem />);
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(r.getByText('Enter a name.')).toBeTruthy();
    expect(mockSave).not.toHaveBeenCalled();
  });

  test('Save without a date asks for one', async () => {
    const r = await renderSheet(<AgendaItem />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Title'), 'Dentist'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(r.getByText('Pick a date')).toBeTruthy();
    expect(mockSave).not.toHaveBeenCalled();
  });

  test('an undated reminder with a time asks for the date; without a time it saves', async () => {
    const r = await renderSheet(<AgendaItem kind="reminder" />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Title'), 'Paspoort'); });
    await act(async () => { fireEvent.changeText(r.getByLabelText('Time (optional)'), '10:30'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(r.getByText('Pick a date')).toBeTruthy();
    expect(mockSave).not.toHaveBeenCalled();
    await act(async () => { fireEvent.changeText(r.getByLabelText('Time (optional)'), ''); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ dueAt: null, dueTime: null }));
  });

  test('typing a time keeps the chosen alert at every keystroke; clearing the time falls back to "at"', async () => {
    mockItem.mockReturnValue(row({ dueTime: '10:30', alertMode: '1h' }));
    const r = await renderSheet(<AgendaItem id={3} />);
    for (const v of ['1', '11', '11:', '11:0', '11:00']) {
      await act(async () => { fireEvent.changeText(r.getByLabelText('Time (optional)'), v); });
    }
    expect(pressed(r, '1 hour before')).toBe(true);
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3, dueTime: '11:00', alertMode: '1h' }));
  });

  test('clearing the time of an edit with a 1-hour alert shows and saves "at"', async () => {
    mockItem.mockReturnValue(row({ dueTime: '10:30', alertMode: '1h' }));
    const r = await renderSheet(<AgendaItem id={3} />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Time (optional)'), ''); });
    expect(pressed(r, 'On the day, 9:00')).toBe(true);
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ dueTime: null, alertMode: 'at' }));
  });

  test('a reminder may be saved without a date; an unreadable date still asks', async () => {
    const r = await renderSheet(<AgendaItem kind="reminder" />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Title'), 'Paspoort'); });
    await act(async () => { fireEvent.changeText(r.getByLabelText('Date'), 'soon'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(r.getByText('Pick a date')).toBeTruthy();
    expect(mockSave).not.toHaveBeenCalled();
    await act(async () => { fireEvent.changeText(r.getByLabelText('Date'), ''); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ kind: 'action', title: 'Paspoort', dueAt: null, dueTime: null, alertMode: 'none' }));
  });

  test('editing an undated mail action saves its new title', async () => {
    mockItem.mockReturnValue(row({ id: 9, source: 'mail', dueAt: null, dueTime: null, alertMode: null, title: 'Paspoort verlengen' }));
    const r = await renderSheet(<AgendaItem id={9} />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Title'), 'Paspoort verlengen nu'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 9, title: 'Paspoort verlengen nu', dueAt: null }));
  });

  test('saving closes the sheet and shows the "Saved" toast', async () => {
    const r = await renderSheet(<AgendaItem kind="reminder" />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Title'), 'Call bank'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(useOverlay.getState().toast).toMatchObject({ text: 'Saved' });
  });

  test('a reminder saves as an action and closes', async () => {
    const r = await renderSheet(<AgendaItem kind="reminder" />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Title'), 'Call bank'); });
    await act(async () => { fireEvent.changeText(r.getByLabelText('Date'), '8-10-2026'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ kind: 'action', title: 'Call bank', dueAt: '2026-10-08' }));
    expect(useOverlay.getState().sheet).toBeNull();
  });

  test('a new item without a time offers three alerts, with "On the day, 9:00" pressed; a time adds the other two', async () => {
    const r = await renderSheet(<AgendaItem />);
    for (const l of ['No alert', 'On the day, 9:00', '1 day before']) expect(r.getByText(l)).toBeTruthy();
    expect(r.queryByText('1 hour before')).toBeNull();
    expect(pressed(r, 'On the day, 9:00')).toBe(true);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Time (optional)'), '10:30'); });
    for (const l of ['No alert', 'At time', '15 min before', '1 hour before', '1 day before']) expect(r.getByText(l)).toBeTruthy();
    expect(pressed(r, '1 hour before')).toBe(true);
  });

  test('editing a mail item shows its fields, the line that the edit wins, and no alert pressed; saving keeps the end', async () => {
    mockItem.mockReturnValue(mail());
    const r = await renderSheet(<AgendaItem id={7} />);
    expect(r.getByText('Edit appointment')).toBeTruthy();
    expect(r.getByDisplayValue('Controle tandarts')).toBeTruthy();
    expect(r.getByDisplayValue('6-10-2026')).toBeTruthy();
    expect(r.getByDisplayValue('Neem je zorgpas mee.')).toBeTruthy(); // the Notes field holds the item's note
    expect(r.getByText('Your changes win over later emails.')).toBeTruthy();
    for (const l of ['No alert', 'At time', '15 min before', '1 hour before', '1 day before']) expect(pressed(r, l)).toBe(false);
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 7, startsAt: '2026-10-06T10:30', endsAt: '2026-10-06T11:00', alertMode: null }));
  });

  test('an edit shows nothing until the item has loaded, then holds its values and saving keeps them', async () => {
    const r = await renderSheet(<AgendaItem id={7} />);
    expect(r.queryByText('Edit appointment')).toBeNull();
    expect(r.queryByText('Save')).toBeNull();
    mockItem.mockReturnValue(mail({ alertMode: '15m' }));
    await act(async () => { r.rerender(wrap(<AgendaItem id={7} />)); });
    expect(r.getByDisplayValue('Praktijk')).toBeTruthy();
    expect(r.getByDisplayValue('10:30')).toBeTruthy();
    expect(r.getByDisplayValue('Neem je zorgpas mee.')).toBeTruthy();
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ id: 7, place: 'Praktijk', notes: 'Neem je zorgpas mee.', startsAt: '2026-10-06T10:30', alertMode: '15m' }));
  });

  test('an invalid time shows an error and saves nothing', async () => {
    mockItem.mockReturnValue(mail());
    const r = await renderSheet(<AgendaItem id={7} />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Time (optional)'), '25:99'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(r.getByText('Enter a time like 10:30.')).toBeTruthy();
    expect(mockSave).not.toHaveBeenCalled();
  });

  test('clearing the time under "15 min before" resets the alert to the all-day default', async () => {
    mockItem.mockReturnValue(mail({ alertMode: '15m' }));
    const r = await renderSheet(<AgendaItem id={7} />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Time (optional)'), ''); });
    expect(pressed(r, 'On the day, 9:00')).toBe(true);
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ alertMode: 'at', startsAt: null, dueAt: '2026-10-06' }));
  });

  test('a second tap on Save while it runs does not save twice', async () => {
    let done!: () => void;
    mockSave.mockImplementationOnce(() => new Promise<number>((res) => { done = () => res(1); }));
    mockItem.mockReturnValue(row());
    const r = await renderSheet(<AgendaItem id={3} />);
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).toHaveBeenCalledTimes(1);
    await act(async () => { done(); });
  });

  test('a typed item has no "your changes win" line; its edit shows the alert it really gets', async () => {
    mockItem.mockReturnValue(row({ source: 'manual', alertMode: null }));
    const r = await renderSheet(<AgendaItem id={3} />);
    expect(r.getByText('Edit reminder')).toBeTruthy();
    expect(r.queryByText('Your changes win over later emails.')).toBeNull();
    expect(pressed(r, '1 hour before')).toBe(true);
  });

  test('a failed save toasts and keeps the sheet open', async () => {
    mockSave.mockRejectedValueOnce(new Error('x'));
    const r = await renderSheet(<AgendaItem kind="reminder" />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Title'), 'Call'); });
    await act(async () => { fireEvent.changeText(r.getByLabelText('Date'), '8-10-2026'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(useOverlay.getState().sheet).not.toBeNull();
    expect(useOverlay.getState().toast?.text).toBe('Couldn\'t save. Try again.');
  });

  test('the demo writes nothing', async () => {
    useSession.setState({ demo: true });
    const r = await renderSheet(<AgendaItem kind="reminder" />);
    await act(async () => { fireEvent.changeText(r.getByLabelText('Title'), 'Call'); });
    await act(async () => { fireEvent.changeText(r.getByLabelText('Date'), '8-10-2026'); });
    await act(async () => { fireEvent.press(r.getByText('Save')); });
    expect(mockSave).not.toHaveBeenCalled();
    expect(useOverlay.getState().sheet).toBeNull();
  });

  test('Delete in the edit sheet asks first; Cancel has the focus; confirming removes the item and toasts', async () => {
    mockItem.mockReturnValue(mail());
    const r = await renderSheet(<AgendaItem id={7} />);
    await act(async () => { fireEvent.press(r.getByText('Delete')); });
    const d = useOverlay.getState().dialog!;
    expect(d.id).toBe('agenda-delete');
    expect(d.props).toMatchObject({ title: 'Delete this item?', body: 'It will not come back from your mail.' });
    const actions = d.props!.actions as { label: string; autofocus?: boolean; onPress: () => Promise<void> | void }[];
    expect(actions.find((a) => a.autofocus)?.label).toBe('Cancel');
    await act(async () => { await actions.find((a) => a.label === 'Delete')!.onPress(); });
    expect(mockRemove).toHaveBeenCalledWith(7);
    expect(useOverlay.getState().dialog).toBeNull();
    expect(useOverlay.getState().sheet).toBeNull();
    expect(useOverlay.getState().toast?.text).toBe('Item deleted');
  });

  test('a typed item\'s delete dialog has no mail line', async () => {
    mockItem.mockReturnValue(row());
    const r = await renderSheet(<AgendaItem id={3} />);
    await act(async () => { fireEvent.press(r.getByText('Delete')); });
    expect(useOverlay.getState().dialog!.props!.body).toBe('');
  });

  test('Dutch: the labels follow the language', async () => {
    useSession.setState({ lang: 'nl' });
    const r = await renderSheet(<AgendaItem kind="reminder" />);
    expect(r.getByText('Nieuwe herinnering')).toBeTruthy();
    expect(r.getByText('Opslaan')).toBeTruthy();
  });
});

describe('AgendaDetail', () => {
  test('shows the item: title, notes, date and time, place, alert, sender', async () => {
    mockItem.mockReturnValue(mail({ alertMode: '1h' }));
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.getByText('Controle tandarts')).toBeTruthy();
    expect(r.getByText('Neem je zorgpas mee.')).toBeTruthy();
    expect(r.getByText('Praktijk')).toBeTruthy();
    expect(r.getByText('1 hour before 09:30')).toBeTruthy();
    expect(r.getByText('Tandarts')).toBeTruthy();
    expect(r.queryByText('Yes')).toBeNull();
  });

  test('shows the appointment as a time range, and a mail summary when there are no notes', async () => {
    mockItem.mockReturnValue(mail({ notes: null, summary: 'Halfjaarlijkse controle.' }));
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.getByText(/10:30 – 11:00/)).toBeTruthy();
    expect(r.getByText('Halfjaarlijkse controle.')).toBeTruthy();
  });

  test('a mail item with no alert of its own shows the day-before reminder', async () => {
    mockItem.mockReturnValue(mail());
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.getByText('1 day before 18:00')).toBeTruthy();
  });

  test('a done to-do offers "Mark as not done", which re-opens it and closes', async () => {
    mockItem.mockReturnValue(row({ status: 'done' }));
    const r = await renderSheet(<AgendaDetail id={3} />);
    expect(r.queryByText('Done')).toBeNull();
    await act(async () => { fireEvent.press(r.getByText('Mark as not done')); });
    expect(mockSetDone).toHaveBeenCalledWith(3, false);
    expect(useOverlay.getState().sheet).toBeNull();
  });

  test('Done marks an open item done', async () => {
    mockItem.mockReturnValue(row());
    const r = await renderSheet(<AgendaDetail id={3} />);
    await act(async () => { fireEvent.press(r.getByText('Done')); });
    expect(mockSetDone).toHaveBeenCalledWith(3, true);
  });

  test('Edit opens the item sheet on this item', async () => {
    mockItem.mockReturnValue(row());
    const r = await renderSheet(<AgendaDetail id={3} />);
    await act(async () => { fireEvent.press(r.getByText('Edit')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'agenda-item', props: { id: 3 } });
  });

  test('a typed item has no Not relevant and no Open e-mail', async () => {
    mockItem.mockReturnValue(row());
    const r = await renderSheet(<AgendaDetail id={3} />);
    expect(r.queryByText('Not relevant')).toBeNull();
    expect(r.queryByText('Open e-mail')).toBeNull();
  });

  test('Not relevant dismisses a mail item', async () => {
    mockItem.mockReturnValue(mail());
    const r = await renderSheet(<AgendaDetail id={7} />);
    await act(async () => { fireEvent.press(r.getByText('Not relevant')); });
    expect(mockSetStatus).toHaveBeenCalledWith(mockDb, 7, 'dismissed', expect.any(Date));
    expect(useOverlay.getState().sheet).toBeNull();
  });

  test('a check item asks first; No stores the feedback and dismisses it', async () => {
    mockItem.mockReturnValue(mail({ needsCheck: true }));
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.getAllByText('Is this right?').length).toBeGreaterThan(1); // the chip and the question
    expect(r.queryByText('Done')).toBeNull();
    await act(async () => { fireEvent.press(r.getByText('No')); });
    expect(mockSetFeedback).toHaveBeenCalledWith(mockDb, 7, 'wrong');
    expect(mockSetStatus).toHaveBeenCalledWith(mockDb, 7, 'dismissed', expect.any(Date));
    expect(useOverlay.getState().sheet).toBeNull();
  });

  test('a check item: Yes stores the feedback, clears the flag and shows the normal buttons', async () => {
    mockItem.mockReturnValue(mail({ needsCheck: true }));
    const r = await renderSheet(<AgendaDetail id={7} />);
    await act(async () => { fireEvent.press(r.getByText('Yes')); });
    expect(mockSetFeedback).toHaveBeenCalledWith(mockDb, 7, 'right');
    expect(mockUpdate).toHaveBeenCalledWith(mockDb, 7, { needsCheck: 0 });
    expect(mockSetStatus).not.toHaveBeenCalled();
    expect(useOverlay.getState().sheet).not.toBeNull();
    expect(r.getByText('Done')).toBeTruthy();
    expect(r.queryByText('Yes')).toBeNull();
    expect(r.queryByText('Is this right?')).toBeNull();
  });

  test('the changed and cancelled chips show', async () => {
    mockItem.mockReturnValue(mail({ change: 'cancelled' }));
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.getByText('Cancelled')).toBeTruthy();
  });

  test('Open e-mail opens the message', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    mockItem.mockReturnValue(mail());
    mockMailUrl.mockReturnValue('https://mail.google.com/mail/u/0/#all/18c2f');
    const r = await renderSheet(<AgendaDetail id={7} />);
    await act(async () => { fireEvent.press(r.getByText('Open e-mail')); });
    expect(open).toHaveBeenCalledWith('https://mail.google.com/mail/u/0/#all/18c2f');
  });

  test('without the mail (it is gone) there is no Open e-mail', async () => {
    mockItem.mockReturnValue(mail());
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.queryByText('Open e-mail')).toBeNull();
  });

  test('a typed item delete dialog renders (no body) and Delete removes it', async () => {
    mockItem.mockReturnValue(row());
    useOverlay.setState({ sheet: null });
    const r = await renderSheet(<><OverlayHost /><AgendaDetail id={3} /></>);
    await act(async () => { fireEvent.press(r.getByText('Delete')); });
    expect(r.getByText('Delete this item?')).toBeTruthy();
    await act(async () => { fireEvent.press(r.getAllByText('Delete')[0]); });
    expect(mockRemove).toHaveBeenCalledWith(3);
  });

  test('Delete opens the confirm dialog', async () => {
    mockItem.mockReturnValue(mail());
    const r = await renderSheet(<AgendaDetail id={7} />);
    await act(async () => { fireEvent.press(r.getByText('Delete')); });
    expect(useOverlay.getState().dialog).toMatchObject({ id: 'agenda-delete' });
  });

  test('a failed Done toasts', async () => {
    mockSetDone.mockRejectedValueOnce(new Error('x'));
    mockItem.mockReturnValue(row());
    const r = await renderSheet(<AgendaDetail id={3} />);
    await act(async () => { fireEvent.press(r.getByText('Done')); });
    expect(useOverlay.getState().toast?.text).toBe('Couldn\'t save. Try again.');
  });

  test('bare in the demo it shows item 2 and writes nothing', async () => {
    useSession.setState({ demo: true });
    mockItem.mockImplementation((id) => (id === 2 ? mail({ id: 2, alertMode: '1h' }) : undefined));
    const r = await renderSheet(<AgendaDetail />);
    expect(r.getByText('Controle tandarts')).toBeTruthy();
    await act(async () => { fireEvent.press(r.getByText('Done')); });
    expect(mockSetDone).not.toHaveBeenCalled();
    expect(useOverlay.getState().sheet).toBeNull();
  });

  test('Arabic: the alert time stays in an LTR isolate', async () => {
    useSession.setState({ lang: 'ar' });
    mockItem.mockReturnValue(mail({ alertMode: '1h' }));
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.getByText('قبل ساعة ⁦٠٩:٣٠⁩')).toBeTruthy();
  });
});

test('the edit frame opens the item sheet on the demo Tandarts; the plain frames open themselves', () => {
  expect(sheetIdFromPrototype('sh-agenda-item-edit')).toBe('agenda-item');
  expect(sheetPropsFromPrototype('sh-agenda-item-edit')).toEqual({ id: 2 });
  expect(sheetIdFromPrototype('sh-agenda-item')).toBe('agenda-item');
  expect(sheetPropsFromPrototype('sh-agenda-item')).toBeUndefined();
  expect(sheetIdFromPrototype('sh-agenda-detail')).toBe('agenda-detail');
});

// An old notification can open an item that was deleted since.
test('the detail of an item that is gone closes and says so', async () => {
  mockItem.mockReturnValue(null);
  useOverlay.setState({ sheet: { id: 'agenda-detail', props: { id: 7 } }, toast: null });
  const r = await renderSheet(<AgendaDetail id={7} />);
  expect(r.queryByText('Delete')).toBeNull();
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Item deleted');
});
test('an item that is still being read closes nothing', async () => {
  mockItem.mockReturnValue(undefined);
  useOverlay.setState({ sheet: { id: 'agenda-detail', props: { id: 7 } }, toast: null });
  await renderSheet(<AgendaDetail id={7} />);
  expect(useOverlay.getState()).toMatchObject({ sheet: { id: 'agenda-detail' }, toast: null });
});

// Incoming text (kompas-ui-spec.md §5.56): the title and the line of a mail in the language of the app, each with what was received under it.
describe('AgendaDetail of a translated mail', () => {
  const texts = { title: { text: 'Dentist: check-up', original: 'Tandarts — controle', by: 'model' as const }, summary: { text: 'Bring your care pass.', original: 'Neem je zorgpas mee.', by: 'model' as const } };
  const item = (o: object = {}) => ({ ...mail({ title: 'Tandarts — controle', summary: 'Neem je zorgpas mee.', notes: null }), texts, ...o });

  test('both lines, whose work it is, and a button that shows only what was received', async () => {
    mockItem.mockReturnValue(item());
    const r = await renderSheet(<AgendaDetail id={7} />);
    for (const s of ['Dentist: check-up', 'Tandarts — controle', 'Bring your care pass.', 'Neem je zorgpas mee.', 'Translated by your AI model']) expect(r.getByText(s)).toBeTruthy();
    expect(r.getByText('Tandarts — controle').props.accessibilityLabel).toBe('As received: Tandarts — controle');
    await fireEvent.press(r.getByText('Original'));
    for (const s of ['Tandarts — controle', 'Neem je zorgpas mee.']) expect(r.getAllByText(s)).toHaveLength(1);
    for (const s of ['Dentist: check-up', 'Bring your care pass.', 'Translated by your AI model']) expect(r.queryByText(s)).toBeNull();
    await fireEvent.press(r.getByText('Translated'));
    expect(r.getByText('Dentist: check-up')).toBeTruthy();
  });
  test('the owner’s notes are no received text: they stand as they are, and the mail’s line is not under them', async () => {
    mockItem.mockReturnValue(item({ notes: 'Afspraak verzet' }));
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.getByText('Afspraak verzet')).toBeTruthy();
    expect(r.queryByText('Bring your care pass.')).toBeNull();
  });
  test('without a translation the text stands there once, without a button', async () => {
    const same = (text: string) => ({ text, original: null, by: null });
    mockItem.mockReturnValue(item({ texts: { title: same('Tandarts — controle'), summary: same('Neem je zorgpas mee.') } }));
    const r = await renderSheet(<AgendaDetail id={7} />);
    expect(r.getAllByText('Tandarts — controle')).toHaveLength(1);
    for (const s of ['Original', 'Translated by your AI model']) expect(r.queryByText(s)).toBeNull();
  });
  test('the edit sheet starts from the received title, never from the shown one', async () => {
    mockItem.mockReturnValue(item());
    const r = await renderSheet(<AgendaItem id={7} />);
    expect(r.getByDisplayValue('Tandarts — controle')).toBeTruthy();
    expect(r.queryByDisplayValue('Dentist: check-up')).toBeNull();
  });
});
