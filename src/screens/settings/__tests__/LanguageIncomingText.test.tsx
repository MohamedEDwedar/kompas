import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { setKeyState } from '@/integrations/translate';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import type { Db } from '@/data/db';

// Settings → Language, "Incoming text": one row that says how it stands and opens the page that has the switch.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { Language } from '../Language';

beforeEach(() => {
  mockDb = makeTestDb().db;
  mockKeys.clear();
  mockPush.mockClear();
  useSession.setState({ lang: 'en', demo: false, state: null, themeMode: 'light', theme: 'light' });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false }));

async function says(): Promise<string[]> {
  let r!: Awaited<ReturnType<typeof render>>;
  await act(async () => { r = await render(withQueryClient(<Language />)); });
  await waitFor(() => expect(r.getByText('Incoming text')).toBeTruthy());
  const out = ['In my language', 'As received'].filter((s) => r.queryByText(s));
  await act(async () => { fireEvent.press(r.getByText(out[0])); });
  await r.unmount();
  return out;
}

test('"In my language" only when texts are translated: a key that worked and the switch on; otherwise "As received"', async () => {
  expect(await says()).toEqual(['As received']);
  mockKeys.set('google-translate', 'AIza-made-up-key_1234');
  expect(await says()).toEqual(['As received']); // no test worked yet
  await setKeyState(mockDb, 'works');
  expect(await says()).toEqual(['In my language']);
  await setSetting(mockDb, 'translate.mode', 'original');
  expect(await says()).toEqual(['As received']);
  expect(mockPush.mock.calls).toEqual(Array(4).fill(['/settings/assistant/translation']));
});
test('the demo says what the prototype says', async () => {
  useSession.setState({ demo: true });
  expect(await says()).toEqual(['In my language']);
});
