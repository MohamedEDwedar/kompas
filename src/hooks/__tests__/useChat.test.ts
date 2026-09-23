import { renderHook } from '@testing-library/react-native';
import { useChat } from '../useChat';
import { useSession } from '@/state/session';

afterEach(() => useSession.setState({ lang: 'en', state: null, demo: false }));

test('a demo session has the demo thread and 3 suggestions', async () => {
  useSession.setState({ lang: 'en', state: null, demo: true });
  const { result } = await renderHook(() => useChat());
  expect(result.current.thread).toEqual({
    me: 'How much did I spend on snacks?',
    aiChip: 'looked up: receipts this period',
    aiText: '€ 71 on snacks and drink across 3 receipts this period, of which € 38 at Lidl. That is 23 % of your groceries.',
  });
  expect(result.current.suggestions).toHaveLength(3);
});

test('state=empty has no thread and its own 4 suggestions', async () => {
  useSession.setState({ lang: 'en', state: 'empty' });
  const { result } = await renderHook(() => useChat());
  expect(result.current.thread).toBeNull();
  expect(result.current.suggestions).toHaveLength(4);
  expect(result.current.suggestions).toContain('How much did I spend on snacks?');
});
