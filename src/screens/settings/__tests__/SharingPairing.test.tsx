import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { shareMembers } from '@/data/schema';
import { useOverlay } from '@/state/overlay';
import { usePairing } from '@/state/pairing';
import { useSession, type Lang } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';
import { memoryCarrier } from '@/sharing/carriers/memory';
import { confirmJoin, confirmPairing, createHousehold, joinFromQr, pendingJoin, inviteCode } from '@/sharing/household';
import { inviteLink, parseInviteLink } from '@/sharing/inviteLink';
import { getHousehold } from '@/sharing/repo';
import { SharingInvite } from '../SharingInvite';
import { SharingJoin } from '../SharingJoin';
import { SharingConfirm } from '../SharingConfirm';

// Pairing: the inviter's QR and code, the joiner's scanner, and Check the code on both phones. Two phones are two databases and
// two key stores in one process; `on` points the shared mocks at one of them.
const mockReplace = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: mockBack, canGoBack: () => true, replace: mockReplace }) }));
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
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (...a: unknown[]) => mockPick(...a) }));
let mockCarrier = memoryCarrier();
const mockExport = jest.fn(async () => ({ uri: 'file:///x.kompas', mime: 'x', name: 'x.kompas' }));
const mockInvite = jest.fn(async () => ({ uri: 'file:///i.kompas', mime: 'x', name: 'i.kompas' }));
const mockOpen = jest.fn();
jest.mock('@/sharing/carriers/registry', () => ({
  ...jest.requireActual('@/sharing/carriers/registry'),
  registry: { carriers: () => [mockCarrier], carrierById: () => mockCarrier, defaultCarrier: () => mockCarrier },
  householdCarrier: async () => mockCarrier,
  exportChanges: (...a: unknown[]) => (mockExport as (...x: unknown[]) => unknown)(...a),
  exportInvite: (...a: unknown[]) => (mockInvite as (...x: unknown[]) => unknown)(...a),
  openIncoming: (...a: unknown[]) => mockOpen(...a),
}));
const mockPick = jest.fn();
let mockScan: ((e: { data: string }) => void) | undefined;
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [{ granted: true }, jest.fn()], CameraView: (p: { onBarcodeScanned: (e: { data: string }) => void }) => { mockScan = p.onBarcodeScanned; return null; } }));
jest.mock('@/hooks/useScan', () => ({ useScan: () => ({ mountCamera: true, granted: true }) }));
jest.mock('@/components/QrCode', () => ({ QrCode: ({ value }: { value?: string }) => require('react').createElement(require('react-native').Text, { testID: 'qr' }, value ?? 'demo') }));
let mockSkew = 0; // ms the screens' clock runs ahead, to let an invite lapse without waiting ten minutes
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date(Date.now() + mockSkew) }));

type Phone = { db: Db; store: Map<string, string> };
const phone = (): Phone => ({ db: makeTestDb().db, store: new Map() });
const on = (p: Phone) => { mockDb = p.db; mockStore = p.store; };
let owner: Phone, guest: Phone, client: QueryClient;
const NOW = () => new Date();

beforeEach(async () => {
  owner = phone(); guest = phone(); mockCarrier = memoryCarrier();
  on(owner);
  await createHousehold(owner.db, 'Thuis', 'Mohamed', NOW());
  client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  usePairing.setState({ current: null, invite: null });
  mockReplace.mockClear(); mockBack.mockClear(); mockScan = undefined; mockSkew = 0; mockExport.mockClear(); mockInvite.mockClear(); mockOpen.mockReset(); mockPick.mockReset();
});
afterEach(() => useOverlay.getState().hideToast());
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

const shell = (ui: React.ReactNode) => <QueryClientProvider client={client}>{withSafeArea(ui)}</QueryClientProvider>;
// The code on the screen is the invite as a link (C8, P-14), so that the phone's own camera opens Kompas with it.
const payloadOf = (r: { getByTestId: (id: string) => { children: unknown[] } }) => { const link = String(r.getByTestId('qr').children[0]); expect(link).toMatch(/^kompas:\/\/join\?p=/); return parseInviteLink(link)!; };

