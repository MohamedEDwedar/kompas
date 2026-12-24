import { createElement, type ReactNode } from 'react';
import { renderHook as render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useChat } from '../useChat';
import { useSession } from '@/state/session';

afterEach(() => useSession.setState({ lang: 'en', state: null, demo: false }));
// Phase 8: outside demo the hook reads today's saved thread, so it needs a query client.
const renderHook = <T,>(hook: () => T) => render(hook, { wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient() }, children) });

// Redesign (prototype chat.html, 24 Sep 2026): two exchanges, each answer led by a figure card with a chart,
// then the text, where it was looked up, and follow-up pills.
test('a demo session has the two demo exchanges and 3 suggestions', async () => {
  useSession.setState({ lang: 'en', state: null, demo: true });
  const { result } = await renderHook(() => useChat());
  const [money, snacks] = result.current.thread!;
  expect(money.me).toBe('Where did my money go this period?');
  expect(money.ai).toEqual(expect.objectContaining({ figureCents: 64270, figureExact: true, meta: 'Variable this period · +€60 compared with last period', chart: { kind: 'stack' }, source: 'looked up: period overview' }));
  expect(money.ai.text).toBe('Your variable spending was €642.70, €60 more than last period. The difference is mostly clothing (€96, +€60, one receipt from bol.com) and eating out (€96, +€41). Transport fell to €41. Groceries stayed almost the same with €312.');
  expect(money.ai.followups).toEqual([{ label: 'Movers up and down', route: '/money/changed' }, { label: 'Compare with last period' }]);
  expect(snacks.me).toBe('How much did I spend on snacks?');
  expect(snacks.ai).toEqual(expect.objectContaining({
    figureCents: 7100,
    text: '€71 on snacks and drink across 3 receipts this period, of which €38 at Lidl. That is 23 % of your groceries.',
    source: 'looked up: receipts this period',
    chart: { kind: 'mini', rows: [{ label: 'Lidl', cents: 3800, colorKey: 'boodschappen' }, { label: 'Albert Heijn', cents: 2200, colorKey: 'boodschappen' }, { label: 'Jumbo', cents: 1100, colorKey: 'boodschappen' }] },
  }));
  expect(snacks.ai.followups).toEqual([{ label: 'Per receipt' }, { label: 'View groceries', route: '/shopping/products' }]);
  expect(result.current.suggestions).toHaveLength(3);
});

test('state=empty has no thread and its own 4 suggestions', async () => {
  useSession.setState({ lang: 'en', state: 'empty' });
  const { result } = await renderHook(() => useChat());
  expect(result.current.thread).toBeNull();
  expect(result.current.suggestions).toHaveLength(4);
  expect(result.current.suggestions).toContain('How much did I spend on snacks?');
});
