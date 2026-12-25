import { render, fireEvent } from '@testing-library/react-native';
import { Inbox } from '../Inbox';
import { inboxFilterOf, useInbox, type InboxAlertModel, type InboxFilter } from '@/hooks/useInbox';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { listAlerts } from '@/data/repos/alerts';
import { act } from '@testing-library/react-native';
import { log } from '@/lib/log';
import { StyleSheet } from 'react-native';

const mockPush = jest.fn();
const mockParams: { tab?: string } = {};
const mockRedirect = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => mockParams, Redirect: ({ href }: { href: string }) => { mockRedirect(href); return null; } }));
jest.mock('@/hooks/useInbox', () => ({ ...jest.requireActual('@/hooks/useInbox'), useInbox: jest.fn() }));
const mockUseInbox = useInbox as unknown as jest.Mock;

function row(overrides: Partial<InboxAlertModel> = {}): InboxAlertModel {
  return { id: 1, kind: 'x', title: 'Title', body: 'Body', tone: 'default', link: null, toast: null, read: false, time: '09:10', actions: [], ...overrides };
}

// Deliberately NOT pre-grouped by read status (fix-round-1: the previous version had all 3 unread rows
// first and all 9 read rows after, which is also the expected rendered order — a screen that forgot to
// split by `read` at all would have passed the order test below just as well, since it would render the
// mock's own array order unchanged). Interleaving forces Inbox.tsx's own `.filter(a => !a.read)` /
// `.filter(a => a.read)` split to actually run: each group's *relative* order below still matches the
// real fixture's createdAt-desc order (Disney,Energie,bol.com unread; Netflix,Zalando,€23,Sparen,
// Koffie,Ziggo,Bankkoppeling read), but the two groups are shuffled together in the raw list.
const ROWS: InboxAlertModel[] = [
  row({ id: 1, title: 'Disney+', tone: 'warn', link: '/plan', time: '09:10' }),
  row({ id: 5, title: 'Netflix', tone: 'warn', link: '/plan/fixed', read: true, time: 'yesterday' }),
  row({ id: 8, title: 'Zalando', read: true, time: 'yesterday' }),
  row({ id: 9, title: '€ 23 today', read: true, time: 'yesterday' }),
  row({ id: 6, title: 'Sparen', tone: 'warn', read: true, time: '27 Aug' }),
  row({ id: 3, title: 'Energie', tone: 'warn', toast: 'Energy ends 1 Mar', time: '08:00' }),
  row({ id: 4, title: 'bol.com', link: '/money/receipts/7', time: 'yesterday' }),
  row({ id: 10, title: 'Koffie', read: true, time: '26 Aug' }),
  row({ id: 12, title: 'Ziggo', read: true, time: '10 Sep' }),
  row({ id: 7, title: 'Bankkoppeling', tone: 'critical', read: true, time: '8 Sep' }),
];

function renderScreen(data: InboxAlertModel[] | undefined, state: string | null = null) {
  useSession.setState({ state, lang: 'en' });
  // The filter is part of the query now: the mock plays the query's side of it.
  mockUseInbox.mockImplementation((filter: InboxFilter = 'all') => ({ data: data?.filter((a) => filter === 'all' || inboxFilterOf(a) === filter) }));
  return render(<Inbox />);
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ toast: null });
  mockPush.mockClear();
  jest.useRealTimers();
});

test('renders the unread rows under Today, then the read rows under Earlier, in fixture order', async () => {
  const { getByTestId, getAllByText } = await renderScreen(ROWS);
  expect(getByTestId('screen-inbox')).toBeTruthy();
  const titles = ['Disney+', 'Energie', 'bol.com', 'Netflix', 'Zalando', '€ 23 today', 'Sparen', 'Koffie', 'Ziggo', 'Bankkoppeling'];
  // getAllByText walks the render tree in document order, so this fails the moment a row (or a whole
  // section) lands in the wrong place — a wrong order shipped before (controller ruling 5) precisely
  // because only pixels were checked, never the order itself.
  const escaped = titles.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(titles);
});

