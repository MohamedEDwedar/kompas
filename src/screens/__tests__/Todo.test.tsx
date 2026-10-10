import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertMailAccount, insertMessage } from '@/data/repos/mail';
import { insertTask, setTaskStatus, type NewTask } from '@/data/repos/tasks';
import type { Db } from '@/data/db';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { taskLists, type TaskSource } from '@/hooks/useTasks';
import { size } from '@theme';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import { color } from '@theme';
import { Todo } from '../Todo';

// Mail triage spec §5: the "Te doen" screen. Groups by the Amsterdam day of startsAt ?? dueAt, undated items by
// urgency; a collapsed done group; an empty state that points at Settings → AI while the mail check is off.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/agenda', useRouter: () => ({ push: mockPush }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
// Real data runs at mockNow; the demo keeps its own day (Sun 13 Sep 2026).
let mockNow = new Date('2026-10-24T22:30:00.000Z');
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : mockNow) };
});
let mockTriageOn = false;
jest.mock('@/hooks/useTriageSettings', () => ({ useTriageSettings: () => ({ enabled: mockTriageOn }) }));

const base: NewTask = { source: 'mail', mailMessageId: null, kind: 'action', title: 'x', sender: 'info@gemeente.nl', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: '2026-10-20T08:00:00.000Z' };
const add = (t: Partial<NewTask>) => insertTask(mockDb, { ...base, ...t });

beforeEach(() => {
  mockDb = makeTestDb().db;
  mockNow = new Date('2026-10-24T22:30:00.000Z');
  mockTriageOn = false;
  mockPush.mockClear();
  useSession.setState({ lang: 'nl', demo: false, state: null });
  useOverlay.setState({ sheet: null });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

async function renderTodo() {
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(<Todo />), client));
  await settleQueries(client);
  return r;
}
type R = Awaited<ReturnType<typeof renderTodo>>;
const texts = (r: R, re: RegExp) => r.getAllByText(re).map((n) => n.props.children as string);

test('the demo renders its groups in order, with the chips and the meta lines', async () => {
  useSession.setState({ demo: true });
  const r = await renderTodo();
  expect(r.getByTestId('screen-agenda')).toBeTruthy();
  expect(texts(r, /^(Vandaag & urgent|Deze week|Later|Zonder datum|Gedaan \(\d+\))$/)).toEqual(['Vandaag & urgent', 'Deze week', 'Zonder datum', 'Gedaan (2)']);
  expect(texts(r, /^(Paspoort|Tandarts —|Formulier|Huurverhoging)/)).toEqual(['Paspoort verlengen — afspraak maken', 'Tandarts — controle', 'Formulier school terugsturen', 'Huurverhoging bekijken']);
  expect(r.getByText('Urgent')).toBeTruthy();
  expect(r.getByText('Klopt dit?')).toBeTruthy();
  expect(r.getByText('Tandarts · morgen 10:30 · Tandartspraktijk Centrum')).toBeTruthy();
  expect(r.getByText('School · uiterlijk 17 sep')).toBeTruthy();
});

test('the demo in English: the copy translates, titles and names stay as read from the mail', async () => {
  useSession.setState({ demo: true, lang: 'en' });
  const r = await renderTodo();
  expect(texts(r, /^(Today & urgent|This week|No date|Done \(\d+\))$/)).toEqual(['Today & urgent', 'This week', 'No date', 'Done (2)']);
  expect(r.getByText('Tandarts · tomorrow 10:30 · Tandartspraktijk Centrum')).toBeTruthy();
  expect(r.getByText('School · by 17 Sep')).toBeTruthy();
  expect(r.getByText('Is this right?')).toBeTruthy();
});

test('a row opens the task sheet with its item', async () => {
  useSession.setState({ demo: true });
  const r = await renderTodo();
  await act(async () => { fireEvent.press(r.getByText('Tandarts — controle')); });
  const sheet = useOverlay.getState().sheet;
  expect(sheet?.id).toBe('task');
  expect((sheet?.props?.task as { title: string }).title).toBe('Tandarts — controle');
});

// Review focus 2: 22:30 UTC on Sat 24 Oct is 00:30 on Sun 25 Oct in Amsterdam (CEST), the day the clocks go back.
test('real data is grouped by the Amsterdam day, startsAt before dueAt', async () => {
  await add({ kind: 'appointment', title: 'Vandaag in Amsterdam', startsAt: '2026-10-25T10:00' });
  await add({ title: 'Start telt', startsAt: '2026-10-26T09:00', dueAt: '2026-11-20' });
  await add({ title: 'Uiterlijk zaterdag', dueAt: '2026-10-31' });
  await add({ kind: 'appointment', title: 'Over een week', startsAt: '2026-11-01T09:00' });
  const r = await renderTodo();
  expect(texts(r, /^(Vandaag & urgent|Deze week|Later|Zonder datum)$/)).toEqual(['Vandaag & urgent', 'Deze week', 'Later']);
  expect(texts(r, /^(Vandaag in Amsterdam|Start telt|Uiterlijk zaterdag|Over een week)$/)).toEqual(['Vandaag in Amsterdam', 'Start telt', 'Uiterlijk zaterdag', 'Over een week']);
  expect(r.getByText('Gemeente · vandaag 10:00')).toBeTruthy();
  expect(r.getByText('Gemeente · morgen 09:00')).toBeTruthy();
});

