import type { ReactNode } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import type { Db } from '@/data/db';
import { shareHousehold, shareMembers } from '@/data/schema';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { color } from '@theme';
import { addMember, createHouseholdRow, getHousehold, sharedTypes, setSharedType } from '@/sharing/repo';
import { noteProblem } from '@/sharing/problems';
import { registry } from '@/sharing/carriers/registry';
import { createList } from '@/data/repos/shopping';
import { setSetting } from '@/data/repos/settings';
import { setSplit } from '@/data/repos/split';
import { setShared } from '@/sharing/shareTarget';
import { settleQueries } from '@/test-utils/query';
import { Sharing } from '../Sharing';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true, replace: jest.fn() }) }));
const mockRotation = jest.fn();
const mockLeft = jest.fn();
jest.mock('@/sharing/household', () => {
  const a = jest.requireActual('@/sharing/household');
  return { ...a, leaveRotation: (...x: unknown[]) => mockRotation(...x), leaveHousehold: (...x: unknown[]) => { mockLeft(...x); return a.leaveHousehold(...x); } };
});
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
const NOW = new Date('2026-10-04T10:00:00.000Z');
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  const now = () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-10-04T10:00:00.000Z'));
  return { ...actual, useClock: now, getClock: () => now };
});

let client: QueryClient;
beforeEach(() => {
  mockDb = makeTestDb().db;
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light', themeMode: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockPush.mockClear();
});
afterEach(() => useOverlay.getState().hideToast());
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' }));

const wrap = (ui: ReactNode) => <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
async function renderScreen() {
  const r = await render(wrap(<Sharing />));
  await waitFor(() => expect(r.getByTestId(/^screen-settings-sharing/)).toBeTruthy(), { timeout: 8000 });
  return r;
}
async function household() {
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: 'me', now: NOW });
  await addMember(mockDb, { id: 'me', name: 'Mohamed', color: 'brand', publicKey: 'AAAA', joinedAt: '2026-10-01T00:00:00.000Z' });
  await addMember(mockDb, { id: 'sara', name: 'Sara', color: 'vers', publicKey: 'AAAA', joinedAt: '2026-10-02T00:00:00.000Z' });
  await mockDb.update(shareMembers).set({ lastSeenAt: '2026-10-04T09:58:00.000Z' });
}

test('no household: the instruction with Create a household, and a way in for the second phone', async () => {
  const r = await renderScreen();
  expect(r.getByText('Household')).toBeTruthy();
  await fireEvent.press(r.getByText('Create a household'));
  expect(useOverlay.getState().sheet?.id).toBe('share-create');
  expect(r.queryByText('Join with a code')).toBeNull(); // there is no code to type
  expect(r.getByText('No account and no server. What you share goes from phone to phone, encrypted.')).toBeTruthy();
  await fireEvent.press(r.getByText('Scan the code on the other phone'));
  expect(mockPush).toHaveBeenCalledWith('/settings/household/join');
  expect(r.queryByText('Leave household')).toBeNull();
});

