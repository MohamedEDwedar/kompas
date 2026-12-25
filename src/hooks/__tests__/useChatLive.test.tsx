import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { wishlist } from '@/data/schema';
import type { Db } from '@/data/db';
import type { ChatLlm } from '@/integrations/llm/chat';
import { ModelError } from '@/integrations/model';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { arText, digitAfterDot, rtlParts } from '@/test-utils/arabic';
import { confirmCopy, threadFromRows, useChat } from '../useChat';

// Phase 8 Task 5: outside demo the Chat screen runs the on-device tool loop against the real database.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/services/alerts/evaluateAlerts', () => ({ evaluateAlerts: jest.fn(async () => undefined) }));
jest.mock('@/services/notifications/Scheduler', () => ({ requestReschedule: jest.fn() }));

function run(llm: ChatLlm) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(() => useChat({ llm }), { wrapper });
}
const step = (steps: Awaited<ReturnType<ChatLlm>>[]): ChatLlm => { let i = 0; return async () => steps[Math.min(i++, steps.length - 1)]; };

beforeEach(async () => {
  mockDb = makeTestDb().db;
  await seedDemo(mockDb, null);
  useSession.setState({ lang: 'nl', state: null, demo: false });
});
afterEach(() => useOverlay.setState({ dialog: null, toast: null }));

test('a question gets its answer with the tools it looked up; the thread survives a reload', async () => {
  const llm = step([{ content: null, toolCalls: [{ id: '1', name: 'get_grocery_breakdown', arguments: '{"cycles":2}' }] }, { content: 'Je gaf € 41,20 uit aan snacks.' }]);
  const { result } = await run(llm);
  expect(result.current.thread).toBeNull(); // nothing asked yet: Chat-Empty
  let ok: boolean | undefined;
  await act(async () => { ok = await result.current.send('Hoeveel aan snacks?'); });
  expect(ok).toBe(true);
  await waitFor(() => expect(result.current.thread).toEqual([{ me: 'Hoeveel aan snacks?', ai: { text: 'Je gaf € 41,20 uit aan snacks.', source: 'opgezocht: bonnen deze periode', followups: [] } }]));
  expect(result.current.pending).toBe(false);
  const again = await run(llm);
  await waitFor(() => expect(again.result.current.thread).toHaveLength(1));
});

test('while the loop runs, the question shows with "Kompas zoekt het op…" and the tools so far', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let i = 0;
  const llm: ChatLlm = async () => (i++ === 0 ? { content: null, toolCalls: [{ id: '1', name: 'get_cycle_summary', arguments: '{}' }] } : (await gate, { content: 'klaar' }));
  const { result } = await run(llm);
  let done!: Promise<boolean>;
  await act(async () => { done = result.current.send('Hoe sta ik ervoor?'); });
  await waitFor(() => expect(result.current.thread?.at(-1)).toEqual({ me: 'Hoe sta ik ervoor?', ai: { text: 'Kompas zoekt het op…', source: 'opgezocht: periodeoverzicht', followups: [], pending: true } }));
  expect(result.current.pending).toBe(true);
  await act(async () => { release(); await done; });
  await waitFor(() => expect(result.current.thread?.at(-1)?.ai?.text).toBe('klaar'));
});

test('a write opens the confirm dialog; Toestaan writes, the dialog closes', async () => {
  const llm = step([{ content: null, toolCalls: [{ id: '1', name: 'add_to_wishlist', arguments: '{"label":"Koptelefoon","amount_cents":24900}' }] }, { content: 'Op je lijst.' }]);
  const before = (await mockDb.select().from(wishlist)).length;
  const { result } = await run(llm);
  let done!: Promise<boolean>;
  await act(async () => { done = result.current.send('zet hem op mijn lijst'); });
  await waitFor(() => expect(useOverlay.getState().dialog?.id).toBe('chat-confirm'));
  const props = useOverlay.getState().dialog!.props as { title: string; body: string; actions: { label: string; onPress: () => void }[] };
  expect(props.title).toBe('Toevoegen aan je wensen?');
  expect(props.body).toBe('Koptelefoon · € 249,00. De assistent past alleen iets aan als je dat toestaat.');
  expect(props.actions.map((a) => a.label)).toEqual(['Annuleren', 'Toestaan']);
  await act(async () => { props.actions[1].onPress(); await done; });
  expect(useOverlay.getState().dialog).toBeNull();
  expect((await mockDb.select().from(wishlist)).length).toBe(before + 1);
});