test('four filters: All, Payments, Recorded, Questions, and no mail tab', async () => {
  const r = await renderScreen([row({ id: 1, kind: 'commitment_due', title: 'Rent due' }), row({ id: 2, kind: 'new_recurring', title: 'Added Netflix' }), row({ id: 3, kind: 'paylater_question', title: 'Is Klarna a debt?' })]);
  for (const l of ['All', 'Payments', 'Recorded', 'Questions']) expect(r.getByText(l)).toBeTruthy();
  expect(r.queryByText('E-mail')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Payments')); });
  expect(r.getByText('Rent due')).toBeTruthy();
  expect(r.queryByText('Added Netflix')).toBeNull();
  expect(r.queryByText('Earlier')).toBeNull(); // a section left empty hides its header
  await act(async () => { fireEvent.press(r.getByText('Questions')); });
  expect(r.getByText('Is Klarna a debt?')).toBeTruthy();
  expect(r.queryByText('Rent due')).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Recorded')); fireEvent.press(r.getByText('Questions')); });
  await act(async () => { fireEvent.press(r.getByText('All')); });
  expect(r.getByText('Added Netflix')).toBeTruthy();
});

test('a filter with nothing in it shows "No questions"', async () => {
  const r = await renderScreen([row({ id: 1, kind: 'commitment_due', title: 'Rent due' })]);
  await act(async () => { fireEvent.press(r.getByText('Questions')); });
  expect(r.getByText('No questions')).toBeTruthy();
  expect(r.queryByText('Today')).toBeNull();
});

test('an old link to ?tab=mail opens Settings → Sources → E-mail', async () => {
  mockParams.tab = 'mail';
  await renderScreen(ROWS);
  delete mockParams.tab;
  expect(mockRedirect).toHaveBeenCalledWith('/settings/sources/email');
});

// ROWS' order was only documented by the comment above it. This ties it to the real data: seeded demo db,
// listAlerts' own ORDER BY, split into unread/read the way Inbox.tsx splits it — the same ids, read flags
// and relative order as ROWS, so the rendered-order test above checks the order the app really shows.
test('ROWS mirror the real demo alerts: same ids and read flags, same order within unread and read', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, null);
  const real = (await listAlerts(db)).map((a) => ({ id: a.id, read: a.readAt != null }));
  const split = (rows: { id: number; read: boolean }[]) => [...rows.filter((r) => !r.read), ...rows.filter((r) => r.read)].map((r) => `${r.id}:${r.read}`);
  expect(split(ROWS)).toEqual(split(real));
});

test('a row with a link navigates there on press', async () => {
  const { getByText } = await renderScreen(ROWS);
  await fireEvent.press(getByText('bol.com'));
  expect(mockPush).toHaveBeenCalledWith('/money/receipts/7');
});