test('a household: its card, the members with last seen, the switches (default off) and the share-file carrier', async () => {
  await household();
  await setSharedType(mockDb, 'wish', true);
  await mockDb.update(shareHousehold).set({ lastSyncAt: '2026-10-04T08:14:00.000Z' });
  const r = await renderScreen();
  expect(r.getByText('Thuis')).toBeTruthy();
  expect(r.getByText('2 members · end-to-end encrypted')).toBeTruthy();
  expect(r.getByText('you')).toBeTruthy();
  expect(r.getByText('this phone')).toBeTruthy();
  expect(r.getByText('last file today 11:58')).toBeTruthy(); // the share file carries no presence: the member's last file
  expect(r.getAllByText('off')).toHaveLength(4);
  expect(r.getAllByText('on')).toHaveLength(1);
  expect(r.getByText('Share file')).toBeTruthy();
  expect(r.queryByText('last file today 10:14')).toBeNull(); // whether it arrived is what the line under the household says
  expect(r.getByText("Waiting for ⁨Sara⁩'s phone")).toBeTruthy(); // nothing was ever heard from it
  expect(r.queryByText('Same Wi-Fi')).toBeNull(); // only the enabled carriers outside the demo
  expect(r.getByText('Split and settle up')).toBeTruthy(); // a real household has the row; with nothing owed it has no value
  expect(r.queryByText(/owes you/)).toBeNull();
  await fireEvent.press(r.getByText('Sara'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-member', props: { memberId: 'sara', name: 'Sara', me: false, seen: '2 min ago' } });
  await fireEvent.press(r.getByText('Add a member'));
  expect(mockPush).toHaveBeenCalledWith('/settings/household/invite');
  await fireEvent.press(r.getByText('Default share'));
  expect(mockPush).toHaveBeenLastCalledWith('/settings/household/defaults');
});

test('lists that are shared one at a time: Settings says how many, not "on" (E-8)', async () => {
  await household();
  const list = (name: string) => createList(mockDb, { name, rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['ah'] }, NOW);
  const [a, b] = [await list('Week'), await list('Party')];
  await setShared(mockDb, { kind: 'list', id: a }, true, {}, NOW);
  let r = await renderScreen();
  expect(r.getByText('One list is shared')).toBeTruthy();
  await r.unmount();
  await setShared(mockDb, { kind: 'list', id: b }, true, {}, NOW);
  client.clear();
  r = await renderScreen();
  expect(r.getByText('2 lists are shared')).toBeTruthy();
});

test('Leave household asks first, and only the dialog\'s Leave leaves', async () => {
  await household();
  const r = await renderScreen();
  await fireEvent.press(r.getByText('Leave household'));
  const d = useOverlay.getState().dialog!;
  expect(d.id).toBe('share-leave');
  expect(d.props!.title).toBe('Leave household?');
  expect(d.props!.body).toBe('What you owe each other is then no longer on this phone, only on the other phones. You get no new changes.');
  expect(d.props!.lead).toBeUndefined(); // nothing was ever shared
  expect((d.props!.actions as { label: string; autofocus?: boolean }[]).map((a) => [a.label, !!a.autofocus])).toEqual([['Cancel', true], ['Leave', false]]);
  expect(await getHousehold(mockDb)).not.toBeNull();
  await act(async () => { await (d.props!.actions as { onPress: () => Promise<void> }[])[1].onPress(); });
  await waitFor(async () => expect(await getHousehold(mockDb)).toBeNull());
  expect(useOverlay.getState().toast?.text).toMatch(/You left/);
});

test('Leave household starts with what is owed, one line for each member with a balance', async () => {
  const ME = 'a'.repeat(32), SARA = 'b'.repeat(32), CAS = 'c'.repeat(32);
  await createHouseholdRow(mockDb, { name: 'Thuis', myMemberId: ME, now: NOW });
  for (const [id, name, day] of [[ME, 'Mohamed', '01'], [SARA, 'Sara', '02']] as const) await addMember(mockDb, { id, name, color: 'vers', publicKey: 'AAAA', joinedAt: `2026-08-${day}T00:00:00.000Z` });
  await setSplit(mockDb, { kind: 'commitment', attachedId: 7, label: 'Rent', amountCents: 120000, payerId: ME, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' }, NOW);
  const lead = async () => {
    client.clear();
    const r = await renderScreen();
    await settleQueries(client);
    await fireEvent.press(r.getByText('Leave household'));
    const said = useOverlay.getState().dialog!.props!.lead;
    await r.unmount();
    return said;
  };
  expect(await lead()).toBe('⁨Sara⁩ owes you €600.00');
  await addMember(mockDb, { id: CAS, name: 'Cas', color: 'koffie', publicKey: 'AAAA', joinedAt: '2026-08-03T00:00:00.000Z' });
  expect(await lead()).toBe('⁨Sara⁩ owes you €400.00\n⁨Cas⁩ owes you €400.00');
});

// R-G (U3): over the share file the rotation goes out first; nothing is wiped until the Send sheet has exported.
test('Leave over the share file rotates, hands over to the Send sheet and wipes nothing yet', async () => {
  await household();
  mockRotation.mockReset().mockResolvedValue(true);
  mockLeft.mockClear();
  const r = await renderScreen();
  await fireEvent.press(r.getByText('Leave household'));
  const d = useOverlay.getState().dialog!;
  await act(async () => { await (d.props!.actions as { onPress: () => Promise<void> }[])[1].onPress(); });
  await waitFor(() => expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-send', props: { leaving: 'Thuis' } }));
  expect(mockRotation).toHaveBeenCalledTimes(1);
  expect(mockLeft).not.toHaveBeenCalled();
  expect(await getHousehold(mockDb)).not.toBeNull();
});

test('no problems, no banners', async () => {
  await household();
  const r = await renderScreen();
  expect(r.getByTestId('screen-settings-sharing')).toBeTruthy();
  expect(r.queryByText(/could not be opened/)).toBeNull();
  expect(r.queryByText(/sign in again/)).toBeNull();
});

test('real problems: a file that could not be opened and a carrier that needs signing in, with the prototype wording', async () => {
  await household();
  await noteProblem(mockDb, { file: true });
  await noteProblem(mockDb, { carrier: { id: 'drive', error: 'auth' } });
  const r = await renderScreen();
  expect(r.getByTestId('screen-settings-sharing-error')).toBeTruthy();
  expect(r.getByText(/Sara.*'s last file could not be opened\./)).toBeTruthy();
  expect(r.getByText('It was made with an old key. Ask her to send it again.')).toBeTruthy();
  expect(r.getByText('Google Drive needs you to sign in again.')).toBeTruthy();
  expect(r.getByText('Nothing is lost. Changes wait on this phone.')).toBeTruthy();
  await fireEvent.press(r.getByText('Details'));
  expect(useOverlay.getState().sheet?.id).toBe('share-import-error');
});

test('with three members the file problem names no one in particular', async () => {
  await household();
  await addMember(mockDb, { id: 'cal', name: 'Cal', color: 'koffie', publicKey: 'AAAA', joinedAt: '2026-10-03T00:00:00.000Z' });
  await noteProblem(mockDb, { file: true });
  const r = await renderScreen();
  expect(r.getByText("A member's last file could not be opened.")).toBeTruthy();
});

test('changes waiting for the other member', async () => {
  await household();
  await mockDb.run(require('drizzle-orm').sql`insert into share_outbox (id, record, created_at) values ('a', '{"entity":{"type":"wish","shareId":"w"}}', 'x')`);
  const r = await renderScreen();
  expect(r.getByText(/1 change is waiting for .*Sara.*\./)).toBeTruthy();
  await fireEvent.press(r.getByText('Send'));
  expect(useOverlay.getState().sheet?.id).toBe('share-send');
});

test('the line under the household: synced once her file named my last one; with a problem only the banner speaks', async () => {
  await household();
  await setSetting(mockDb, 'share.sent', { ids: ['b1'], at: '2026-10-04T08:00:00.000Z' });
  await setSetting(mockDb, 'share.peer.sara', { got: ['b1'], at: '2026-10-04T07:00:00.000Z' });
  let r = await renderScreen();
  expect(r.getByText('Synced 3 h ago')).toBeTruthy();
  expect(r.queryByText('Send')).toBeNull();
  await r.unmount();
  client.clear();
  await setSetting(mockDb, 'share.problem.file', true);
  r = await renderScreen();
  expect(r.getAllByText("⁨Sara⁩'s last file could not be opened.")).toHaveLength(1);
  expect(r.queryByTestId('sync-line')).toBeNull();
});

test.each([
  ['en', 'Household', 'Members', 'Send changes', 'Leave household'],
  ['nl', 'Huishouden', 'Personen', 'Wijzigingen sturen', 'Huishouden verlaten'],
  ['ar', 'الأسرة', 'الأعضاء', 'إرسال التغييرات', 'مغادرة الأسرة'],
] as [Lang, string, string, string, string][])('the demo household in %s: Thuis, Mohamed and Sara, the prototype rows', async (lang, title, members, send, leave) => {
  await seedDemo(mockDb, null);
  useSession.setState({ lang, demo: true });
  const r = await renderScreen();
  expect(r.getByText(title)).toBeTruthy();
  expect(r.getByText(members)).toBeTruthy();
  expect(r.getByText(send)).toBeTruthy();
  expect(r.getByText(leave)).toBeTruthy();
  expect(r.getByText('Thuis')).toBeTruthy();
  expect(r.getByText('Mohamed')).toBeTruthy();
  expect(r.getByText('Sara')).toBeTruthy();
  if (lang === 'en') {
    expect(r.getByText('last seen 2 min ago')).toBeTruthy();
    expect(r.getByText('12 changes are waiting for ⁨Sara⁩.')).toBeTruthy();
    expect(r.getByText('Same Wi-Fi')).toBeTruthy();
    expect(r.getByText('Shared costs')).toBeTruthy();
  }
  if (lang === 'ar') expect(r.getByText(/١٢/)).toBeTruthy(); // the waiting count in Arabic-Indic digits
});

test('the demo problems state shows the banners and the carriers that need attention', async () => {
  await seedDemo(mockDb, null);
  useSession.setState({ demo: true, state: 'error' });
  const r = await renderScreen();
  expect(r.getByText("Sara's last file could not be opened.")).toBeTruthy();
  expect(r.getByText('Google Drive needs you to sign in again.')).toBeTruthy();
  expect(r.getByText('sign-in expired')).toBeTruthy();
});

test('the demo with no household (first run) is the empty state', async () => {
  await seedDemo(mockDb, 'empty');
  useSession.setState({ demo: true, state: 'empty' });
  const r = await renderScreen();
  expect(r.getByText('Create a household')).toBeTruthy();
});

test('dark: the screen takes the dark paper', async () => {
  await household();
  useSession.setState({ theme: 'dark' });
  const r = await renderScreen();
  const style = r.getByTestId(/^screen-settings-sharing/).props.style;
  expect(JSON.stringify(style)).toContain(color.dark.paper);
});

test('switches stay what was stored', async () => {
  await household();
  await setSharedType(mockDb, 'goal', true);
  expect([...(await sharedTypes(mockDb))].filter((t) => t !== 'split' && t !== 'settle')).toEqual(['goal']); // split and settle are always on
});

describe('Sync now nearby', () => {
  afterEach(() => jest.restoreAllMocks());
  const fake = (syncNow: () => Promise<unknown>) => ({ id: 'wifi', start: jest.fn(async () => undefined), stop: jest.fn(), syncNow: jest.fn(syncNow) });

  test('hidden while nearby sync is not available (config off)', async () => {
    await household();
    const r = await renderScreen();
    await waitFor(() => expect(r.getByText('Members')).toBeTruthy());
    expect(r.queryByText('Sync now nearby')).toBeNull();
  });

  test('shown when available: starts, shows its states on tap, and stops on unmount', async () => {
    await household();
    const peer = fake(async () => ({ peers: 1, sent: 2, received: 1, rejected: 0, areas: new Set() }));
    jest.spyOn(registry, 'nearby').mockReturnValue(peer as never);
    const r = await renderScreen();
    expect(r.getByText('Phones on the same Wi-Fi sync directly')).toBeTruthy();
    await waitFor(() => expect(peer.start).toHaveBeenCalled());
    await fireEvent.press(r.getByText('Sync now nearby'));
    await waitFor(() => expect(r.getByText('Synced 3 changes')).toBeTruthy());
    await r.unmount();
    expect(peer.stop).toHaveBeenCalled();
  });

  test('no household phone found', async () => {
    await household();
    jest.spyOn(registry, 'nearby').mockReturnValue(fake(async () => ({ peers: 0, sent: 0, received: 0, rejected: 0, areas: new Set() })) as never);
    const r = await renderScreen();
    await fireEvent.press(r.getByText('Sync now nearby'));
    await waitFor(() => expect(r.getByText('No household phone found nearby')).toBeTruthy());
  });

  test('the demo shows the row from the prototype', async () => {
    useSession.setState({ demo: true });
    await seedDemo(mockDb, null);
    const r = await renderScreen();
    expect(r.getByText('Sync now nearby')).toBeTruthy();
  });
});
