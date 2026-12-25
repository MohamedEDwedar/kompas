import { act, render, fireEvent } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { demoAffordView } from '@/data/demo/afford';
import { useAffordView } from '@/hooks/useAfford';
import { useWishlist, type WishlistModel } from '@/hooks/useWishlist';
import { PlanWishlist } from '../PlanWishlist';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { color } from '@theme';

// Screen/PlanWishlist (UI spec 5.11, Clarity C7): each wish with what "Can I afford it?" says of it today.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
jest.mock('@/hooks/useWishlist', () => ({ useWishlist: jest.fn() }));
jest.mock('@/hooks/useAfford', () => ({ useAffordView: jest.fn() }));
const mockUseWishlist = useWishlist as unknown as jest.Mock, mockView = useAffordView as jest.Mock, retry = jest.fn();

const item = (id: number, label: string, amountCents: number, o: { yourCents?: number; goalId?: number } = {}): WishlistModel['items'][number] =>
  ({ id, label, amountCents, decide: { wishId: id, label, amountCents, yourCents: o.yourCents ?? null, goalId: o.goalId ?? null, categoryKey: null, createdAt: '2026-08-30T10:00:00.000Z' } });
const MODEL: WishlistModel = { meta: '€ 384 in wensen', items: [item(1, 'Sneakers', 8000), item(2, 'Koptelefoon', 24900), item(3, 'Tent', 40000, { yourCents: 2500 }), item(4, 'Auto', 500000)] };

beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ lang: 'nl', demo: false, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseWishlist.mockReturnValue({ data: MODEL });
  mockView.mockReturnValue({ status: 'ready', view: demoAffordView(null), split: null, retry });
});
afterEach(() => useSession.setState({ lang: 'en', demo: false, state: null }));

test('the title, the total, and each wish with its live line in its colour', async () => {
  const r = await render(<PlanWishlist />);
  expect(r.getByTestId('screen-plan-wishlist')).toBeTruthy();
  expect([!!r.getByText('Wensen'), !!r.getByText('€ 384 in wensen')]).toEqual([true, true]);
  const wanted = ['Sneakers', 'Past nu', 'Koptelefoon', 'Past op 24 okt', 'Tent', 'Past nu', 'Auto', 'Nog niet in zicht']; // of the tent only your part counts
  expect(r.getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0])).toEqual(wanted);
  const ink = (text: string) => StyleSheet.flatten(r.getAllByText(text)[0].props.style).color;
  expect([ink('Past nu'), ink('Past op 24 okt'), ink('Nog niet in zicht')]).toEqual([color.light.fine, color.light.tight, color.light['ink-2']]);
  expect(r.getByText('€ 400,00')).toBeTruthy(); // the whole price
});

test('the wish of a saving plan: what it takes, and when it is ready', async () => {
  mockUseWishlist.mockReturnValue({ data: { meta: '', items: [item(11, 'Rome', 200000, { goalId: 90 })] } });
  mockView.mockReturnValue({ status: 'ready', view: demoAffordView(null, 'saving'), split: null, retry });
  expect((await render(<PlanWishlist />)).getByText('Spaart € 334 per periode, klaar op 24 feb')).toBeTruthy();
});

test.each([['loading', { status: 'loading' }], ['error', { status: 'error' }], ['not ready', { status: 'ready', view: { ready: false, missing: 'income' } }]])('without an answer (%s) a wish has no second line, and opens all the same', async (_name, state) => {
  mockView.mockReturnValue({ split: null, retry, ...state });
  const r = await render(<PlanWishlist />);
  expect(r.queryByText(/Past|zicht|beslis/)).toBeNull();
  await act(async () => { fireEvent.press(r.getByText('Sneakers')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'decide', props: MODEL.items[0].decide });
});

test('a wish opens its sheet with your part and its plan; the button under the list opens "Can I afford it?"', async () => {
  const r = await render(<PlanWishlist />);
  await act(async () => { fireEvent.press(r.getByText('Tent')); });
  expect(useOverlay.getState().sheet).toEqual({ id: 'decide', props: { wishId: 3, label: 'Tent', amountCents: 40000, yourCents: 2500, goalId: null, categoryKey: null, createdAt: '2026-08-30T10:00:00.000Z' }, instant: undefined });
  await act(async () => { fireEvent.press(r.getByText('Kan ik dit betalen?')); });
  expect(useOverlay.getState().sheet?.id).toBe('afford');
});

test('no wishes: one sentence and the same button, and no total', async () => {
  mockUseWishlist.mockReturnValue({ data: { meta: '€ 0 in wensen', items: [] } });
  const r = await render(<PlanWishlist />);
  expect(r.getByText('Nog niets bewaard. Check wat je wilt kopen en bewaar wat nog niet kan.')).toBeTruthy();
  expect(r.queryByText('€ 0 in wensen')).toBeNull();
  expect(r.getAllByText('Kan ik dit betalen?')).toHaveLength(1);
  await act(async () => { fireEvent.press(r.getByText('Kan ik dit betalen?')); });
  expect(useOverlay.getState().sheet?.id).toBe('afford');
});

test.each([['shared', '-shared'], ['saving', '-saving'], ['empty', '-empty'], ['payday', '']])('the frame of the demo state %s', async (state, suffix) => {
  useSession.setState({ demo: true, state });
  expect((await render(<PlanWishlist />)).getByTestId(`screen-plan-wishlist${suffix}`)).toBeTruthy();
});