test('the invite shows the QR and the code to compare; after its ten minutes it greys out and New invite replaces it', async () => {
  const r = await render(shell(<SharingInvite />));
  await waitFor(() => expect(r.getByTestId('qr')).toBeTruthy());
  expect(JSON.parse(payloadOf(r))).toMatchObject({ householdId: expect.any(String), inviterPublicKey: expect.any(String), nonce: expect.any(String) });
  expect(r.getByText('Confirmation code')).toBeTruthy();
  expect(r.getByText('Send the invite as a file')).toBeTruthy();
  const first = payloadOf(r);
  mockSkew = 11 * 60_000;
  await waitFor(() => expect(r.getByText('This invite expired.')).toBeTruthy(), { timeout: 4000 }); // the screen's clock is now past the ten minutes
  expect(r.queryByText('Confirmation code')).toBeNull();
  mockSkew = 0;
  await fireEvent.press(r.getByText('New invite'));
  await waitFor(() => expect(r.queryByText('This invite expired.')).toBeNull());
  expect(payloadOf(r)).not.toBe(first);
});

test('the other phone connecting moves the inviter on to Check the code, with the same six digits', async () => {
  const r = await render(shell(<SharingInvite />));
  await waitFor(() => expect(r.getByTestId('qr')).toBeTruthy());
  const payload = payloadOf(r);
  on(guest);
  const joined = await joinFromQr(guest.db, payload, 'Sara', mockCarrier, NOW());
  on(owner);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/household/confirm'), { timeout: 4000 });
  expect(usePairing.getState().current).toMatchObject({ role: 'inviter', code: joined.code, name: 'Sara' });
});

test('the scanner hands a scanned invite to the pairing and goes to Check the code; a stranger\'s code is refused', async () => {
  on(owner);
  const inv = await inviteCode(owner.db, NOW());
  on(guest);
  const r = await render(shell(<SharingJoin />));
  expect(r.queryByText('Simulate a scan')).toBeNull(); // the prototype's own chip is not in the app
  expect(r.getByText("Scan the code on the other person's phone")).toBeTruthy();
  await act(async () => { mockScan!({ data: 'https://example.com' }); });
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe("This isn't a Kompas invite."));
  expect(mockReplace).not.toHaveBeenCalled();
  await new Promise((d) => setTimeout(d, 1600)); // the cool-down after a refused code
  await act(async () => { mockScan!({ data: inviteLink(inv.qrPayload) }); });
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/household/confirm'));
  expect(usePairing.getState().current).toMatchObject({ role: 'joiner' });
  expect(usePairing.getState().current!.code).toMatch(/^\d{6}$/);
});

test('the code of a phone on an older version, the bare payload, is read too', async () => {
  const inv = await inviteCode(owner.db, NOW());
  on(guest);
  await render(shell(<SharingJoin />));
  await act(async () => { mockScan!({ data: inv.qrPayload }); });
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/household/confirm'));
});

// An invite that was opened (the phone's own camera, a file) asks first: any web page can open a kompas:// address (P-14).
describe('an invite that was opened', () => {
  const opened = async () => { const inv = await inviteCode(owner.db, NOW()); on(guest); usePairing.getState().open(inv.qrPayload); return inv; };

  test('it asks, and nothing is made or queued before Join; Join tapped twice joins once', async () => {
    await opened();
    const r = await render(shell(<SharingJoin />));
    await waitFor(() => expect(r.getByTestId('screen-sharing-join-ask')).toBeTruthy());
    expect(r.getByText('Join this household?')).toBeTruthy();
    expect(r.getByText('Only go on when you know whose invite this is.')).toBeTruthy();
    expect(mockScan).toBeUndefined(); // no camera behind it
    expect([[...mockCarrier.files.keys()], guest.store.size]).toEqual([[], 0]);
    const join = r.getByText('Join');
    await act(async () => { fireEvent.press(join); fireEvent.press(join); });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/household/confirm'));
    expect([...mockCarrier.files.keys()].filter((k) => k.startsWith('pair-join-'))).toHaveLength(1);
    expect(usePairing.getState()).toMatchObject({ invite: null, current: { role: 'joiner' } });
  });

  test('the question keeps the tab bar, only the camera takes the whole screen', async () => {
    const onCamera = jest.fn();
    await opened();
    const asks = await render(shell(<SharingJoin onCamera={onCamera} />));
    await waitFor(() => expect(asks.getByTestId('screen-sharing-join-ask')).toBeTruthy());
    expect(onCamera).not.toHaveBeenCalled();
    await asks.unmount();
    usePairing.getState().forget();
    const scans = await render(shell(<SharingJoin onCamera={onCamera} />));
    expect(onCamera.mock.calls).toEqual([[true]]);
    await scans.unmount();
    expect(onCamera.mock.calls).toEqual([[true], [false]]);
  });

  test('Cancel forgets it', async () => {
    await opened();
    const r = await render(shell(<SharingJoin />));
    await fireEvent.press(await r.findByText('Cancel'));
    expect(usePairing.getState().invite).toBeNull();
    expect([[...mockCarrier.files.keys()], guest.store.size]).toEqual([[], 0]);
  });

  test('one that is older than ten minutes says so, and is forgotten', async () => {
    await opened();
    mockSkew = 11 * 60_000;
    const r = await render(shell(<SharingJoin />));
    await fireEvent.press(await r.findByText('Join'));
    await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('This invite expired.'));
    expect(usePairing.getState().invite).toBeNull();
    expect(mockReplace).not.toHaveBeenCalledWith('/settings/household/confirm');
  });

  test('on a phone that is in a household there is no question, only the way there', async () => {
    const inv = await inviteCode(owner.db, NOW());
    usePairing.getState().open(inv.qrPayload);
    const r = await render(shell(<SharingJoin />));
    await waitFor(() => expect(r.getByTestId('screen-sharing-join-ask-member')).toBeTruthy());
    expect(r.getByText('You are already in a household.')).toBeTruthy();
    expect(r.getByText('To join another one, leave this one first.')).toBeTruthy();
    expect(r.queryByText('Join')).toBeNull();
    await fireEvent.press(r.getByText('To your household'));
    expect(mockReplace).toHaveBeenCalledWith('/settings/household');
    expect(usePairing.getState().invite).toBeNull();
  });
});