test('a row with no link but a toast shows the toast instead of navigating', async () => {
  const { getByText } = await renderScreen(ROWS);
  await fireEvent.press(getByText('Energie'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Energy ends 1 Mar');
});

test('a row with neither link nor toast is not pressable', async () => {
  const { getByText } = await renderScreen(ROWS);
  await fireEvent.press(getByText('Zalando'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast).toBeNull();
});

test('state=empty shows the empty state and no alert rows', async () => {
  const { getByTestId, getByText, queryByText } = await renderScreen([], 'empty');
  expect(getByTestId('screen-inbox-empty')).toBeTruthy();
  expect(getByText('Nothing new.')).toBeTruthy();
  expect(queryByText('Disney+')).toBeNull();
});

// 4c-extra-screens.html Screen/Inbox-Empty: the empty state 96 px down; `.scroll` ends 24 px under the content.
test('the empty state and the scroll keep the prototype paddings', async () => {
  const { getByText, getByTestId } = await renderScreen(ROWS, 'empty');
  expect(StyleSheet.flatten(getByText('Nothing new.').parent!.props.style)).toMatchObject({ paddingTop: 96, paddingBottom: 48 });
  // Performance A: the virtualised list is the scroll container.
  expect(StyleSheet.flatten(getByTestId('inbox-list').props.contentContainerStyle)).toMatchObject({ paddingBottom: 24 });
});

test('a real empty inbox (no ?state=) shows the empty state, not two empty section cards', async () => {
  const { getByText, queryByText } = await renderScreen([]);
  expect(getByText('Nothing new.')).toBeTruthy();
  expect(queryByText('Earlier')).toBeNull();
});

// Phase 6a Task 9: outside demo a press marks the alert read, then opens its screen; a long press mutes (§5.22).
const mockAck = jest.fn(async (_id: number) => undefined);
const mockMute = jest.fn(async () => '2026-09-14T12:00:00.000Z');
const mockAnswer = jest.fn(async (_v: { alertId: number; yes: boolean }) => undefined);
jest.mock('@/hooks/useAlertWrites', () => ({ useAcknowledgeAlert: () => ({ mutateAsync: mockAck }), useMuteNotifications: () => ({ mutateAsync: mockMute }), useAnswerQuestion: () => ({ mutateAsync: mockAnswer }) }));
test('outside demo: a press acknowledges and opens the route; a row without a route is acknowledged too; long press mutes 24 h', async () => {
  useSession.setState({ demo: false, lang: 'en', state: null });
  mockUseInbox.mockReturnValue({ data: [row({ id: 7, title: 'New fixed cost', link: '/plan' }), row({ id: 9, title: 'Over budget' })] });
  const { getByText } = await render(<Inbox />);
  await fireEvent.press(getByText('New fixed cost'));
  expect(mockAck).toHaveBeenCalledWith(7);
  expect(mockPush).toHaveBeenCalledWith('/plan');
  await fireEvent.press(getByText('Over budget'));
  expect(mockAck).toHaveBeenCalledWith(9);
  await fireEvent(getByText('Over budget'), 'longPress');
  expect(mockMute).toHaveBeenCalled();
  useSession.setState({ demo: true });
});

// Task 8b: the pay-later question answers in the row (Yes / No as small buttons, like ConfirmCard's actions); the row
// itself does nothing on a press, so a stray tap never files it as read without an answer.
test('a question row shows Yes and No; each answers it; the row body is not a button', async () => {
  useSession.setState({ demo: false, lang: 'en', state: null });
  mockUseInbox.mockReturnValue({ data: [row({ id: 5, kind: 'paylater_question', title: 'Is Klarna Bank AB a pay-later provider?', actions: [{ key: 'paylater-yes', label: 'Yes', yes: true }, { key: 'paylater-no', label: 'No', yes: false }] })] });
  mockAck.mockClear();
  const { getByText, getByTestId } = await render(<Inbox />);
  await fireEvent.press(getByText('Is Klarna Bank AB a pay-later provider?'));
  expect(mockAck).not.toHaveBeenCalled();
  await fireEvent.press(getByTestId('alert-5-paylater-yes'));
  expect(mockAnswer).toHaveBeenLastCalledWith({ alertId: 5, yes: true });
  await fireEvent.press(getByTestId('alert-5-paylater-no'));
  expect(mockAnswer).toHaveBeenLastCalledWith({ alertId: 5, yes: false });
  expect(getByText('Yes')).toBeTruthy();
  expect(getByText('No')).toBeTruthy();
  useSession.setState({ demo: true });
});

test('a failed answer shows the save-failed toast and is logged, not an unhandled rejection', async () => {
  useSession.setState({ demo: false, lang: 'en', state: null });
  mockUseInbox.mockReturnValue({ data: [row({ id: 5, kind: 'paylater_question', title: 'Is Klarna Bank AB a pay-later provider?', actions: [{ key: 'paylater-yes', label: 'Yes', yes: true }, { key: 'paylater-no', label: 'No', yes: false }] })] });
  const logged = jest.spyOn(log, 'error').mockImplementation(() => undefined);
  mockAnswer.mockRejectedValueOnce(new Error('database is locked'));
  const { getByTestId } = await render(<Inbox />);
  await fireEvent.press(getByTestId('alert-5-paylater-yes'));
  await act(async () => { await Promise.resolve(); });
  expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again.");
  expect(logged).toHaveBeenCalledWith('inbox.answer failed', expect.stringContaining('database is locked'));
  logged.mockRestore();
  useSession.setState({ demo: true });
});

test('a failed acknowledge still opens the route, then toasts and logs', async () => {
  useSession.setState({ demo: false, lang: 'en', state: null });
  useOverlay.setState({ toast: null });
  mockUseInbox.mockReturnValue({ data: [row({ id: 7, title: 'New fixed cost', link: '/plan' })] });
  const logged = jest.spyOn(log, 'error').mockImplementation(() => undefined);
  mockAck.mockRejectedValueOnce(new Error('database is locked'));
  const { getByText } = await render(<Inbox />);
  await fireEvent.press(getByText('New fixed cost'));
  await act(async () => { await Promise.resolve(); });
  expect(mockPush).toHaveBeenCalledWith('/plan');
  expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again.");
  expect(logged).toHaveBeenCalledWith('inbox.acknowledge failed', expect.stringContaining('database is locked'));
  logged.mockRestore();
  useSession.setState({ demo: true });
});

test('a failed mute toasts and logs instead of the muted-until line', async () => {
  useSession.setState({ demo: false, lang: 'en', state: null });
  useOverlay.setState({ toast: null });
  mockUseInbox.mockReturnValue({ data: [row({ id: 9, title: 'Over budget' })] });
  const logged = jest.spyOn(log, 'error').mockImplementation(() => undefined);
  mockMute.mockRejectedValueOnce(new Error('database is locked'));
  const { getByText } = await render(<Inbox />);
  await fireEvent(getByText('Over budget'), 'longPress');
  await act(async () => { await Promise.resolve(); });
  expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again.");
  expect(logged).toHaveBeenCalledWith('inbox.mute failed', expect.stringContaining('database is locked'));
  logged.mockRestore();
  useSession.setState({ demo: true });
});

test('an alert stored with an old route opens its current screen', async () => {
  useSession.setState({ demo: false, lang: 'en', state: null });
  mockUseInbox.mockReturnValue({ data: [row({ id: 5, title: 'Over budget', link: '/insights/category/uiteten' })] });
  const { getByText } = await render(<Inbox />);
  await fireEvent.press(getByText('Over budget'));
  expect(mockPush).toHaveBeenCalledWith('/money/category/uiteten');
});

describe('settling up with a member (Clarity C8)', () => {
  const recorded = row({ id: 21, kind: 'settle_recorded', title: '€45.00 from Sara recorded as settled', link: '/plan/shared', read: true, actions: [{ key: 'not-from', label: 'Not from Sara', yes: false }] });
  const asked = row({ id: 22, kind: 'settle_question', title: '€86.40 came in on 12 Sep', link: '/plan/shared', actions: [{ key: 'yes', label: 'Yes', yes: true }, { key: 'no', label: 'No', yes: false }] });
  const open = async (demo: boolean, state: string | null = null) => {
    useSession.setState({ demo, lang: 'en', state });
    useOverlay.setState({ toast: null });
    mockUseInbox.mockReturnValue({ data: [asked, recorded] });
    return render(<Inbox />);
  };

  test('what the app recorded: its text opens Shared, its link takes it back; the message is what is owed then', async () => {
    mockAnswer.mockClear();
    const r = await open(false);
    await fireEvent.press(r.getByText('€45.00 from Sara recorded as settled'));
    expect(mockPush).toHaveBeenCalledWith('/plan/shared');
    expect(mockAnswer).not.toHaveBeenCalled();
    mockAnswer.mockResolvedValueOnce('⁨Sara⁩ owes you €131.40' as never);
    await fireEvent.press(r.getByText('Not from Sara'));
    await act(async () => { await Promise.resolve(); });
    expect(mockAnswer).toHaveBeenCalledWith({ alertId: 21, yes: false });
    expect(useOverlay.getState().toast?.text).toBe('⁨Sara⁩ owes you €131.40');
  });

  test('two taps on Yes answer once; the row itself is no button', async () => {
    mockAnswer.mockClear();
    const r = await open(false);
    let done: () => void = () => undefined;
    mockAnswer.mockImplementationOnce((() => new Promise<void>((ok) => { done = ok; })) as never);
    await fireEvent.press(r.getByText('Yes'));
    await fireEvent.press(r.getByText('Yes'));
    expect(mockAnswer).toHaveBeenCalledTimes(1);
    await act(async () => { done(); await Promise.resolve(); });
    await fireEvent.press(r.getByText('€86.40 came in on 12 Sep'));
    expect(mockPush).not.toHaveBeenCalled();
  });

  test('the demo frames answer with the messages of the prototype and write nothing', async () => {
    mockAnswer.mockClear();
    const r = await open(true, 'settled');
    expect(r.getByTestId('screen-inbox-settled')).toBeTruthy();
    for (const [label, said] of [['Yes', "You're even"], ['No', '⁨Sara⁩ owes you €86.40'], ['Not from Sara', '⁨Sara⁩ owes you €131.40']]) {
      await fireEvent.press(r.getByText(label));
      expect(useOverlay.getState().toast?.text).toBe(said);
    }
    expect(mockAnswer).not.toHaveBeenCalled();
    expect((await open(true, 'shareEnded')).getByTestId('screen-inbox-share-ended')).toBeTruthy();
  });
});
