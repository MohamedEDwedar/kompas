import type { ReactNode } from 'react';
import { Linking, StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { withSafeArea } from '@/test-utils/safeArea';
import { Sheet } from '../../Sheet';
import { color } from '@theme';
import { Task } from '../Task';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import type { TaskView } from '@/hooks/useTasks';

// Mail triage spec §5: the task sheet. Gedaan / Niet relevant close the item and drop its pending reminder; a
// "Klopt dit?" item asks Ja / Nee first; Open e-mail opens the message on the web.
const mockDb = { tag: 'db' };
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockSetStatus = jest.fn(async (..._a: unknown[]) => undefined);
const mockSetFeedback = jest.fn(async (..._a: unknown[]) => undefined);
const mockUpdate = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@/data/repos/tasks', () => ({
  ...jest.requireActual('@/data/repos/tasks'),
  setTaskStatus: (...a: unknown[]) => mockSetStatus(...a),
  setTaskFeedback: (...a: unknown[]) => mockSetFeedback(...a),
  updateTask: (...a: unknown[]) => mockUpdate(...a),
}));
const mockDrop = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@/services/alerts/tasks', () => ({ dropTaskAlerts: (...a: unknown[]) => mockDrop(...a) }));
const mockReschedule = jest.fn();
jest.mock('@/services/notifications/Scheduler', () => ({ requestReschedule: (...a: unknown[]) => mockReschedule(...a) }));

const GMAIL = 'https://mail.google.com/mail/u/0/#all/18c2f';
const task = (over: Partial<TaskView> = {}): TaskView => ({
  id: 7, kind: 'appointment', title: 'Controle tandarts', meta: 'Tandarts · morgen 10:30 · Tandartspraktijk Centrum', chips: [], openUrl: GMAIL,
  summary: 'Neem je zorgpas mee.', from: 'Tandarts', when: 'morgen 10:30 – 11:00', due: null, place: 'Tandartspraktijk Centrum', needsCheck: false, ...over,
});

let client: QueryClient;
function renderSheet(node: ReactNode) {
  const sheet = <Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>;
  return render(<QueryClientProvider client={client}>{withSafeArea(sheet)}</QueryClientProvider>);
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'nl', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'task' }, toast: null });
  jest.clearAllMocks();
});
afterAll(() => useSession.setState({ lang: 'en' }));

test('shows the fields the mail gave', async () => {
  const r = await renderSheet(<Task task={task()} />);
  expect(r.getByText('Controle tandarts')).toBeTruthy();
  expect(r.getByText('Neem je zorgpas mee.')).toBeTruthy();
  expect(r.getByText('Afspraak')).toBeTruthy();
  expect(r.getByText('morgen 10:30 – 11:00')).toBeTruthy();
  expect(r.getByText('Tandartspraktijk Centrum')).toBeTruthy();
  expect(r.getByText('Tandarts')).toBeTruthy();
  expect(r.queryByText('Uiterlijk')).toBeNull();
  expect(r.queryByText('Ja')).toBeNull();
});

test('Gedaan marks the item done, drops its reminder, refreshes the lists and closes', async () => {
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  const r = await renderSheet(<Task task={task()} />);
  await act(async () => { fireEvent.press(r.getByText('Gedaan')); });
  expect(mockSetStatus).toHaveBeenCalledWith(mockDb, 7, 'done', expect.any(Date));
  expect(mockDrop).toHaveBeenCalledWith(mockDb, 7, expect.any(Date));
  expect(mockReschedule).toHaveBeenCalled();
  const keys = invalidate.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
  expect(keys).toEqual(expect.arrayContaining([['tasks'], ['tasksOpenCount'], ['inbox'], ['inboxUnread']]));
  expect(useOverlay.getState().sheet).toBeNull();
});

test('Niet relevant dismisses the item', async () => {
  const r = await renderSheet(<Task task={task()} />);
  await act(async () => { fireEvent.press(r.getByText('Niet relevant')); });
  expect(mockSetStatus).toHaveBeenCalledWith(mockDb, 7, 'dismissed', expect.any(Date));
  expect(mockDrop).toHaveBeenCalledWith(mockDb, 7, expect.any(Date));
  expect(useOverlay.getState().sheet).toBeNull();
});

