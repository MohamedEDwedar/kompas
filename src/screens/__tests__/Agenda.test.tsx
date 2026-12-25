import { cloneElement, type ReactElement } from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTask, getTask, setTaskStatus } from '@/data/repos/tasks';
import type { Db } from '@/data/db';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import * as load from '@/services/agenda/load';
import { Agenda } from '../Agenda';
import { AgendaPast } from '../AgendaPast';
import { AgendaRowView } from '../AgendaRowView';
import type { AgendaRow } from '@/hooks/agendaRows';

// Spec 2026-10-05 §4: one list grouped by day with filters, ticks, payment rows that open their cost, a Past list.
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
// setParams({ item: undefined }) drops the param, as the router does.
let mockClears = true;
const mockRouter = { push: mockPush, back: jest.fn(), canGoBack: () => true, setParams: (p: Record<string, string | undefined>) => { if (mockClears) for (const k of Object.keys(p)) if (p[k] === undefined) delete mockParams[k]; } };
jest.mock('expo-router', () => ({
  usePathname: () => '/agenda',
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ ...mockParams }), // a new object on every call, like the real hook
}));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));

beforeEach(() => {
  mockDb = makeTestDb().db;
  mockPush.mockClear();
  mockParams = {};
  mockClears = true;
  useSession.setState({ lang: 'en', demo: true, state: null });
  useOverlay.setState({ sheet: null });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

async function renderAgenda(ui: ReactElement = <Agenda />) {
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(ui), client));
  await settleQueries(client);
  return { r, client, ui };
}
const rerender = async ({ r, client, ui }: Awaited<ReturnType<typeof renderAgenda>>) => {
  await act(async () => { r.rerender(withQueryClient(withSafeArea(cloneElement(ui)), client)); });
  await settleQueries(client);
};

test('the demo agenda shows the day groups, the filters, a payment amount and the Past link', async () => {
  const { r } = await renderAgenda();
  expect(r.getByTestId('screen-agenda')).toBeTruthy();
  expect(r.getByText('Overdue')).toBeTruthy();
  expect(r.getByText('Today')).toBeTruthy();
  expect(r.getByText('Tomorrow')).toBeTruthy();
  expect(r.getByText('Appointments')).toBeTruthy();
  expect(r.getByText('Show past items')).toBeTruthy();
});

test('the Payments filter hides the appointments and to-dos', async () => {
  const { r } = await renderAgenda();
  expect(r.getByText('Dentist: check-up')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Payments')); });
  expect(r.queryByText('Dentist: check-up')).toBeNull();
  expect(r.queryByText('Return school form')).toBeNull();
});

test('the filter follows a link after mount, and ?item=<id> opens the detail once', async () => {
  const h = await renderAgenda();
  expect(h.r.getByText('Dentist: check-up')).toBeTruthy();
  mockParams = { filter: 'todos', item: '7' };
  await rerender(h);
  expect(h.r.queryByText('Dentist: check-up')).toBeNull();
  expect(h.r.getByText('Return school form')).toBeTruthy();
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'agenda-detail', props: { id: 7 } });
  // The URL still carries item=7 (setParams did nothing): a re-render with a fresh, equal params object does not reopen it.
  mockClears = false;
  mockParams = { filter: 'todos', item: '7' };
  await rerender(h);
  useOverlay.setState({ sheet: null });
  await rerender(h);
  expect(useOverlay.getState().sheet).toBeNull();
  // The param was cleared, then a new tap on the same item sets it again and opens it again.
  mockParams = { filter: 'todos' };
  await rerender(h);
  mockParams = { filter: 'todos', item: '7' };
  await rerender(h);
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'agenda-detail', props: { id: 7 } });
});

test('an appointment opens the detail sheet, a payment opens its fixed cost', async () => {
  const { r } = await renderAgenda();
  await act(async () => { fireEvent.press(r.getByText('Dentist: check-up')); });
  expect(useOverlay.getState().sheet?.id).toBe('agenda-detail');
  await act(async () => { fireEvent.press(r.getByText('Rent')); });
  expect(mockPush).toHaveBeenCalledWith('/plan/fixed/1');
});

test('a shared to-do opens its sharing sheet, with the edit form as its edit', async () => {
  useSession.setState({ state: 'shared' });
  const { r } = await renderAgenda();
  expect(r.getByTestId('screen-agenda-shared')).toBeTruthy();
  expect(r.getByText('Only to-dos you typed are shared. To-dos from your e-mail stay on this phone.')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Verzekering vergelijken')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { type: 'task', localId: 1, edit: { sheet: 'agenda-item', props: { id: 1 } } } });
});

test('the empty state is one instruction with one button and no filter chips', async () => {
  useSession.setState({ state: 'empty' });
  const { r } = await renderAgenda();
  expect(r.getByTestId('screen-agenda-empty')).toBeTruthy();
  expect(r.getByText('Nothing coming up. Add an appointment or a reminder.')).toBeTruthy();
  expect(r.queryByText('Appointments')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Add an appointment or a reminder')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'agenda-item', props: { kind: 'appointment' } });
});

const todo = (o: Record<string, unknown> = {}) => ({ source: 'manual', mailMessageId: null, kind: 'action', title: 'Bel de gemeente', sender: '', urgency: 0, confidence: 1, needsCheck: 0, createdAt: '2026-10-01T08:00:00.000Z', dueAt: '2099-01-01', ...o }) as Parameters<typeof insertTask>[1];

test('ticking a to-do on real data marks it done and the row leaves the list', async () => {
  useSession.setState({ demo: false });
  const id = (await insertTask(mockDb, todo()))!;
  const { r, client } = await renderAgenda();
  expect(r.getByText('Bel de gemeente')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByTestId(`agenda-tick-${id}`)); });
  await settleQueries(client);
  expect((await getTask(mockDb, id))?.status).toBe('done');
  expect(r.queryByText('Bel de gemeente')).toBeNull();
});