test('the grouping itself: Amsterdam today, the next six days, later', () => {
  const src = (id: number, s: Partial<TaskSource>): TaskSource => ({ id, kind: 'action', title: `t${id}`, summary: null, sender: 'a@b.nl', startsAt: null, endsAt: null, dueAt: null, place: null, urgency: 0, needsCheck: 0, change: null, mail: null, ...s });
  const lists = taskLists([
    src(1, { startsAt: '2026-11-01T09:00' }),
    src(2, { dueAt: '2026-10-31' }),
    src(3, { startsAt: '2026-10-25T10:00' }),
    src(4, { startsAt: '2026-10-26T09:00', dueAt: '2026-11-20' }),
    src(5, { dueAt: '2026-10-20' }),
    src(6, { startsAt: '2026-11-10T09:00', urgency: 3 }),
  ], [], mockNow, 'nl');
  expect(lists.groups.map((g) => [g.key, g.rows.map((r) => r.id)])).toEqual([
    ['today', [5, 3, 6]],
    ['week', [4, 2]],
    ['later', [1]],
  ]);
});

test('undated items go by urgency: 3 today, 2 this week, the rest without a date, most urgent first', async () => {
  await add({ title: 'Kan wachten', urgency: 0 });
  await add({ title: 'Iets later', urgency: 1 });
  await add({ title: 'Deze week doen', urgency: 2 });
  await add({ title: 'Vandaag doen', urgency: 3 });
  const r = await renderTodo();
  expect(texts(r, /^(Vandaag & urgent|Deze week|Later|Zonder datum)$/)).toEqual(['Vandaag & urgent', 'Deze week', 'Zonder datum']);
  expect(texts(r, /^(Kan wachten|Iets later|Deze week doen|Vandaag doen)$/)).toEqual(['Vandaag doen', 'Deze week doen', 'Iets later', 'Kan wachten']);
  expect(r.getByText('Urgent')).toBeTruthy();
});

