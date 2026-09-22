import { render, fireEvent } from '@testing-library/react-native';
import { Chat } from '../Chat';
import { useChat } from '@/hooks/useChat';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/useChat', () => ({ useChat: jest.fn() }));
const mockUseChat = useChat as unknown as jest.Mock;

const THREAD = { me: 'How much did I spend on snacks?', aiChip: 'looked up: receipts this period', aiText: '€ 71 on snacks' };
const SUGGESTIONS_3 = ['Where did my money go this period?', 'What if I cancel the gym?', 'What did I spend most on in groceries?'];
const SUGGESTIONS_4 = [...SUGGESTIONS_3.slice(0, 2), 'How much did I spend on snacks?', 'What did I spend most on in groceries, and how does that compare?'];

function renderScreen(chat: ReturnType<typeof useChat>, state: string | null = null) {
  useSession.setState({ state, lang: 'en' });
  mockUseChat.mockReturnValue(chat);
  return render(<Chat />);
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ toast: null });
  mockPush.mockClear();
  jest.useRealTimers();
});

test('renders the thread bubbles, then the suggestions below, in order', async () => {
  const { getByTestId, getAllByText } = await renderScreen({ thread: THREAD, suggestions: SUGGESTIONS_3 });
  expect(getByTestId('screen-chat')).toBeTruthy();
  const wanted = [THREAD.me, THREAD.aiText, ...SUGGESTIONS_3];
  const found = getAllByText(new RegExp(`^(${wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('pressing a suggestion toasts (does not navigate) when a thread is already open', async () => {
  const { getByText } = await renderScreen({ thread: THREAD, suggestions: SUGGESTIONS_3 });
  await fireEvent.press(getByText(SUGGESTIONS_3[0]));
  expect(mockPush).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Question sent');
});

test('state=empty shows the intro paragraph, no thread, and its own 4 suggestions', async () => {
  const { getByTestId, getByText, queryByText } = await renderScreen({ thread: null, suggestions: SUGGESTIONS_4 }, 'empty');
  expect(getByTestId('screen-chat-empty')).toBeTruthy();
  expect(getByText(/Kompas only looks/)).toBeTruthy();
  // THREAD.me's own text is coincidentally also one of the empty state's suggestions (by design — see
  // Chat-Empty's suggestion list), so the chip is the reliable signal that no thread bubble rendered.
  expect(queryByText(THREAD.aiChip)).toBeNull();
  expect(getByText(SUGGESTIONS_4[3])).toBeTruthy();
});

test('an empty-state suggestion opens the thread instead of toasting', async () => {
  const { getByText } = await renderScreen({ thread: null, suggestions: SUGGESTIONS_4 }, 'empty');
  await fireEvent.press(getByText(SUGGESTIONS_4[0]));
  expect(mockPush).toHaveBeenCalledWith('/chat');
  expect(useSession.getState().state).toBeNull();
  expect(useOverlay.getState().toast).toBeNull();
});

test('the composer input renders with its placeholder', async () => {
  const { getByPlaceholderText } = await renderScreen({ thread: THREAD, suggestions: SUGGESTIONS_3 });
  expect(getByPlaceholderText('Ask a question')).toBeTruthy();
});
