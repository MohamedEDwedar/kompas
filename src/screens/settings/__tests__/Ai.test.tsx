import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import { Ai } from '../Ai';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import type { Db } from '@/data/db';

// Task 4 (mail triage spec §3.3): Settings → AI's "Snelle e-mailcontrole (TypeSafe Jev)" section. The rest of the
// screen is covered in src/screens/__tests__/Settings.test.tsx.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
const mockKeys = new Map<string, string>();
const mockSetApiKey = jest.fn(async (id: string, k: string | null) => { if (k) mockKeys.set(id, k); else mockKeys.delete(id); });
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: (id: string, k: string | null) => mockSetApiKey(id, k),
}));
const mockClipboard = jest.fn(async () => '');
jest.mock('expo-clipboard', () => ({ getStringAsync: () => mockClipboard() }));
const mockSystemOne = jest.fn();
jest.mock('@/integrations/typesafe/client', () => ({ ...jest.requireActual('@/integrations/typesafe/client'), systemOne: (...a: unknown[]) => mockSystemOne(...a) }));
const { TypeSafeAuthError } = jest.requireActual('@/integrations/typesafe/client');

const KEY = 'ts-live-abcdef123456';

beforeEach(() => {
  mockDb = makeTestDb().db;
  mockKeys.clear();
  mockSetApiKey.mockClear();
  mockClipboard.mockReset();
  mockSystemOne.mockReset();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});

async function show() {
  let r!: Awaited<ReturnType<typeof render>>;
  await act(async () => { r = await render(withQueryClient(<Ai />)); });
  return r;
}
// The switch's knob animates over dur.row after its value changes; let it finish inside act.
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 300)); });
const switchOf = (r: Awaited<ReturnType<typeof show>>) => r.getByLabelText('Check all mail for appointments and actions');

test('demo: no key ("not set"), the switch is off and disabled, the test asks for a key first', async () => {
  useSession.setState({ demo: true });
  const r = await show();
  expect(r.getByText('Quick mail check (TypeSafe Jev)')).toBeTruthy();
  expect(r.getByText('Key')).toBeTruthy();
  expect(r.getByText('not set')).toBeTruthy();
  expect(r.getByText('Paste')).toBeTruthy();
  expect(r.getByText('Sender, subject and the start of the text (without personal details) go to TypeSafe.')).toBeTruthy();
  expect(switchOf(r).props.accessibilityState).toMatchObject({ checked: false, disabled: true });
  for (const hidden of ['Forget', 'Key refused', 'This key is not valid']) expect(r.queryByText(hidden)).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Test connection')); });
  expect(useOverlay.getState().toast?.text).toBe('Paste a key first');
  expect(mockSystemOne).not.toHaveBeenCalled();
});

test('without a key the switch is disabled and pressing it stores nothing', async () => {
  const r = await show();
  await waitFor(() => expect(r.getByText('not set')).toBeTruthy());
  expect(switchOf(r).props.accessibilityState).toMatchObject({ checked: false, disabled: true });
  await act(async () => { fireEvent.press(switchOf(r)); });
  expect(await getSetting(mockDb, 'mailTriage')).toBeNull();
});

test('pasting a key stores it with setApiKey("typesafe", key); the switch comes on-able and switches on', async () => {
  mockClipboard.mockResolvedValue(`  ${KEY}\n`);
  const r = await show();
  await act(async () => { fireEvent.press(r.getByText('Paste')); });
  expect(mockSetApiKey).toHaveBeenCalledWith('typesafe', KEY);
  await waitFor(() => expect(r.getByText('ts-••••3456')).toBeTruthy());
  expect(r.getByText('Forget')).toBeTruthy();
  expect(switchOf(r).props.accessibilityState).toMatchObject({ checked: false, disabled: false });
  await act(async () => { fireEvent.press(switchOf(r)); });
  expect(await getSetting(mockDb, 'mailTriage')).toBe(true);
  await waitFor(() => expect(switchOf(r).props.accessibilityState).toMatchObject({ checked: true }));
  await settle();
});

test('a pasted text that is not a key is not stored and the screen says so', async () => {
  mockClipboard.mockResolvedValue('twee woorden');
  const r = await show();
  await act(async () => { fireEvent.press(r.getByText('Paste')); });
  expect(mockSetApiKey).not.toHaveBeenCalled();
  expect(r.getByText('This key is not valid')).toBeTruthy();
});

