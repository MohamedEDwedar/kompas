import type { ReactNode } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import type { Db } from '@/data/db';
import { shareMembers, shareOutbox } from '@/data/schema';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';
import { settleQueries } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { createHousehold } from '@/sharing/household';
import { newMemberKeyPair } from '@/sharing/crypto';
import { addMember, getHousehold, sharedTypes } from '@/sharing/repo';
import { Sheet } from '../../Sheet';
import { ShareCarrier } from '../ShareCarrier';
import { ShareCreate } from '../ShareCreate';
import { ShareImport } from '../ShareImport';
import { ShareItem } from '../ShareItem';
import { MemberRow } from '../../MemberRow';
import { ShareMember } from '../ShareMember';
import { SharePair } from '../SharePair';
import { ShareSend } from '../ShareSend';
import { ShareTypes } from '../ShareTypes';

// Sharing sheets: create a household, choose what to share, how changes travel, send the file, one member, one shared item.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
let mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => mockStore.get(k) ?? null,
  set: async (k: string, v: string) => { mockStore.set(k, v); },
  delete: async (k: string) => { mockStore.delete(k); },
}) }));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
const mockPick = jest.fn();
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (...a: unknown[]) => mockPick(...a) }));
const mockExport = jest.fn();
const mockImport = jest.fn();
jest.mock('@/sharing/carriers/registry', () => ({ ...jest.requireActual('@/sharing/carriers/registry'), exportChanges: (...a: unknown[]) => mockExport(...a), importFile: (...a: unknown[]) => mockImport(...a) }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-10-04T10:00:00.000Z')) };
});

const NOW = new Date('2026-10-04T10:00:00.000Z');
let client: QueryClient;
beforeEach(() => {
  mockDb = makeTestDb().db;
  mockStore = new Map();
  mockExport.mockReset();
  mockPush.mockReset();
  mockImport.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterEach(() => useOverlay.getState().hideToast());
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

async function renderSheet(node: ReactNode) {
  const r = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)}</QueryClientProvider>);
  await settleQueries(client);
  return r;
}
async function household() {
  await createHousehold(mockDb, 'Thuis', 'Mohamed', NOW);
  await addMember(mockDb, { id: 'a'.repeat(32), name: 'Sara', color: 'vers', publicKey: Buffer.from(newMemberKeyPair().publicKey).toString('base64'), joinedAt: NOW.toISOString() });
}

test('Create waits for both names, then makes the household and goes on to Choose what to share', async () => {
  const r = await renderSheet(<ShareCreate />);
  const create = r.getByText('Create');
  await fireEvent.press(create);
  expect(await getHousehold(mockDb)).toBeNull(); // disabled: nothing typed yet
  await fireEvent.changeText(r.getByLabelText('Household name'), 'Thuis');
  await fireEvent.changeText(r.getByLabelText('Your name here'), 'Mohamed');
  await fireEvent.press(r.getByText('Create'));
  await waitFor(async () => expect((await getHousehold(mockDb))?.name).toBe('Thuis'));
  expect((await mockDb.select().from(shareMembers))[0].name).toBe('Mohamed');
  expect(useOverlay.getState().sheet?.id).toBe('share-types');
});

