import { render, fireEvent, act } from '@testing-library/react-native';
import { Keyboard, Platform, StyleSheet } from 'react-native';
import { withSafeArea } from '@/test-utils/safeArea';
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
  return render(withSafeArea(<Chat />, { top: 24 }));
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
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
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

// Android runs edge-to-edge, so the window no longer resizes for the keyboard: the composer only stays
// visible if the KeyboardAvoidingView pads on Android too, measured in window coordinates (+ top inset).
// Driven through KAV's own keyboard subscription: a 776-tall screen under a 24dp top inset ends at window
// y 800; a keyboard whose top is at 500 overlaps it by 300, which becomes the screen's bottom padding.
test.each(['ios', 'android'] as const)('%s: the screen pads its bottom by the keyboard overlap, in window coordinates', async (os) => {
  const platform = jest.replaceProperty(Platform, 'OS', os);
  const handlers: Record<string, (e: unknown) => void> = {};
  const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    handlers[name] = fn;
    return { remove: () => {} };
  }) as never);
  try {
    const { getByTestId } = await renderScreen({ thread: THREAD, suggestions: SUGGESTIONS_3 });
    await act(async () => { fireEvent(getByTestId('screen-chat'), 'layout', { persist: () => {}, nativeEvent: { layout: { x: 0, y: 0, width: 412, height: 776 } } }); });
    const show = os === 'ios' ? handlers.keyboardWillShow : handlers.keyboardDidShow;
    await act(async () => { show({ endCoordinates: { screenY: 500, height: 300, screenX: 0, width: 412 }, duration: 0 }); });
    expect(StyleSheet.flatten(getByTestId('screen-chat').props.style).paddingBottom).toBe(300);
  } finally {
    spy.mockRestore();
    platform.restore();
  }
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));
