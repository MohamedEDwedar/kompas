import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { settings, shareMembers } from '@/data/schema';
import { translationStore } from '@/data/repos/textTranslations';
import { keyState, monthKey, setKeyState, translateTexts } from '@/integrations/translate';
import { log } from '@/lib/log';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { newCalls, translateFetch, type Calls, type Fakes } from '@/test-utils/translateFetch';
import type { Db } from '@/data/db';

// Settings → Assistant → Translation (kompas-ui-spec.md §5.56). Only the fake server below is asked, never Google.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, k: string | null) => { if (k) mockKeys.set(id, k); else mockKeys.delete(id); },
}));
const mockClipboard = jest.fn(async () => '');
jest.mock('expo-clipboard', () => ({ getStringAsync: () => mockClipboard() }));
let mockNet = { isConnected: true, isInternetReachable: true };
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => mockNet) }));
const mockReset = jest.fn();
jest.mock('@/services/translate/lazy', () => ({ ...jest.requireActual('@/services/translate/lazy'), resetLazy: () => mockReset() }));
import { Translation } from '../Translation';

const KEY = 'AIza-made-up-key_1234';
const NAMES = ['Noor de Wit', 'نور دي ويت'];
const realFetch = global.fetch;
let calls: Calls;
const google = (f: Fakes['google']) => { global.fetch = translateFetch({ google: f }, calls); };
const offline = (async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;

beforeEach(() => {
  mockDb = makeTestDb().db;
  mockKeys.clear();
  mockClipboard.mockReset().mockResolvedValue(`  ${KEY}\n`);
  mockReset.mockClear();
  mockNet = { isConnected: true, isInternetReachable: true };
  calls = newCalls();
  google({ translate: () => 'Rent September' });
  log.clear();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterAll(() => { global.fetch = realFetch; useSession.setState({ lang: 'en', demo: false, state: null }); });

type R = Awaited<ReturnType<typeof render>>;
async function show(): Promise<R> {
  let r!: R;
  await act(async () => { r = await render(withQueryClient(<Translation />)); });
  await waitFor(() => expect(r.getByText('Google key')).toBeTruthy());
  return r;
}
const press = (r: R, label: string) => act(async () => { fireEvent.press(r.getByText(label)); });
const toast = () => useOverlay.getState().toast?.text;
type DialogProps = { title: string; body: string; actions: { label: string; autofocus?: boolean; variant: string; onPress: () => void }[] };
const dialog = () => useOverlay.getState().dialog as { id: string; props: DialogProps } | null;
const choose = (label: string) => act(async () => { dialog()!.props.actions.find((a) => a.label === label)!.onPress(); });
const withKey = async (state: 'new' | 'works' | 'refused' = 'works') => { mockKeys.set('google-translate', KEY); await setKeyState(mockDb, state); };
const withNames = () => setSetting(mockDb, 'translate.names', NAMES);
const damage = () => mockDb.insert(settings).values({ key: 'translate.names', value: '["Noor de Wit","Emr', updatedAt: 't' });
const order = (r: R, ...labels: string[]) => { const all = JSON.stringify(r.toJSON()); return labels.map((l) => all.indexOf(l)); };

describe('without a key', () => {
  test('first what Google can read, then the names, then the six steps, then the key; no switch, no test, no removing', async () => {
    const r = await show();
    expect(r.getByTestId('screen-settings-translation-setup')).toBeTruthy();
    const at = order(r, 'What Google can read', 'Never sent for translation', 'How to get a key', 'Google key');
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(r.getByText('No names yet')).toBeTruthy();
    expect(r.getByText('not set')).toBeTruthy();
    expect(r.getByText('Copy the key and paste it here.')).toBeTruthy();
    for (const none of ['Translate bank and receipt texts', 'Test translation', 'Remove key and names', 'The key is not tested yet']) expect(r.queryByText(none)).toBeNull();
  });

  test('S-27: without names Paste asks for them first; nothing is stored and nothing is sent', async () => {
    const r = await show();
    await press(r, 'Paste');
    expect(dialog()?.id).toBe('translation-nonames');
    expect(dialog()!.props.title).toBe('No names yet');
    expect(dialog()!.props.actions.map((a) => [a.label, !!a.autofocus])).toEqual([['Add', true], ['Skip', false]]);
    expect([mockKeys.size, calls.google.length]).toEqual([0, 0]);
    await choose('Add');
    expect([useOverlay.getState().dialog, useOverlay.getState().sheet?.id]).toEqual([null, 'translation-names']);
    expect([mockKeys.size, calls.google.length]).toEqual([0, 0]);
  });

  test('Skip saves the key and tests it at once with the one constant; the page then has the switch and the test', async () => {
    const r = await show();
    await press(r, 'Paste');
    await choose('Skip');
    await waitFor(() => expect(toast()).toBe('Translation works'));
    expect(useOverlay.getState().dialog).toBeNull();
    expect(calls.google.map((c) => c.q)).toEqual([['Huur september']]);
    expect([mockKeys.get('google-translate'), await keyState(mockDb)]).toEqual([KEY, 'works']);
    await waitFor(() => expect(r.getByText('•••• 1234')).toBeTruthy());
    expect(r.getByTestId('screen-settings-translation')).toBeTruthy();
    expect(r.getByText('Test translation')).toBeTruthy();
    expect(r.getByText('14 of 450,000 characters used this month')).toBeTruthy();
    expect(r.getByText('No names yet')).toBeTruthy(); // the warning stays
    expect(mockReset).toHaveBeenCalled();
  });

  test('with names on the list Paste does not ask', async () => {
    await withNames();
    const r = await show();
    expect(r.getByText('2')).toBeTruthy();
    expect(r.queryByText('No names yet')).toBeNull();
    await press(r, 'Paste');
    await waitFor(() => expect(toast()).toBe('Translation works'));
    expect(dialog()).toBeNull();
  });
});

test('a pasted text that is no key is not stored and not sent, and the key that was there stays', async () => {
  await withKey();
  await withNames();
  for (const text of ['two words', '', 'clé']) {
    mockClipboard.mockResolvedValue(text);
    const r = await show();
    await press(r, 'Paste');
    await waitFor(() => expect(r.getByText('This key is not valid')).toBeTruthy());
    expect([mockKeys.get('google-translate'), await keyState(mockDb), calls.google.length]).toEqual([KEY, 'works', 0]);
    await r.unmount();
  }
});

test('S-3: what the test says, as a toast and as a banner; until one works nothing else is sent', async () => {
  await withKey('new');
  await withNames();
  const r = await show();
  expect(r.getByText('The key is not tested yet')).toBeTruthy();
  google({ status: 403, message: 'Daily Limit Exceeded' });
  await press(r, 'Test translation');
  await waitFor(() => expect(toast()).toBe("Google's limit is reached, try again later"));
  expect(r.getByText('The key is not tested yet')).toBeTruthy();
  global.fetch = offline;
  await press(r, 'Test');
  await waitFor(() => expect(toast()).toBe('No connection'));
  google({ status: 403, message: 'API key not valid.' });
  await press(r, 'Test');
  await waitFor(() => expect(toast()).toBe('Google refused: check key and billing'));
  await waitFor(() => expect(r.getByText('Google refused: check key and billing')).toBeTruthy());
  expect(r.getByText('How to get a key')).toBeTruthy(); // the steps show again
  expect(r.queryByText('The key is not tested yet')).toBeNull();
  google({ translate: () => 'Rent September' });
  await press(r, 'Test');
  await waitFor(() => expect(toast()).toBe('Translation works'));
  await waitFor(() => expect(r.queryByText('Google refused: check key and billing')).toBeNull());
  expect(new Set(calls.google.flatMap((c) => c.q))).toEqual(new Set(['Huur september']));
});

test('S-43: the switch is the setting; off says what that means, and the texts that waited are looked at again', async () => {
  await withKey();
  const r = await show();
  const sw = () => r.getByLabelText('Translate bank and receipt texts');
  expect(sw().props.accessibilityState).toMatchObject({ checked: true });
  expect(r.queryByText('Nothing is sent. Texts stay as they came in.')).toBeNull();
  await act(async () => { fireEvent.press(sw()); });
  await waitFor(() => expect(r.getByText('Nothing is sent. Texts stay as they came in.')).toBeTruthy());
  expect([await getSetting(mockDb, 'translate.mode'), sw().props.accessibilityState.checked]).toEqual(['original', false]);
  await act(async () => { fireEvent.press(sw()); });
  await waitFor(() => expect(sw().props.accessibilityState.checked).toBe(true));
  expect(await getSetting(mockDb, 'translate.mode')).toBe('mine');
  expect(mockReset).toHaveBeenCalledTimes(2);
  await act(async () => { await new Promise((done) => setTimeout(done, 300)); }); // the knob's animation
});

test('the names: the first of the list and how many, the household named only when there is one; the row opens the list', async () => {
  await withKey();
  await setSetting(mockDb, 'translate.names', ['Noor de Wit', 'Adam de Wit', 'Emre', 'Fatma']);
  let r = await show();
  expect(r.getByText('Noor de Wit · Adam de Wit · Emre')).toBeTruthy();
  expect(r.getByText('4')).toBeTruthy();
  expect(r.queryByText('Everyone in your household is on the list already.')).toBeNull();
  await press(r, 'Names');
  expect(useOverlay.getState().sheet?.id).toBe('translation-names');
  await r.unmount();
  await mockDb.insert(shareMembers).values({ id: 'a', name: 'Yusuf', color: 'c1', publicKey: 'k', joinedAt: 't' });
  r = await show();
  expect(r.getByText('Everyone in your household is on the list already.')).toBeTruthy();
});

test('S-32: a list that cannot be read: the page says so, asks for it again and says nothing of the household; the test of the key works', async () => {
  await withKey();
  await damage();
  await mockDb.insert(shareMembers).values({ id: 'a', name: 'Yusuf', color: 'c1', publicKey: 'k', joinedAt: 't' });
  const r = await show();
  expect(r.getByText('Kompas cannot read your list of names')).toBeTruthy();
  expect(r.getByText('Cannot be read')).toBeTruthy();
  expect(r.queryByText('Everyone in your household is on the list already.')).toBeNull();
  await press(r, 'Test translation');
  await waitFor(() => expect(toast()).toBe('Translation works'));
  await press(r, 'Write the list');
  expect(useOverlay.getState().sheet?.id).toBe('translation-names');
});

test('one banner at a time: names, refused, not tested, limit, no connection', async () => {
  const BANNERS = ['Kompas cannot read your list of names', 'Google refused: check key and billing', 'The key is not tested yet', "This month's limit is reached", 'No connection'];
  const seen = async (n: number) => {
    const r = await show();
    await waitFor(() => expect(BANNERS.map((b) => !!r.queryByText(b))).toEqual(BANNERS.map((_, i) => i === n)));
    await r.unmount();
  };
  mockNet = { isConnected: false, isInternetReachable: false };
  await withKey('refused');
  await damage();
  const month = monthKey(new Date());
  await setSetting(mockDb, month, 449_950);
  await seen(0);
  await withNames();
  await seen(1);
  await withKey('new');
  await seen(2);
  await withKey('works');
  await seen(3);
  await setSetting(mockDb, month, 0);
  await seen(4);
  mockNet = { isConnected: true, isInternetReachable: true };
  await seen(-1);
});

test('S-35: a model that refuses shows with its number, until it answers', async () => {
  await withKey();
  mockKeys.set('deepseek', 'k');
  await setSetting(mockDb, 'ai.default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'wrong' });
  const refuse = (async () => ({ ok: false, status: 404, text: async () => 'No such model: wrong' })) as unknown as typeof fetch;
  await translateTexts(mockDb, [{ kind: 'agenda_text', raw: 'Tandarts controle', known: [] }], { store: translationStore(mockDb), target: 'en', maxBatches: 1, now: new Date(), fetchImpl: refuse }); // an agenda text goes to the model only
  const r = await show();
  expect(r.getByText('Your AI model refused the last translation. Check its name under Answers.')).toBeTruthy();
  expect(r.getByText('404')).toBeTruthy();
});

test('S-28: Remove key and names asks first, the safe choice focused; then both are gone and the page is the one without a key', async () => {
  await withKey();
  await withNames();
  const r = await show();
  await press(r, 'Remove key and names');
  expect(dialog()?.id).toBe('translation-remove');
  expect(dialog()!.props.actions.map((a) => [a.label, a.variant, !!a.autofocus])).toEqual([['Cancel', 'secondary', true], ['Remove', 'danger', false]]);
  await choose('Cancel');
  expect(mockKeys.size).toBe(1);
  await press(r, 'Remove key and names');
  await choose('Remove');
  await waitFor(() => expect(toast()).toBe('Key and names removed'));
  expect([mockKeys.size, await getSetting(mockDb, 'translate.names')]).toEqual([0, []]);
  await waitFor(() => expect(r.getByTestId('screen-settings-translation-setup')).toBeTruthy());
  expect(calls.google).toEqual([]);
});

test('no key and no name on the page as a whole key, in the log or in a toast, also when something fails', async () => {
  await withNames();
  mockKeys.set('google-translate', 'AIza-first-made-up_9999');
  const r = await show();
  global.fetch = (async (_u: string, init: RequestInit) => { throw new Error(`failed: ${JSON.stringify(init)}`); }) as unknown as typeof fetch;
  await press(r, 'Paste');
  await waitFor(() => expect(toast()).toBe('No connection'));
  mockDb = new Proxy(mockDb, { get: () => { throw Object.assign(new Error(`Failed query: insert\nparams: ${NAMES[0]},${KEY}`), { name: 'DrizzleQueryError' }); } }) as Db;
  await act(async () => { fireEvent.press(r.getByLabelText('Translate bank and receipt texts')); });
  await press(r, 'Remove key and names');
  await choose('Remove');
  await waitFor(() => expect(toast()).toBe("Couldn't save. Try again."));
  const all = JSON.stringify([log.entries(), toast(), r.toJSON()]);
  for (const secret of [KEY, 'AIza', 'Huur']) expect([secret, all.includes(secret)]).toEqual([secret, false]);
  expect(JSON.stringify([log.entries(), toast()])).not.toContain('Noor');
});

describe('the demo draws the prototype’s frames and never asks anybody', () => {
  const FRAMES: [string | null, string, string[]][] = [
    [null, 'screen-settings-translation', ['•••• 4f2a', '12,400 of 450,000 characters used this month', 'Noor de Wit · نور دي ويت · Adam de Wit', '4']],
    ['setup', 'screen-settings-translation-setup', ['not set', 'No names yet', 'How to get a key']],
    ['refused', 'screen-settings-translation-refused', ['Google refused: check key and billing', 'How to get a key']],
    ['limit', 'screen-settings-translation-limit', ["This month's limit is reached", '450,000 of 450,000 characters used this month']],
    ['names', 'screen-settings-translation-names', ['Kompas cannot read your list of names', 'Cannot be read']],
    ['offline', 'screen-settings-translation-offline', ['No connection']],
  ];
  test.each(FRAMES)('%s', async (state, id, texts) => {
    useSession.setState({ demo: true, state });
    const none = jest.fn(); global.fetch = none as unknown as typeof fetch;
    const r = await show();
    expect(r.getByTestId(id)).toBeTruthy();
    for (const s of texts) expect(r.getByText(s)).toBeTruthy();
    await press(r, 'Paste');
    if (state !== 'setup') { await press(r, 'Test translation'); expect(toast()).toBe('Translation works'); }
    expect([none.mock.calls.length, mockKeys.size]).toEqual([0, 0]);
  });
});

test('three languages: the five paragraphs, the names and the test in Dutch and Arabic; the key stays left to right', async () => {
  await withKey();
  await withNames();
  for (const [lang, words] of [['nl', ['Vertaling', 'Wat Google kan lezen', 'Vertaling testen']], ['ar', ['الترجمة', 'ما يمكن لـ Google قراءته', 'اختبار الترجمة']]] as const) {
    useSession.setState({ lang });
    let r!: R;
    await act(async () => { r = await render(withQueryClient(<Translation />)); });
    await waitFor(() => expect(r.getByText('•••• 1234')).toBeTruthy());
    for (const w of words) expect(r.getAllByText(w).length).toBeGreaterThan(0);
    await r.unmount();
  }
});
