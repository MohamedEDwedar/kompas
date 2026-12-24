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
// The stack chart reads the period's budget spend from the Today model.
jest.mock('@/hooks/useToday', () => ({ useToday: () => ({ data: { categories: [{ categoryKey: 'boodschappen', label: 'Boodschappen', spentCents: 31200, limitCents: 48000 }, { categoryKey: 'uiteten', label: 'Uit eten', spentCents: 9600, limitCents: 9000 }] } }) }));
const mockUseChat = useChat as unknown as jest.Mock;

const THREAD = [
  {
    me: 'Where did my money go this period?',
    ai: { figureCents: 64270, figureExact: true, meta: 'Variable this period', chart: { kind: 'stack' as const }, text: 'Your variable spending was € 642', source: 'looked up: period overview', followups: [{ label: 'Movers up and down', route: '/money/changed' }, { label: 'Compare with last period' }] },
  },
  {
    me: 'How much did I spend on snacks?',
    ai: { figureCents: 7100, meta: 'snacks & drink', chart: { kind: 'mini' as const, rows: [{ label: 'Lidl', cents: 3800, colorKey: 'boodschappen' }, { label: 'Jumbo', cents: 1100, colorKey: 'boodschappen' }] }, text: '€ 71 on snacks', source: 'looked up: receipts this period', followups: [] },
  },
];
const SUGGESTIONS_3 = ['Where did my money go this period?', 'What happens if I cancel the gym?', 'What did I spend most on in groceries?'];
const SUGGESTIONS_4 = [...SUGGESTIONS_3.slice(0, 2), 'How much did I spend on snacks?', 'What did I spend most on in groceries, and how does that compare?'];

const mockSend = jest.fn(async (_q: string) => true);
function renderScreen(chat: Pick<ReturnType<typeof useChat>, 'thread' | 'suggestions'> & Partial<ReturnType<typeof useChat>>, state: string | null = null) {
  useSession.setState({ state, lang: 'en' });
  mockUseChat.mockReturnValue({ send: mockSend, pending: false, ...chat });
  return render(withSafeArea(<Chat />, { top: 24 }));
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ toast: null });
  mockPush.mockClear();
  mockSend.mockClear();
  jest.useRealTimers();
});

