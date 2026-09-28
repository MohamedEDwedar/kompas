import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Ai } from '../Ai';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import type { Db } from '@/data/db';

// Task 4 (mail triage spec §3.3) and Task 4b (two AI choices): Settings → AI's "Snel sorteren (TypeSafe Jev)" and
// "Slimme assistent (jouw AI-model)" sections. Header, back and the demo rows are also in Settings.test.tsx.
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
const mockClassify = jest.fn();
jest.mock('@/integrations/classifier', () => ({ ...jest.requireActual('@/integrations/classifier'), classify: (...a: unknown[]) => mockClassify(...a) }));
const { ClassifierAuthError, ClassifierUnavailable } = jest.requireActual('@/integrations/classifier');

const KEY = 'ts-live-abcdef123456';

beforeEach(() => {
  mockDb = makeTestDb().db;
  mockKeys.clear();
  mockSetApiKey.mockClear();
  mockClipboard.mockReset();
  mockClassify.mockReset();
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
  expect(r.getByText('Fast sorting (TypeSafe Jev)')).toBeTruthy();
  expect(r.getByText('Key')).toBeTruthy();
  expect(r.getByText('not set')).toBeTruthy();
  expect(r.getByText('Paste')).toBeTruthy();
  expect(r.getByText('Sender, subject and the start of the text (cleaned up: addresses, numbers and greeting left out) go to TypeSafe.')).toBeTruthy();
  expect(switchOf(r).props.accessibilityState).toMatchObject({ checked: false, disabled: true });
  for (const hidden of ['Forget', 'Key refused', 'This key is not valid']) expect(r.queryByText(hidden)).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Test connection')); });
  expect(useOverlay.getState().toast?.text).toBe('Paste a key first');
  expect(mockClassify).not.toHaveBeenCalled();
});