test('a check item asks first; Nee stores the feedback and dismisses it', async () => {
  const r = await renderSheet(<Task task={task({ needsCheck: true, chips: ['check'] })} />);
  expect(r.getAllByText('Klopt dit?').length).toBeGreaterThan(0);
  expect(r.queryByText('Gedaan')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Nee')); });
  expect(mockSetFeedback).toHaveBeenCalledWith(mockDb, 7, 'wrong');
  expect(mockSetStatus).toHaveBeenCalledWith(mockDb, 7, 'dismissed', expect.any(Date));
  expect(mockDrop).toHaveBeenCalledWith(mockDb, 7, expect.any(Date));
  expect(useOverlay.getState().sheet).toBeNull();
});

test('a check item: Ja stores the feedback, clears the flag and shows the normal buttons', async () => {
  const r = await renderSheet(<Task task={task({ needsCheck: true, chips: ['check'] })} />);
  await act(async () => { fireEvent.press(r.getByText('Ja')); });
  expect(mockSetFeedback).toHaveBeenCalledWith(mockDb, 7, 'right');
  expect(mockUpdate).toHaveBeenCalledWith(mockDb, 7, { needsCheck: 0 });
  expect(mockSetStatus).not.toHaveBeenCalled();
  expect(useOverlay.getState().sheet).not.toBeNull();
  expect(r.getByText('Gedaan')).toBeTruthy();
  expect(r.queryByText('Ja')).toBeNull();
});

test('Open e-mail opens the message', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const r = await renderSheet(<Task task={task()} />);
  await act(async () => { fireEvent.press(r.getByText('Open e-mail')); });
  expect(open).toHaveBeenCalledWith(GMAIL);
});

test('without a mail link there is no Open e-mail', async () => {
  const r = await renderSheet(<Task task={task({ openUrl: null })} />);
  expect(r.queryByText('Open e-mail')).toBeNull();
});

test('the demo sheet shows the demo appointment and writes nothing', async () => {
  useSession.setState({ demo: true });
  const r = await renderSheet(<Task />);
  expect(r.getByText('Tandarts — controle')).toBeTruthy();
  expect(r.getByText('Tandartspraktijk Centrum')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Gedaan')); });
  expect(mockSetStatus).not.toHaveBeenCalled();
  expect(useOverlay.getState().sheet).toBeNull();
});

test('Arabic: the time range stays in an LTR isolate', async () => {
  useSession.setState({ lang: 'ar', demo: true });
  const r = await renderSheet(<Task />);
  expect(r.getByText('غدًا ⁦١٠:٣٠ – ١١:٠٠⁩')).toBeTruthy();
  expect(r.getByText('تم')).toBeTruthy();
});

// A chip's text colour and its box's fill, as rendered: the plain `.chip` is ink-2 on paper; a status chip
// (fine/tight/over) would take that status's colours.
type Node = { props: { style?: unknown }; parent: Node | null };
type Style = StyleProp<TextStyle>;
const flat = (st: unknown): TextStyle => StyleSheet.flatten(st as Style) ?? {};
function chipLook(r: { getAllByText: (s: string) => unknown[] }, label: string) {
  const text = r.getAllByText(label)[0] as Node; // the chip comes before the sheet's "Klopt dit?" question
  let box: Node | null = text.parent;
  while (box && !flat(box.props.style).backgroundColor) box = box.parent;
  return { fg: flat(text.props.style).color, bg: flat(box?.props.style).backgroundColor };
}
const PLAIN = { fg: color.light['ink-2'], bg: color.light.paper };
test('the sheet\'s chips are plain chips, never a budget status colour', async () => {
  useSession.setState({ theme: 'light' });
  const r = await renderSheet(<Task task={task({ needsCheck: true, chips: ['urgent', 'check', 'changed', 'cancelled'] })} />);
  for (const label of ['Urgent', 'Klopt dit?', 'Gewijzigd', 'Geannuleerd']) expect([label, chipLook(r, label)]).toEqual([label, PLAIN]);
});

// Sheet/Task's fields sit in a `.list` (5b-extra-sheets.html): a rule-coloured hairline above every row but the first.
test('the fields are a divided list: a hairline between rows, none above the first', async () => {
  const r = await renderSheet(<Task task={task()} />);
  const ruleAbove = (label: string) => {
    type Node = { props: { style?: unknown }; parent: Node | null };
    for (let n = r.getByText(label) as unknown as Node | null; n; n = n.parent) {
      const s = StyleSheet.flatten(n.props.style as never) as { borderTopWidth?: number; borderTopColor?: string } | undefined;
      if (s?.borderTopWidth) return s.borderTopColor;
    }
    return null;
  };
  expect(ruleAbove('Soort')).toBeNull();
  for (const k of ['Wanneer', 'Locatie', 'Van']) expect([k, ruleAbove(k)]).toEqual([k, color.light.rule]);
});