test('closing the dialog any other way (back, leaving the screen) declines the write', async () => {
  const llm = step([{ content: null, toolCalls: [{ id: '1', name: 'add_to_wishlist', arguments: '{"label":"Koptelefoon","amount_cents":24900}' }] }, { content: 'Niet gedaan.' }]);
  const before = (await mockDb.select().from(wishlist)).length;
  const { result } = await run(llm);
  let done!: Promise<boolean>;
  await act(async () => { done = result.current.send('zet hem op mijn lijst'); });
  await waitFor(() => expect(useOverlay.getState().dialog?.id).toBe('chat-confirm'));
  await act(async () => { useOverlay.getState().closeDialog(); await done; });
  expect((await mockDb.select().from(wishlist)).length).toBe(before);
});

test('no provider: a toast says so, send reports failure and the question leaves no trace in the thread', async () => {
  const { result } = await run(async () => { throw new ModelError('not-configured', 'chat'); });
  let ok: boolean | undefined;
  await act(async () => { ok = await result.current.send('Hoeveel aan snacks?'); });
  expect(ok).toBe(false);
  expect(useOverlay.getState().toast?.text).toBe('Stel eerst een aanbieder en API-sleutel in.');
  expect(result.current.thread).toBeNull();
  const down = await run(async () => { throw new ModelError('network', 'x'); });
  await act(async () => { await down.result.current.send('nog eens'); });
  expect(useOverlay.getState().toast?.text).toBe('Aanbieder niet bereikbaar.');
});

test('the confirm copy for each write, in all three languages', () => {
  expect(confirmCopy('log_cash', { amount_cents: 450, category: 'koffie', note: 'markt' }, 'Koffie', 'nl')).toEqual({ title: 'Contant noteren?', body: '€ 4,50 · Koffie · markt. De assistent past alleen iets aan als je dat toestaat.' });
  expect(confirmCopy('acknowledge_alert', { id: 3 }, null, 'en')).toEqual({ title: 'Mark the Inbox item as read?', body: 'The Assistant only changes something if you allow it.' });
  expect(confirmCopy('add_to_wishlist', { label: 'Koptelefoon', amount_cents: 24900 }, null, 'ar').title).toBe('هل تضيفه إلى أمنياتك؟');
});

// A category the owner named in Latin letters: the line is right to left all the same, or the dot would stand beside the digits of the amount.
test('the cash to log in Arabic: the amount, the category and the note in one right-to-left line', () => {
  const [line] = confirmCopy('log_cash', { amount_cents: 450, category: 'x', note: 'markt' }, 'Kampeerclub', 'ar').body.split('. ');
  expect(rtlParts(line)).toEqual([arText('٤٫٥٠ يورو'), 'Kampeerclub', 'markt']);
  expect(digitAfterDot(line)).toBe(false);
});

test('threadFromRows pairs each answered question with its answer and tools; an unanswered one is left out', () => {
  const r = (role: 'user' | 'assistant' | 'tool_call' | 'tool_result', content: string, toolName: string | null = null) => ({ id: 0, threadId: 'd', role, content, toolName, createdAt: '' });
  expect(threadFromRows([r('user', 'weg'), r('user', 'a'), r('tool_call', '{}', 'get_movers'), r('tool_result', '{}', 'get_movers'), r('assistant', 'b')], 'en')).toEqual([{ me: 'a', ai: { text: 'b', source: 'looked up: movers', followups: [] } }]);
});

test('K14: a second question while one runs is refused (false) and runs no second loop', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let calls = 0;
  const llm: ChatLlm = async () => { calls++; await gate; return { content: 'Klaar.' }; };
  const { result } = await run(llm);
  let first!: Promise<boolean>;
  let second: boolean | undefined;
  await act(async () => { first = result.current.send('Eerste?'); second = await result.current.send('Tweede?'); });
  expect(second).toBe(false);
  expect(useOverlay.getState().toast?.text).toBe('Eén vraag tegelijk'); // nl
  release();
  await act(async () => { expect(await first).toBe(true); });
  expect(calls).toBe(1);
  await waitFor(() => expect(result.current.thread).toHaveLength(1));
});