test('renders the thread bubbles, then the suggestions below, in order', async () => {
  const { getByTestId, getAllByText } = await renderScreen({ thread: THREAD, suggestions: SUGGESTIONS_3 });
  expect(getByTestId('screen-chat')).toBeTruthy();
  const wanted = [THREAD[0].me, THREAD[0].ai.text, THREAD[1].me, THREAD[1].ai.text, ...SUGGESTIONS_3];
  const found = getAllByText(new RegExp(`^(${wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('pressing a suggestion toasts (does not navigate) when a thread is already open', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getAllByTestId } = await renderScreen({ thread: THREAD, suggestions: SUGGESTIONS_3 });
  // The first question is also the first suggestion (as in the prototype): press the pill itself.
  await fireEvent.press(getAllByTestId('suggest-pill')[0]);
  expect(mockPush).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Question sent');
});

test('state=empty shows the intro paragraph, no thread, and its own 4 suggestions', async () => {
  const { getByTestId, getByText, queryByText } = await renderScreen({ thread: null, suggestions: SUGGESTIONS_4 }, 'empty');
  expect(getByTestId('screen-chat-empty')).toBeTruthy();
  expect(getByText(/Kompas changes nothing unless you allow it/)).toBeTruthy();
  // THREAD.me's own text is coincidentally also one of the empty state's suggestions (by design — see
  // Chat-Empty's suggestion list), so the chip is the reliable signal that no thread bubble rendered.
  expect(queryByText(THREAD[1].ai.source)).toBeNull();
  expect(getByText(SUGGESTIONS_4[3])).toBeTruthy();
});

test('an empty-state suggestion opens the thread instead of toasting', async () => {
  const { getByText } = await renderScreen({ thread: null, suggestions: SUGGESTIONS_4 }, 'empty');
  await fireEvent.press(getByText(SUGGESTIONS_4[0]));
  expect(mockPush).toHaveBeenCalledWith('/assistant');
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

// Redesign (prototype chat.html, 24 Sep 2026): an answer is a figure card (amount, meta, chart), the text,
// its source and follow-up pills; a follow-up with a route opens it, the others toast like suggestions.
test('an answer shows its figure, chart, source and follow-ups', async () => {
  useSession.setState({ demo: true });
  const { getByText, getByTestId, getAllByTestId } = await renderScreen({ thread: THREAD, suggestions: SUGGESTIONS_3 });
  expect(getByText('€642.70')).toBeTruthy();
  expect(getAllByTestId('stack-legend-label').map((e) => e.props.children)).toEqual(['Groceries', 'Eating out']);
  expect(getByTestId('mini-bars')).toBeTruthy();
  expect(getByText('looked up: period overview')).toBeTruthy();
  await fireEvent.press(getByText('Movers up and down'));
  expect(mockPush).toHaveBeenCalledWith('/money/changed');
  await fireEvent.press(getByText('Compare with last period'));
  expect(useOverlay.getState().toast?.text).toBe('Question sent');
});

test('the empty state stacks its suggestions under the Kompas mark; the send button is labelled', async () => {
  const { getAllByTestId, getByLabelText } = await renderScreen({ thread: null, suggestions: SUGGESTIONS_4 }, 'empty');
  expect(getAllByTestId('suggest-row')).toHaveLength(4);
  expect(getByLabelText('Send')).toBeTruthy();
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));

// Phase 8 (Screen/Chat-Live): outside demo the composer and the suggestions ask the model.
test('outside demo the composer sends the question and clears; a failed send gives it back', async () => {
  const { getByPlaceholderText, getByLabelText } = await renderScreen({ thread: null, suggestions: SUGGESTIONS_4 });
  const input = getByPlaceholderText('Ask a question');
  await fireEvent.changeText(input, 'How much on snacks?');
  await act(async () => { await fireEvent.press(getByLabelText('Send')); });
  expect(mockSend).toHaveBeenCalledWith('How much on snacks?');
  expect(input.props.value).toBe('');
  mockSend.mockResolvedValueOnce(false);
  await fireEvent.changeText(input, 'again');
  await act(async () => { await fireEvent.press(getByLabelText('Send')); });
  expect(input.props.value).toBe('again');
  mockSend.mockClear();
  await fireEvent.changeText(input, '   ');
  await act(async () => { await fireEvent.press(getByLabelText('Send')); });
  expect(mockSend).not.toHaveBeenCalled();
});

test('K14: while a question is being answered the send button is off, and Enter / a suggestion toasts and keeps the text', async () => {
  const { getByPlaceholderText, getByLabelText } = await renderScreen({ thread: null, suggestions: SUGGESTIONS_4, pending: true });
  const input = getByPlaceholderText('Ask a question');
  await fireEvent.changeText(input, 'second question');
  await act(async () => { await fireEvent.press(getByLabelText('Send')); });
  expect(mockSend).not.toHaveBeenCalled();
  expect(getByLabelText('Send').props.accessibilityState?.disabled).toBe(true);
  await act(async () => { await fireEvent(input, 'submitEditing'); });
  expect(mockSend).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('One question at a time');
  expect(input.props.value).toBe('second question');
});

test('outside demo a suggestion is sent as the question', async () => {
  const { getByText } = await renderScreen({ thread: null, suggestions: SUGGESTIONS_4 });
  await act(async () => { await fireEvent.press(getByText('How much did I spend on snacks?')); });
  expect(mockSend).toHaveBeenCalledWith('How much did I spend on snacks?');
});

test('a model answer has no figure card; a question in progress shows the pending line and its source', async () => {
  const thread = [
    { me: 'Snacks last period?', ai: { text: 'You spent € 41,20 on snacks.', source: 'looked up: receipts this period', followups: [] } },
    { me: 'Add headphones', ai: { text: 'Kompas is looking it up…', source: 'looked up: wishes', followups: [], pending: true } },
  ];
  const { queryByTestId, getByText, getByTestId } = await renderScreen({ thread, suggestions: SUGGESTIONS_3, pending: true });
  expect(queryByTestId('answer-fig')).toBeNull();
  expect(getByText('You spent € 41,20 on snacks.')).toBeTruthy();
  expect(getByTestId('answer-pending')).toBeTruthy();
  expect(getByText('looked up: wishes')).toBeTruthy();
});