describe('Share with a partner', () => {
  test('without a household "Show my code" asks for the two names first, and then shows the code; nothing to type a code in, and no link to send', async () => {
    const r = await renderSheet(<SharePair />);
    for (const text of ['Share with a partner', 'No account and no server. What you share goes from phone to phone, encrypted.', 'Your partner scans it', 'Both phones need the newest version of Kompas.']) expect(r.getByText(text)).toBeTruthy();
    expect([r.queryByText('Type a code'), r.queryByText('Send a link')]).toEqual([null, null]);
    await fireEvent.press(r.getByText('Show my code'));
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-create', props: { invite: true } });
    await r.unmount();
    const c = await renderSheet(<ShareCreate invite />);
    await fireEvent.changeText(c.getByLabelText('Household name'), 'Thuis');
    await fireEvent.changeText(c.getByLabelText('Your name here'), 'Mohamed');
    await fireEvent.press(c.getByText('Create'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/settings/household/invite'));
    expect(useOverlay.getState().sheet).toBeNull(); // no "Choose what to share" in between
  });

  test('in a household it goes to the code at once; the other two choices are the scanner and a file', async () => {
    await createHousehold(mockDb, 'Thuis', 'Mohamed', NOW);
    const r = await renderSheet(<SharePair />);
    await fireEvent.press(r.getByText('Show my code'));
    expect(mockPush).toHaveBeenLastCalledWith('/settings/household/invite');
    await fireEvent.press(r.getByText('Scan the code on the other phone'));
    expect(mockPush).toHaveBeenLastCalledWith('/settings/household/join');
    mockPick.mockResolvedValue({ canceled: true, assets: null });
    await fireEvent.press(r.getByText('Open an invite file'));
    await waitFor(() => expect(mockPick).toHaveBeenCalled());
  });
});

test('the switches start off, Save stores the ones switched on, and they are still on after reopening', async () => {
  await household();
  let r = await renderSheet(<ShareTypes />);
  expect(r.getAllByRole('switch').map((s) => s.props.accessibilityState.checked)).toEqual([false, false, false, false, false]);
  await fireEvent.press(r.getByLabelText('Wishes'));
  await fireEvent.press(r.getByLabelText('To-dos you typed'));
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect([...(await sharedTypes(mockDb))].filter((t) => t !== 'split' && t !== 'settle').sort()).toEqual(['task', 'wish']));
  await r.unmount();
  r = await renderSheet(<ShareTypes />);
  expect(r.getByLabelText('Wishes').props.accessibilityState.checked).toBe(true);
  expect(r.getByLabelText('Receipts').props.accessibilityState.checked).toBe(false);
});

test.each([
  ['en', 'Choose what to share', 'Save'],
  ['nl', 'Kies wat je deelt', 'Opslaan'],
  ['ar', 'اختر ما تشاركه', 'حفظ'],
] as [Lang, string, string][])('the demo switches in %s: lists, wishes and purchases on', async (lang, title, save) => {
  await seedDemo(mockDb, null);
  useSession.setState({ lang, demo: true });
  const r = await renderSheet(<ShareTypes />);
  expect(r.getByText(title)).toBeTruthy();
  expect(r.getByText(save)).toBeTruthy();
  expect(r.getAllByRole('switch').map((s) => s.props.accessibilityState.checked)).toEqual([true, true, true, false, false]);
});

test('the carrier pick lists only the enabled carriers outside the demo, and the prototype four in it', async () => {
  await household();
  let r = await renderSheet(<ShareCarrier />);
  expect(r.getAllByRole('radio')).toHaveLength(1);
  expect(r.getByText('Share file')).toBeTruthy();
  expect(r.queryByText('Google Drive')).toBeNull();
  await r.unmount();
  await seedDemo(mockDb, null);
  useSession.setState({ demo: true });
  r = await renderSheet(<ShareCarrier />);
  expect(r.getAllByRole('radio')).toHaveLength(4);
});

test('Send file exports through the file carrier and closes; a phone without a key says so', async () => {
  await household();
  await mockDb.insert(shareOutbox).values({ id: 'o1', record: JSON.stringify({ entity: { type: 'wish', shareId: 'w1' } }), createdAt: 'x' });
  useOverlay.setState({ sheet: { id: 'share-send' } });
  mockExport.mockResolvedValueOnce({ uri: 'file:///cache/share/kompas.kompas', mime: 'x', name: 'kompas.kompas' });
  const r = await renderSheet(<ShareSend />);
  expect(r.getByText('1 change for ⁨Sara⁩')).toBeTruthy();
  expect(r.getByText('Wishes')).toBeTruthy();
  await fireEvent.press(r.getByText('Send file'));
  await waitFor(() => expect(mockExport).toHaveBeenCalledTimes(1));
  expect(mockExport.mock.calls[0][0]).toBe(mockDb);
  expect(mockExport.mock.calls[0][1]).toBeInstanceOf(Date);
  await waitFor(() => expect(useOverlay.getState().sheet).toBeNull());
  useOverlay.setState({ sheet: { id: 'share-send' }, toast: null });
  mockExport.mockResolvedValueOnce(null);
  await fireEvent.press(r.getByText('Send file'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe("Couldn't make the file. Try again."));
});

test.each([
  ['en', '3 changes for \u2068Sara\u2069', 'Shared costs', '2 changes', 'Settle-ups', 'Nothing new.'],
  ['nl', '3 wijzigingen voor \u2068Sara\u2069', 'Gedeelde kosten', '2 wijzigingen', 'Afrekeningen', 'Niets nieuws.'],
] as [Lang, string, string, string, string, string][])('C8: Send changes names a shared cost and a settle-up that wait (%s)', async (lang, total, costs, two, settles, nothing) => {
  await household();
  useSession.setState({ lang });
  await mockDb.insert(shareOutbox).values(([['split', 's1'], ['split', 's2'], ['settle', 'p1']] as const).map(([type, shareId], i) => ({ id: `o${i}`, record: JSON.stringify({ entity: { type, shareId } }), createdAt: 'x' })));
  const r = await renderSheet(<ShareSend />);
  expect(r.getByText(total)).toBeTruthy();
  expect(r.getByText(costs)).toBeTruthy();
  expect(r.getByText(two)).toBeTruthy();
  expect(r.getByText(settles)).toBeTruthy();
  expect(r.queryByText(nothing)).toBeNull();
});

test('a member: Save renames and recolours; Remove asks first, then removes with a new key', async () => {
  await household();
  const id = 'a'.repeat(32);
  useOverlay.setState({ sheet: { id: 'share-member' } });
  const r = await renderSheet(<ShareMember memberId={id} name="Sara" hue="vers" seen="2 min ago" />);
  expect(r.getByText('last seen 2 min ago')).toBeTruthy();
  await fireEvent.changeText(r.getByLabelText('Name'), 'Sara K');
  await fireEvent.press(r.getByLabelText('Indigo')); // U8: a colour's name, not its slug
  await fireEvent.press(r.getByText('Save'));
  await waitFor(async () => expect((await mockDb.select().from(shareMembers)).find((m) => m.id === id)).toMatchObject({ name: 'Sara K', color: 'koffie' }));
  useOverlay.setState({ sheet: { id: 'share-member' } });
  await fireEvent.press(r.getByText('Remove from household'));
  const d = useOverlay.getState().dialog!;
  expect(d.props!.title).toBe('Remove ⁨Sara⁩?');
  expect(useOverlay.getState().sheet).toBeNull();
  expect((await mockDb.select().from(shareMembers)).find((m) => m.id === id)!.removedAt).toBeNull(); // nothing yet
  await act(async () => { await (d.props!.actions as { onPress: () => Promise<void> }[])[1].onPress(); });
  await waitFor(async () => expect((await mockDb.select().from(shareMembers)).find((m) => m.id === id)!.removedAt).not.toBeNull());
  expect((await getHousehold(mockDb))!.keyGen).toBe(2);
});

// Found on two emulators: a joiner who has not typed a name is stored as "Member", and the sheet pre-filled that, so typing "Mia" saved "MemberMia".
test('my own unnamed row starts with an empty name field (a placeholder, not the stored default), so a typed name is not appended', async () => {
  await household();
  const id = 'b'.repeat(32);
  const r = await renderSheet(<ShareMember memberId={id} name="Member" hue="brand" me seen={null} />);
  const field = r.getByLabelText('Name');
  expect(field.props.value).toBe('');
  expect(field.props.placeholder).toBe('Your name here');
  await fireEvent.changeText(field, 'Mia');
  expect(r.getByLabelText('Name').props.value).toBe('Mia');
});

test('my own row has no Remove', async () => {
  const r = await renderSheet(<ShareMember memberId="me" name="Mohamed" hue="brand" me seen={null} />);
  expect(r.getByText('this phone')).toBeTruthy();
  expect(r.queryByText('Remove from household')).toBeNull();
});

test('a shared item (the frame): who added and changed it, and the Private switch', async () => {
  const r = await renderSheet(<ShareItem />);
  expect(r.getByText('Added by')).toBeTruthy();
  expect(r.getByText('Last changed by')).toBeTruthy();
  expect(r.getByLabelText('Private').props.accessibilityState?.checked).toBeFalsy();
  await fireEvent.press(r.getByLabelText('Private'));
  expect(r.getByLabelText('Private').props.accessibilityState?.checked).toBe(true);
});

// Gate fix R-H (U2, U6, U14): Edit goes to the row's own editor (a route or a sheet), is hidden when there is none, and the
// facts appear only once they are loaded.
test('Edit opens a purchase screen by route and a goal sheet by id', async () => {
  await household();
  useOverlay.setState({ sheet: { id: 'share-item' } });
  let r = await renderSheet(<ShareItem type="purchase" localId={5} edit={{ route: '/money/transactions' }} />);
  await fireEvent.press(r.getByText('Edit'));
  expect(mockPush).toHaveBeenCalledWith('/money/transactions');
  expect(useOverlay.getState().sheet).toBeNull();
  await r.unmount();
  useOverlay.setState({ sheet: { id: 'share-item' } });
  r = await renderSheet(<ShareItem type="goal" localId={5} edit={{ sheet: 'goal', props: { edit: { id: 5 } } }} />);
  await fireEvent.press(r.getByText('Edit'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'goal', props: { edit: { id: 5 } } });
});

test('a row with no editor has no Edit button; the demo frame keeps it', async () => {
  await household();
  let r = await renderSheet(<ShareItem type="goal" localId={5} />);
  expect(r.queryByText('Edit')).toBeNull();
  await r.unmount();
  r = await renderSheet(<ShareItem />);
  expect(r.getByText('Edit')).toBeTruthy();
});

test('while the row loads there are no empty "by" rows', async () => {
  await household();
  // Hold the row's facts until the loading state is checked: an unheld query can resolve inside render on a busy machine.
  const markers = require('@/sharing/markers');
  const actual = markers.shareView;
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const spy = jest.spyOn(markers, 'shareView').mockImplementationOnce(async (...a: unknown[]) => { await gate; return actual(...a); });
  const r = await render(<QueryClientProvider client={client}>{withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><ShareItem type="wish" localId={1} /></Sheet>)}</QueryClientProvider>);
  expect(spy).toHaveBeenCalled();
  expect(r.queryByText('Added by')).toBeNull();
  release();
  await waitFor(() => expect(r.getByText('Added by')).toBeTruthy());
  spy.mockRestore();
});

test('a real member is named neutrally in the sheets', async () => {
  await household();
  const r = await renderSheet(<ShareMember memberId={'a'.repeat(32)} name="Sara" hue="vers" seen="2 min ago" />);
  await fireEvent.press(r.getByText('Remove from household'));
  expect(useOverlay.getState().dialog!.props!.body).toBe('They keep what they already have and get nothing new. A new key is made for everyone else.');
  expect(r.getByText('A new key is made for the others. They keep what they already have and get nothing new.')).toBeTruthy();
});

// U12: "Apply and send mine back" hands over to the Send sheet (the frame) and names the sender inside a first-strong isolate.
test('Apply and send mine back applies the file, then opens the Send sheet; the sender sits in an isolate', async () => {
  await household();
  mockImport.mockResolvedValue({});
  useOverlay.setState({ sheet: { id: 'share-import' } });
  const r = await renderSheet(<ShareImport uri="file:///x.kompas" name="Sara" rows={[{ area: 'wish', count: 1 }]} />);
  expect(r.getByText('Changes from ⁨Sara⁩')).toBeTruthy();
  await fireEvent.press(r.getByText('Apply and send mine back'));
  await waitFor(() => expect(useOverlay.getState().sheet?.id).toBe('share-send'));
  expect(mockImport).toHaveBeenCalledTimes(1);
  expect(mockExport).not.toHaveBeenCalled(); // Send file in that sheet does the export
});

// U9: a member row is one button with one label.
test('a member row reads as one button: name, chip and sub line together', async () => {
  const r = await render(<MemberRow name="Mohamed" hue="brand" chip="you" sub="this phone" onPress={() => undefined} />);
  expect(r.getByRole('button', { name: 'Mohamed, you, this phone' })).toBeTruthy();
});

// R-G (U3): the Send sheet of a leaver exports first, and only then wipes this phone.
test('leaving: Send file exports, then leaves; a failed export keeps the household', async () => {
  await household();
  const order: string[] = [];
  mockExport.mockImplementation(async () => { order.push(`export:${(await getHousehold(mockDb)) ? 'still-a-member' : 'wiped'}`); return { uri: 'x', mime: 'x', name: 'x' }; });
  useOverlay.setState({ sheet: { id: 'share-send' } });
  const r = await renderSheet(<ShareSend leaving="Thuis" />);
  expect(r.getByText('Send the file so the others get the new key.')).toBeTruthy();
  mockExport.mockResolvedValueOnce(null);
  await fireEvent.press(r.getByText('Send file'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe("Couldn't make the file. Try again."));
  expect(await getHousehold(mockDb)).not.toBeNull();
  useOverlay.setState({ sheet: { id: 'share-send' }, toast: null });
  await fireEvent.press(r.getByText('Send file'));
  await waitFor(async () => expect(await getHousehold(mockDb)).toBeNull());
  expect(order).toEqual(['export:still-a-member']);
  expect(useOverlay.getState().toast?.text).toMatch(/You left/);
});