// 1-head.html `.row .val`: 13/18, at most 48 % of the row — the key's value and the model's.
test('the row values keep the prototype size', async () => {
  const r = await show();
  expect(StyleSheet.flatten(r.getByText('not set').props.style)).toMatchObject({ fontSize: 13, lineHeight: 18, maxWidth: '48%' });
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

  mockClassify.mockResolvedValueOnce({ ok: { kind: 'yesno', yes: 0.97, confidence: 0.94 } });
  await act(async () => { fireEvent.press(r.getByText('Test connection')); });
  expect(mockClassify).toHaveBeenCalledTimes(1);
  const [, req, opts] = mockClassify.mock.calls[0];
  expect(opts.key).toBe(KEY);
  expect(req.state).toEqual({ text: 'test' });
  expect(Object.keys(req.questions)).toEqual(['ok']);
  expect(req.questions.ok.kind).toBe('yesno');
  expect(useOverlay.getState().toast?.text).toBe('Connection works');

  mockClassify.mockRejectedValueOnce(new ClassifierUnavailable('typesafe 500'));
  await act(async () => { fireEvent.press(r.getByText('Test connection')); });
  expect(useOverlay.getState().toast?.text).toBe('No connection');
  expect(r.queryByText('Key refused')).toBeNull();

  mockClassify.mockRejectedValueOnce(new ClassifierAuthError('typesafe 401'));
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

test('only the two choices render: Fast sorting and Smart assistant, each with what it is used for', async () => {
  useSession.setState({ demo: true });
  const r = await show();
  for (const text of ['Fast sorting (TypeSafe Jev)', 'Used for: categories, receipt items and sorting mail.', 'Smart assistant (your AI model)', 'Provider and model', 'DeepSeek · deepseek-chat', 'Used for: chat, explanations, reading receipts and reading mail.', 'Without a TypeSafe key, this model does the sorting too.', 'Test']) expect(r.getByText(text)).toBeTruthy();
  // The per-task rows and the provider key field are gone from the screen (the settings stay as hidden overrides).
  for (const gone of ['Per task', 'Providers', 'Categorise', 'Read receipts', 'Classify items', 'Explanations', 'DeepSeek API key', 'Quick mail check (TypeSafe Jev)', "This model can't read receipt photos."]) expect(r.queryByText(gone)).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Provider and model')); });
  expect(useOverlay.getState().sheet).toEqual({ id: 'provider', props: { task: 'default' } });
});

test('with a TypeSafe key the model line no longer says it sorts', async () => {
  mockKeys.set('typesafe', KEY);
  const r = await show();
  await waitFor(() => expect(r.getByText('ts-••••3456')).toBeTruthy());
  expect(r.queryByText('Without a TypeSafe key, this model does the sorting too.')).toBeNull();
  expect(r.getByText('Nothing yet')).toBeTruthy(); // no model stored
});

test('a text-only model shows the vision note; its button sets ai.receiptVision to the suggestion', async () => {
  await setSetting(mockDb, 'ai.default', { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'o3-mini' });
  await setSetting(mockDb, 'ai.models.openai', ['o3-mini', 'gpt-4o']);
  const r = await show();
  await waitFor(() => expect(r.getByText("This model can't read receipt photos.")).toBeTruthy());
  expect(r.getByText('OpenAI (GPT) · o3-mini')).toBeTruthy();
  expect(r.getByText('Read receipts')).toBeTruthy();
  expect(r.getByText('gpt-4o')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Use')); });
  expect(await getSetting(mockDb, 'ai.receiptVision')).toEqual({ providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' });
  expect(useOverlay.getState().toast?.text).toBe('Receipt reading set up');
  await waitFor(() => expect(r.queryByText("This model can't read receipt photos.")).toBeNull());
});

test('a model that reads images, or no model at all, shows no vision note', async () => {
  const r = await show();
  await waitFor(() => expect(r.getByText('Nothing yet')).toBeTruthy());
  expect(r.queryByText("This model can't read receipt photos.")).toBeNull();
  r.unmount();
  await setSetting(mockDb, 'ai.default', { providerId: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-flash' });
  const r2 = await show();
  await waitFor(() => expect(r2.getByText('Google Gemini · gemini-2.5-flash')).toBeTruthy());
  expect(r2.queryByText("This model can't read receipt photos.")).toBeNull();
});

test('without a suggestion the note shows alone, with no button', async () => {
  await setSetting(mockDb, 'ai.default', { providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' });
  await setSetting(mockDb, 'ai.models.deepseek', ['deepseek-chat', 'deepseek-reasoner']);
  const r = await show();
  await waitFor(() => expect(r.getByText("This model can't read receipt photos.")).toBeTruthy());
  expect(r.queryByText('Use')).toBeNull();
});

test.each([
  ['nl', ['Naar TypeSafe gaan winkel- en artikelnamen en opgeschoonde omschrijvingen en bedragen. Naar je AI-model gaan winkelnamen met opgeschoonde omschrijvingen en bedragen, artikelnamen, bonfoto\'s, de opgeschoonde tekst van e-mails die de e-mailcontrole als afspraak of actie aanmerkte en van gekozen afzenders, en voor chat en uitleg de cijfers die daarvoor nodig zijn. Nooit rekeningnummers.', 'Snel sorteren (TypeSafe Jev)', 'Sleutel', 'niet ingesteld', 'Plakken', 'Test verbinding', 'Alle e-mail controleren op afspraken en acties', 'Afzender, onderwerp en het begin van de tekst (opgeschoond: adressen, nummers en aanhef weggelaten) gaan naar TypeSafe.', 'Gebruikt voor: categorieën, artikelen op bonnen en e-mail sorteren.', 'Slimme assistent (jouw AI-model)', 'Aanbieder en model', 'Gebruikt voor: chat, uitleg, bonnen lezen en e-mails uitlezen.', 'Zonder TypeSafe-sleutel sorteert dit model ook.']],
  ['en', ['TypeSafe receives shop and item names, and cleaned-up descriptions and amounts. Your AI model receives shop names with cleaned-up descriptions and amounts, item names, receipt photos, the cleaned-up text of mail the mail check marked as an appointment or action and of mail from senders you chose, and for chat and explanations the figures they need. Never account numbers.', 'Fast sorting (TypeSafe Jev)', 'Key', 'not set', 'Paste', 'Test connection', 'Check all mail for appointments and actions', 'Sender, subject and the start of the text (cleaned up: addresses, numbers and greeting left out) go to TypeSafe.', 'Used for: categories, receipt items and sorting mail.', 'Smart assistant (your AI model)', 'Provider and model', 'Used for: chat, explanations, reading receipts and reading mail.', 'Without a TypeSafe key, this model does the sorting too.']],
  ['ar', ['يتلقى TypeSafe أسماء المتاجر والأصناف، وأوصافًا منقّحة ومبالغ. ويتلقى نموذج الذكاء الاصطناعي الخاص بك أسماء المتاجر مع أوصاف منقّحة ومبالغ، وأسماء الأصناف، وصور الإيصالات، والنص المنقّح للرسائل التي علّمها فحص البريد كموعد أو إجراء وللرسائل من المرسلين الذين اخترتهم، وللمحادثة والشرح الأرقام التي تحتاجها. لا أرقام حسابات أبدًا.', 'فرز سريع (TypeSafe Jev)', 'المفتاح', 'غير مُعدّ', 'لصق', 'اختبار الاتصال', 'فحص كل البريد بحثًا عن المواعيد والمهام', 'يُرسَل المرسل والموضوع وبداية النص (بعد التنقيح: دون العناوين والأرقام والتحية) إلى TypeSafe.', 'يُستخدم لـ: الفئات وأصناف الإيصالات وفرز البريد.', 'المساعد الذكي (نموذج الذكاء الاصطناعي الخاص بك)', 'المزوّد والنموذج', 'يُستخدم لـ: المحادثة والشرح وقراءة الإيصالات وقراءة البريد.', 'بدون مفتاح TypeSafe يتولى هذا النموذج الفرز أيضًا.']],
] as const)('the screen reads in %s', async (lang, texts) => {
  useSession.setState({ lang, demo: true });
  const r = await show();
  for (const text of texts) expect(r.getByText(text)).toBeTruthy();
});

test('the vision note reads in Dutch and Arabic', async () => {
  await setSetting(mockDb, 'ai.default', { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'o3-mini' });
  await setSetting(mockDb, 'ai.models.openai', ['o3-mini', 'gpt-4o']);
  useSession.setState({ lang: 'nl' });
  const r = await show();
  await waitFor(() => expect(r.getByText("Dit model kan geen bonfoto's lezen.")).toBeTruthy());
  expect(r.getByText('Gebruiken')).toBeTruthy();
  r.unmount();
  useSession.setState({ lang: 'ar' });
  const r2 = await show();
  await waitFor(() => expect(r2.getByText('لا يستطيع هذا النموذج قراءة صور الإيصالات.')).toBeTruthy());
  expect(r2.getByText('استخدام')).toBeTruthy();
});