test('both phones: Yes, it matches seals the key; the joiner then joins and sets their name', async () => {
  on(owner);
  const inv = await inviteCode(owner.db, NOW());
  on(guest);
  const joined = await joinFromQr(guest.db, inv.qrPayload, 'Sara', mockCarrier, NOW());
  on(owner);
  const pend = (await pendingJoin(owner.db, mockCarrier, NOW()))!;
  expect(pend.code).toBe(joined.code);
  // inviter
  usePairing.setState({ current: { role: 'inviter', code: pend.code, pendingId: pend.pendingId, name: pend.name } });
  let r = await render(shell(<SharingConfirm />));
  expect(r.getByText('Check the code')).toBeTruthy();
  expect(r.getByText(`${pend.code.slice(0, 3)} ${pend.code.slice(3)}`)).toBeTruthy();
  expect([...mockCarrier.files.keys()].filter((k) => k.startsWith('pair-key-'))).toEqual([]); // nothing secret before the answer
  await fireEvent.press(r.getByText('Yes, it matches'));
  await waitFor(async () => expect((await owner.db.select().from(shareMembers)).map((m) => m.name).sort()).toEqual(['Mohamed', 'Sara']));
  expect(mockReplace).toHaveBeenCalledWith('/settings/household');
  expect(useOverlay.getState().toast?.text).toMatch(/Sara.*joined.*Thuis/);
  await r.unmount();
  // joiner
  on(guest);
  usePairing.setState({ current: { role: 'joiner', code: joined.code } });
  mockReplace.mockClear();
  r = await render(shell(<SharingConfirm />));
  await fireEvent.press(r.getByText('Yes, it matches'));
  await waitFor(() => expect(r.getByText('Waiting for the other phone')).toBeTruthy());
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/household'), { timeout: 5000 });
  expect((await getHousehold(guest.db))?.name).toBe('Thuis');
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-member', props: { me: true } });
});