test('Forget removes the key and turns the check off', async () => {
  mockKeys.set('typesafe', KEY);
  await setSetting(mockDb, 'mailTriage', true);
  const r = await show();
  await waitFor(() => expect(r.getByText('Forget')).toBeTruthy());
  await act(async () => { fireEvent.press(r.getByText('Forget')); });
  expect(mockSetApiKey).toHaveBeenCalledWith('typesafe', null);
  await waitFor(() => expect(r.getByText('not set')).toBeTruthy());
  expect(await getSetting(mockDb, 'mailTriage')).toBe(false);
  await settle();
});

test('Test connection asks one tiny question and toasts per result', async () => {
  mockKeys.set('typesafe', KEY);
  const r = await show();
  await waitFor(() => expect(r.getByText('ts-••••3456')).toBeTruthy());

  mockSystemOne.mockResolvedValueOnce({ ok: { type: 'noul', noul: 0.97 } });
  await act(async () => { fireEvent.press(r.getByText('Test connection')); });
  expect(mockSystemOne).toHaveBeenCalledTimes(1);
  const [, key, req] = mockSystemOne.mock.calls[0];
  expect(key).toBe(KEY);
  expect(req.state).toEqual({ text: 'test' });
  expect(Object.keys(req.questions)).toEqual(['ok']);
  expect(req.questions.ok.type).toBe('noul');
  expect(useOverlay.getState().toast?.text).toBe('Connection works');

  mockSystemOne.mockRejectedValueOnce(new Error('typesafe 500'));
  await act(async () => { fireEvent.press(r.getByText('Test connection')); });
  expect(useOverlay.getState().toast?.text).toBe('No connection');
  expect(r.queryByText('Key refused')).toBeNull();

  mockSystemOne.mockRejectedValueOnce(new TypeSafeAuthError('typesafe 401'));
  await act(async () => { fireEvent.press(r.getByText('Test connection')); });
  expect(useOverlay.getState().toast?.text).toBe('Key refused');
  expect(await getSetting(mockDb, 'mailTriage.keyRefused')).toBe(true);
  await waitFor(() => expect(r.getByText('Key refused')).toBeTruthy()); // the meta line under the section
});

test('a refused key shows "Key refused"; a new key clears it', async () => {
  mockKeys.set('typesafe', KEY);
  await setSetting(mockDb, 'mailTriage.keyRefused', true);
  const r = await show();
  await waitFor(() => expect(r.getByText('Key refused')).toBeTruthy());
  await act(async () => { fireEvent.press(r.getByText('Forget')); });
  mockClipboard.mockResolvedValue('ts-live-zzzzzz999999');
  await waitFor(() => expect(r.getByText('Paste')).toBeTruthy());
  await act(async () => { fireEvent.press(r.getByText('Paste')); });
  await waitFor(() => expect(r.queryByText('Key refused')).toBeNull());
  expect(await getSetting(mockDb, 'mailTriage.keyRefused')).toBe(false);
});

test.each([
  ['nl', ['Snelle e-mailcontrole (TypeSafe Jev)', 'Sleutel', 'niet ingesteld', 'Plakken', 'Test verbinding', 'Alle e-mail controleren op afspraken en acties', 'Afzender, onderwerp en het begin van de tekst (zonder persoonsgegevens) gaan naar TypeSafe.']],
  ['en', ['Quick mail check (TypeSafe Jev)', 'Key', 'not set', 'Paste', 'Test connection', 'Check all mail for appointments and actions', 'Sender, subject and the start of the text (without personal details) go to TypeSafe.']],
  ['ar', ['فحص سريع للبريد (TypeSafe Jev)', 'المفتاح', 'غير مُعدّ', 'لصق', 'اختبار الاتصال', 'فحص كل البريد بحثًا عن المواعيد والمهام', 'يُرسَل المرسل والموضوع وبداية النص (دون بيانات شخصية) إلى TypeSafe.']],
] as const)('the section reads in %s', async (lang, texts) => {
  useSession.setState({ lang, demo: true });
  const r = await show();
  for (const text of texts) expect(r.getByText(text)).toBeTruthy();
});