test('Past lists the done items; its ring brings one back; the back label is Agenda', async () => {
  const { r } = await renderAgenda(<AgendaPast />);
  expect(r.getByTestId('screen-agenda-past')).toBeTruthy();
  expect(r.getByText('Parent-teacher meeting')).toBeTruthy();
  expect(r.getByText('Pick up driving licence')).toBeTruthy();
  expect(r.getByText('Agenda')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Parent-teacher meeting')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'agenda-detail' });
});

test('Past: the ring on a done to-do brings it back (open again) and the row leaves Past', async () => {
  useSession.setState({ demo: false });
  const id = (await insertTask(mockDb, todo({ title: 'Rijbewijs ophalen' })))!;
  await setTaskStatus(mockDb, id, 'done', new Date());
  const { r, client } = await renderAgenda(<AgendaPast />);
  expect(r.getByText('Pick up driving licence')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByTestId(`agenda-tick-${id}`)); });
  await settleQueries(client);
  expect((await getTask(mockDb, id))?.status).toBe('open');
  expect(r.queryByText('Pick up driving licence')).toBeNull();
});

test('the same ?filter link switches the filter again after the owner picked another chip', async () => {
  mockParams = { filter: 'todos' };
  const h = await renderAgenda();
  expect(h.r.queryByText('Dentist: check-up')).toBeNull();
  await act(async () => { fireEvent.press(h.r.getByText('All')); });
  expect(h.r.getByText('Dentist: check-up')).toBeTruthy();
  mockParams = { filter: 'todos' };
  await rerender(h);
  expect(h.r.queryByText('Dentist: check-up')).toBeNull();
});

test('everything done: the empty state still has the Past link, and it opens Past', async () => {
  useSession.setState({ demo: false });
  const id = (await insertTask(mockDb, todo()))!;
  await setTaskStatus(mockDb, id, 'done', new Date());
  const { r } = await renderAgenda();
  expect(r.getByText('Nothing coming up. Add an appointment or a reminder.')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Show past items')); });
  expect(mockPush).toHaveBeenCalledWith('/agenda/past');
});

test('a filter with no rows says so in one line', async () => {
  useSession.setState({ demo: false });
  await insertTask(mockDb, todo());
  const { r } = await renderAgenda();
  expect(r.queryByText('Nothing on this list yet.')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Payments')); });
  expect(r.getByText('Nothing on this list yet.')).toBeTruthy();
});

test('in the demo the ring toggles locally and writes nothing', async () => {
  const { r } = await renderAgenda();
  const ring = () => r.getAllByRole('checkbox')[0];
  expect(ring().props.accessibilityState.checked).toBe(false);
  const before = (await mockDb.query.tasks.findMany()).length;
  await act(async () => { fireEvent.press(ring()); });
  expect(ring().props.accessibilityState.checked).toBe(true);
  await act(async () => { fireEvent.press(ring()); });
  expect(ring().props.accessibilityState.checked).toBe(false);
  expect((await mockDb.query.tasks.findMany()).length).toBe(before);
});

test('while the data is still loading there is no "Nothing on this list yet." line', async () => {
  useSession.setState({ demo: false });
  const spy = jest.spyOn(load, 'loadAgenda').mockReturnValue(new Promise(() => undefined));
  const r = await render(withQueryClient(withSafeArea(<Agenda />), testQueryClient()));
  expect(r.queryByText('Nothing on this list yet.')).toBeNull();
  spy.mockRestore();
});

// P-9: a calendar reminder's page is gone, so its row promises none.
test('a payment with no page to open has no chevron', async () => {
  const row = (target: AgendaRow['target']): AgendaRow => ({ key: 'k', type: 'payment', title: 'Aangifte', sub: '', alert: null, subParts: [], alertParts: [], amount: null, chips: [], tone: 'normal', tick: false, done: false, target });
  const none = () => undefined;
  const r = await render(<AgendaRowView r={row({ type: 'calendar', id: 4 })} index={0} count={1} onOpen={none} onTick={none} />);
  expect(r.queryByTestId('icon-chev-r')).toBeNull();
  await r.rerender(<AgendaRowView r={row({ type: 'commitment', id: 4 })} index={0} count={1} onOpen={none} onTick={none} />);
  expect(r.getByTestId('icon-chev-r')).toBeTruthy();
});