test('No, cancel on the inviter sends nothing and spends the invite; on the joiner it forgets the pairing', async () => {
  on(owner);
  const inv = await inviteCode(owner.db, NOW());
  on(guest);
  const joined = await joinFromQr(guest.db, inv.qrPayload, 'Sara', mockCarrier, NOW());
  on(owner);
  const pend = (await pendingJoin(owner.db, mockCarrier, NOW()))!;
  usePairing.setState({ current: { role: 'inviter', code: pend.code, pendingId: pend.pendingId, name: pend.name } });
  let r = await render(shell(<SharingConfirm />));
  await fireEvent.press(r.getByText('No, cancel'));
  await waitFor(() => expect(useOverlay.getState().toast?.text).toBe('Pairing cancelled'));
  expect((await owner.db.select().from(shareMembers)).map((m) => m.name)).toEqual(['Mohamed']);
  expect([...mockCarrier.files.keys()]).toEqual([]); // the join message is deleted, no key was posted
  await r.unmount();
  on(guest);
  usePairing.setState({ current: { role: 'joiner', code: joined.code } });
  r = await render(shell(<SharingConfirm />));
  await fireEvent.press(r.getByText('No, cancel'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/household'));
  expect(await confirmPairing(guest.db, joined.code, mockCarrier, NOW())).toBe(false); // nothing pending any more
  expect(await getHousehold(guest.db)).toBeNull();
});

test.each([
  ['en', 'Check the code', 'Yes, it matches'],
  ['nl', 'Controleer de code', 'Ja, hij klopt'],
  ['ar', 'تحقق من الرمز', 'نعم، متطابق'],
] as [Lang, string, string][])('the demo confirm screen in %s', async (lang, title, yes) => {
  useSession.setState({ lang, demo: true });
  const r = await render(shell(<SharingConfirm />));
  expect(r.getByText(title)).toBeTruthy();
  expect(r.getByText(yes)).toBeTruthy();
  expect(r.getByText('482 913')).toBeTruthy();
});

test('the demo invite is the prototype\'s: Sara scans, the code 482 913; expired dims it', async () => {
  useSession.setState({ demo: true });
  let r = await render(shell(<SharingInvite />));
  expect(r.getByText('Sara scans this code with Kompas on her phone.')).toBeTruthy();
  expect(r.getByText('482 913')).toBeTruthy();
  await r.unmount();
  useSession.setState({ state: 'expired' });
  r = await render(shell(<SharingInvite />));
  expect(r.getByText('This invite expired.')).toBeTruthy();
  expect(r.getByText('New invite')).toBeTruthy();
});

// The share file is a manual carrier: nothing moves until a file is sent, so the screens send the file at each step.
const manual = () => { mockCarrier = { ...memoryCarrier('file'), manual: true } as typeof mockCarrier; };

test('over the share file the joiner sends the reply as soon as the screen opens, can send it again, and finishes when the welcome is in', async () => {
  manual();
  on(owner);
  const inv = await inviteCode(owner.db, NOW());
  on(guest);
  const joined = await joinFromQr(guest.db, inv.qrPayload, 'Sara', mockCarrier, NOW());
  usePairing.setState({ current: { role: 'joiner', code: joined.code } });
  const r = await render(shell(<SharingConfirm />));
  await waitFor(() => expect(mockExport).toHaveBeenCalledTimes(1)); // the reply file, before any question (U5)
  await waitFor(() => expect(r.getByText('Yes, it matches')).toBeTruthy());
  await fireEvent.press(r.getByText('Yes, it matches'));
  expect(mockExport).toHaveBeenCalledTimes(1);
  expect(r.getByText('Waiting for the other phone')).toBeTruthy();
  expect(r.getByText('Open the file the other phone sends back to finish joining.')).toBeTruthy();
  await fireEvent.press(r.getByText('Send the reply again'));
  await waitFor(() => expect(mockExport).toHaveBeenCalledTimes(2));
  // the owner's side: reads the join message, confirms, and the welcome lands in the same inbox
  on(owner);
  const pend = (await pendingJoin(owner.db, mockCarrier, NOW()))!;
  await confirmJoin(owner.db, pend.pendingId, mockCarrier, NOW());
  on(guest);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/household'), { timeout: 5000 });
  expect((await getHousehold(guest.db))?.name).toBe('Thuis');
});

test("over the share file the inviter's Yes sends the welcome file", async () => {
  manual();
  on(owner);
  const inv = await inviteCode(owner.db, NOW());
  on(guest);
  await joinFromQr(guest.db, inv.qrPayload, 'Sara', mockCarrier, NOW());
  on(owner);
  const pend = (await pendingJoin(owner.db, mockCarrier, NOW()))!;
  usePairing.setState({ current: { role: 'inviter', code: pend.code, pendingId: pend.pendingId, name: pend.name } });
  const r = await render(shell(<SharingConfirm />));
  await fireEvent.press(r.getByText('Yes, it matches'));
  await waitFor(() => expect(mockExport).toHaveBeenCalledTimes(1));
  expect((await owner.db.select().from(shareMembers)).map((m) => m.name).sort()).toEqual(['Mohamed', 'Sara']);
});

test('the invite as a file is written from the open invite', async () => {
  manual();
  const r = await render(shell(<SharingInvite />));
  await waitFor(() => expect(r.getByTestId('qr')).toBeTruthy());
  await fireEvent.press(r.getByText('Send the invite as a file'));
  await waitFor(() => expect(mockInvite).toHaveBeenCalledTimes(1));
  expect((mockInvite.mock.calls[0] as unknown[])[1]).toBe(payloadOf(r));
  expect(useOverlay.getState().toast?.text).not.toBe('Not available yet');
});

test("the scanner's file button opens an invite file, and that asks before it joins", async () => {
  manual();
  on(owner);
  const inv = await inviteCode(owner.db, NOW());
  on(guest);
  mockPick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///invite.kompas', name: 'invite.kompas' }] });
  mockOpen.mockResolvedValue({ kind: 'invite', payload: inv.qrPayload });
  const r = await render(shell(<SharingJoin />));
  await fireEvent.press(r.getByLabelText('Invite file'));
  await waitFor(() => expect(r.getByText('Join this household?')).toBeTruthy());
  expect(usePairing.getState().current).toBeNull();
  await fireEvent.press(r.getByText('Join'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/settings/household/confirm'));
  expect(usePairing.getState().current).toMatchObject({ role: 'joiner' });
  expect(useOverlay.getState().toast?.text).not.toBe('Not available yet');
});

test("a reply file opened on the inviter's phone goes straight to Check the code", async () => {
  manual();
  const { handleIncoming } = require('@/hooks/pairingFlow') as typeof import('@/hooks/pairingFlow');
  const router = { replace: jest.fn(), push: jest.fn(), back: jest.fn() };
  handleIncoming({ kind: 'join-request', code: '123456', pendingId: 'p', name: 'Sara' }, router as never, 'en');
  expect(router.replace).toHaveBeenCalledWith('/settings/household/confirm');
  expect(usePairing.getState().current).toEqual({ role: 'inviter', code: '123456', pendingId: 'p', name: 'Sara' });
  handleIncoming({ kind: 'stored' }, router as never, 'en');
  expect(useOverlay.getState().toast?.text).toBe('Nothing new.');
  handleIncoming({ kind: 'expired' }, router as never, 'en'); // the answer came after the ten minutes
  expect(useOverlay.getState().toast).toMatchObject({ text: 'This invite expired.', action: { label: 'New invite' } });
  useOverlay.getState().toast!.action!.onPress();
  expect(router.replace).toHaveBeenCalledWith('/settings/household/invite');
  handleIncoming({ error: 'unreadable' }, router as never, 'en');
  expect(useOverlay.getState().sheet?.id).toBe('share-import-error');
});

// U5: over the file the joiner cannot compare digits the inviter has not shown yet, so the question waits for the reply file.
test('over the share file the joiner is not asked to compare until the reply file is out', async () => {
  manual();
  on(owner);
  const inv = await inviteCode(owner.db, NOW());
  on(guest);
  const joined = await joinFromQr(guest.db, inv.qrPayload, 'Sara', mockCarrier, NOW());
  usePairing.setState({ current: { role: 'joiner', code: joined.code } });
  let release: () => void = () => undefined;
  mockExport.mockImplementationOnce(() => new Promise((res) => { release = () => res({ uri: 'file:///x.kompas', mime: 'x', name: 'x' }); }));
  const r = await render(shell(<SharingConfirm />));
  await waitFor(() => expect(mockExport).toHaveBeenCalledTimes(1));
  expect(r.queryByText('Yes, it matches')).toBeNull();
  expect(r.getByText('Send the file to the other phone first. It shows the same six digits once it opens the file.')).toBeTruthy();
  await act(async () => { release(); });
  await waitFor(() => expect(r.getByText('Yes, it matches')).toBeTruthy());
  expect(r.getByText('Does the other phone show the same six digits?')).toBeTruthy();
});

test('over the share file the invite says where the code comes from, and that the file is for one person', async () => {
  manual();
  const r = await render(shell(<SharingInvite />));
  await waitFor(() => expect(r.getByTestId('qr')).toBeTruthy());
  expect(r.getByText('Open the file the other phone sends to see the code.')).toBeTruthy();
  expect(r.getByText('Send the invite only to the person you are adding, not to a household.')).toBeTruthy();
});

// U11: an invite opened on a phone that already has a household says so instead of "No connection".
test('an invite on a phone that is already in a household is told so', async () => {
  const { startJoin } = require('@/hooks/pairingFlow') as typeof import('@/hooks/pairingFlow');
  on(owner);
  const inv = await inviteCode(owner.db, NOW());
  expect(await startJoin(inv.qrPayload, 'en')).toBe('You are already in a household.'); // the owner's phone has one
});