test('the done group stays collapsed until its link is tapped', async () => {
  useSession.setState({ demo: true });
  const r = await renderTodo();
  expect(r.getByText('Gedaan (2)')).toBeTruthy();
  expect(r.queryByText('Rijbewijs ophalen')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Tonen')); });
  expect(r.getByText('Rijbewijs ophalen')).toBeTruthy();
  expect(r.getByText('School · 10 sep 19:00')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Verbergen')); });
  expect(r.queryByText('Rijbewijs ophalen')).toBeNull();
});

test('empty with the mail check off: one line and the button to Settings → Assistant', async () => {
  useSession.setState({ demo: true, state: 'empty' });
  const r = await renderTodo();
  expect(r.getByTestId('screen-agenda-empty')).toBeTruthy();
  expect(r.getByText('Niets op de agenda')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Zet de mailcontrole aan, in Instellingen → Assistent')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/assistant');
});

// 4b-extra-screens.html: a screen's own empty state sits 96 px down; `.scroll` ends 24 px under the content.
test('the empty state and the scroll keep the prototype paddings', async () => {
  useSession.setState({ demo: true, state: 'empty' });
  const r = await renderTodo();
  expect(StyleSheet.flatten(r.getByText('Niets op de agenda').parent!.props.style)).toMatchObject({ paddingTop: 96, paddingBottom: 48 });
  expect(StyleSheet.flatten(r.getByTestId('tab-scroll').props.contentContainerStyle)).toMatchObject({ paddingBottom: size.fab + 32 }); // the Agenda root scrolls clear of the + button (prototype .scroll padding, C2 R20)
});

test('empty on real data with the mail check off: the button', async () => {
  const r = await renderTodo();
  expect(r.getByText('Niets op de agenda')).toBeTruthy();
  expect(r.getByText('Zet de mailcontrole aan, in Instellingen → Assistent')).toBeTruthy();
});

test('empty on real data with the mail check on: the line only', async () => {
  mockTriageOn = true;
  const r = await renderTodo();
  expect(r.getByText('Niets op de agenda')).toBeTruthy();
  expect(r.queryByText('Zet de mailcontrole aan, in Instellingen → Assistent')).toBeNull();
});

// Review focus 5: Latin sender names and times in Arabic; the time in an LTR isolate, the names untouched.
test('Arabic: times isolated, sender names and places verbatim', async () => {
  useSession.setState({ lang: 'ar' });
  const acct = await insertMailAccount(mockDb, { provider: 'gmail_api', address: 'me@gmail.com', display: 'me', status: 'connected', secretRef: 'k', createdAt: '2026-10-01T00:00:00.000Z' });
  const m = await insertMessage(mockDb, { mailAccountId: acct, messageId: 'abc', sender: 'info@tandarts.nl', subject: 'Controle', receivedAt: '2026-10-20T07:00:00.000Z' });
  await add({ mailMessageId: m, kind: 'appointment', title: 'Controle tandarts', sender: 'info@tandarts.nl', startsAt: '2026-10-26T10:30', place: 'Tandartspraktijk Centrum' });
  await add({ title: '', sender: 'noreply@utrecht.nl', urgency: 3 });
  const r = await renderTodo();
  expect(r.getByText('Tandarts · غدًا ⁦١٠:٣٠⁩ · Tandartspraktijk Centrum')).toBeTruthy();
  expect(r.getByText('بريد من Utrecht')).toBeTruthy();
  expect(r.getByText('عاجل')).toBeTruthy();
});

// AGENTS.md §3: fine/tight/over mean budget status only, so no Te doen chip (Urgent included) takes a status style.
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
test('the chips are plain chips, never a budget status colour', async () => {
  useSession.setState({ theme: 'light' });
  await add({ title: 'Verplaatst', startsAt: '2026-11-10T09:00', change: 'changed', needsCheck: 1, urgency: 3 });
  await add({ kind: 'appointment', title: 'Afgezegd', startsAt: '2026-11-12T09:00', change: 'cancelled' });
  const r = await renderTodo();
  for (const label of ['Urgent', 'Klopt dit?', 'Gewijzigd', 'Geannuleerd']) expect([label, chipLook(r, label)]).toEqual([label, PLAIN]);
  expect(chipLook(r, 'Urgent').fg).not.toBe(color.light.tight);
});

// Performance A: the done group reads its rows a page at a time; the list counts them all.
test('real data: "Gedaan (n)" counts every done item; opening the group shows the newest page', async () => {
  useSession.setState({ demo: false, lang: 'nl' });
  for (let i = 0; i < 60; i++) {
    const id = (await add({ title: `Klaar ${i}`, dueAt: '2026-10-01' }))!;
    await setTaskStatus(mockDb, id, 'done', new Date(Date.UTC(2026, 9, 1, 0, i)));
  }
  const r = await renderTodo();
  expect(r.getByText('Gedaan (60)')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Tonen')); });
  await waitFor(() => expect(r.getByText('Klaar 59')).toBeTruthy()); // the newest first
  expect(r.queryByText('Klaar 0')).toBeNull(); // not in the first page (or not mounted)
});

test('the Agenda is an area root: area header, title Agenda, the prototype ids', async () => {
  useSession.setState({ lang: 'en' });
  const r = await renderTodo();
  expect(r.getByTestId('screen-agenda')).toBeTruthy();
  expect(r.getByText('Agenda')).toBeTruthy();
  expect(r.getByLabelText('Assistant')).toBeTruthy();
  expect(r.queryByText('Today')).toBeNull();
});

test('empty in English: "Nothing on the agenda" and the mail-check button opens Settings → Assistant', async () => {
  useSession.setState({ lang: 'en', state: 'empty' });
  const r = await renderTodo();
  expect(r.getByTestId('screen-agenda-empty')).toBeTruthy();
  expect(r.getByText('Nothing on the agenda')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText(/Turn on the mail check/)); });
  expect(mockPush).toHaveBeenCalledWith('/settings/assistant');
});

test('the shared frame keeps its sharing markers', async () => {
  useSession.setState({ demo: true, state: 'shared' });
  const r = await renderTodo();
  expect(r.getByTestId('screen-agenda-shared')).toBeTruthy();
  expect(r.getByText(/Alleen te doen-items/)).toBeTruthy();
});

test('Arabic: a Dutch row title lays out LTR and left, an Arabic one RTL; English unchanged', async () => {
  useSession.setState({ lang: 'ar' });
  await add({ title: 'Tandarts — controle', urgency: 3 });
  await add({ title: 'تجديد الجواز', urgency: 3 });
  let r = await renderTodo();
  expect(StyleSheet.flatten(r.getByText('Tandarts — controle').props.style)).toMatchObject({ direction: 'ltr', textAlign: 'left' });
  expect(StyleSheet.flatten(r.getByText('تجديد الجواز').props.style)).toMatchObject({ direction: 'rtl', textAlign: 'right' });
  r.unmount();
  useSession.setState({ lang: 'en' });
  r = await renderTodo();
  expect(StyleSheet.flatten(r.getByText('Tandarts — controle').props.style)).toMatchObject({ direction: 'ltr', textAlign: 'left' });
});
