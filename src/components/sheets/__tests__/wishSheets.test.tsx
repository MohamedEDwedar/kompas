import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { demoAffordView } from '@/data/demo/afford';
import type { AffordReady } from '@/engine/afford';
import { useAffordView } from '@/hooks/useAfford';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { WishDecide } from '../WishDecide';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

// Sheet/WishDecide (Clarity C7): the answer of "Can I afford it?" for today, and what the owner does with the wish.
const BOUGHT = { id: 3, wasWish: true, plan: { goalId: 90, deadline: '2027-02-24' } };
const mockDecide = jest.fn(async (_v: { id: number; outcome: string }) => (_v.outcome === 'wait' ? '2026-09-27' : null)), mockBuy = jest.fn(async (_v: unknown) => BOUGHT), mockUndo = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({ useDecideWish: () => ({ mutateAsync: mockDecide }), useBuy: () => ({ mutateAsync: mockBuy }), useUndoBought: () => ({ mutateAsync: mockUndo }) }));
jest.mock('@/hooks/useCategories', () => ({ useCategories: () => ({ data: [{ key: 'kleding', label: 'Kleding' }] }) }));
jest.mock('@/hooks/useAfford', () => ({ ...jest.requireActual('@/hooks/useAfford'), useAffordView: jest.fn() }));
const mockView = useAffordView as jest.Mock, retry = jest.fn();
const ready = (view: unknown) => ({ status: 'ready', view, split: null, retry });

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));
type Screen = Awaited<ReturnType<typeof renderSheet>>;
const press = (r: Screen, label: string) => act(async () => { fireEvent.press(r.getByText(label)); });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useSession.setState({ lang: 'nl', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'decide' }, toast: null });
  mockView.mockReturnValue(ready(demoAffordView(null)));
});
afterEach(() => { jest.useRealTimers(); useSession.setState({ lang: 'en', demo: false }); });

const wish = { wishId: 3, label: 'Sneakers', amountCents: 8000, yourCents: null, goalId: null, categoryKey: 'kleding', createdAt: '2026-09-06T08:00:00.000Z' };
const rome = { ...wish, label: 'Rome', amountCents: 200000, goalId: 90, categoryKey: null };

test('when it was saved, and the answer for today', async () => {
  const r = await renderSheet(<WishDecide {...wish} />);
  expect(r.getByText('Bewaard als wens op 6 sep')).toBeTruthy();
  expect(r.getByText('Ja, dat kan.')).toBeTruthy();
  expect(r.getByText('Daarna € 20 per dag tot je salaris.')).toBeTruthy();
  expect(r.getByText('Vrij te besteden € 309,30 − dit € 80,00 = € 229,30 voor 11 dagen')).toBeTruthy();
});

test('your part of a shared wish is what counts', async () => {
  const r = await renderSheet(<WishDecide {...wish} amountCents={24000} yourCents={12000} />);
  expect(r.getByText('Vrij te besteden € 309,30 − dit € 120,00 = € 189,30 voor 11 dagen')).toBeTruthy();
  expect(r.getByText('Sneakers · € 240')).toBeTruthy();
});

test('Gekocht stores it and names its category; Undo brings the wish back, with its saving plan', async () => {
  const r = await renderSheet(<WishDecide {...wish} />);
  await press(r, 'Gekocht');
  expect(mockBuy.mock.calls).toEqual([[{ wishId: 3 }]]);
  const { sheet, toast } = useOverlay.getState();
  expect([sheet, toast?.text, toast?.action?.label]).toEqual([null, 'Gekocht, genoteerd als Kleding', 'Ongedaan maken']);
  await act(async () => { toast!.action!.onPress(); });
  expect(mockUndo.mock.calls).toEqual([[BOUGHT]]);
});

test('a wish without a category says Gekocht', async () => {
  const r = await renderSheet(<WishDecide {...rome} />);
  await press(r, 'Gekocht');
  expect(useOverlay.getState().toast?.text).toBe('Gekocht');
});

test('Nog 7 dagen moves the decide day and says until when; Laten gaan drops the wish', async () => {
  let r = await renderSheet(<WishDecide {...wish} />);
  await press(r, 'Nog 7 dagen');
  expect(mockDecide).toHaveBeenLastCalledWith({ id: 3, outcome: 'wait' });
  expect(useOverlay.getState().toast?.text).toBe('Nog 7 dagen, tot 27 sep');
  await r.unmount();
  useOverlay.setState({ sheet: { id: 'decide' }, toast: null });
  r = await renderSheet(<WishDecide {...wish} />);
  await press(r, 'Laten gaan');
  expect(mockDecide).toHaveBeenLastCalledWith({ id: 3, outcome: 'dropped' });
});

describe('the wish of a saving plan', () => {
  test('what goes aside for it, and Stop met sparen in the place of 7 more days', async () => {
    mockView.mockReturnValue(ready(demoAffordView(null, 'saving')));
    const r = await renderSheet(<WishDecide {...rome} />);
    expect(r.getByText('Het past op 24 feb.')).toBeTruthy();
    expect(r.getByText('Je legt hier € 334 per periode voor opzij.')).toBeTruthy();
    expect(r.queryByText('Nog 7 dagen')).toBeNull();
    expect(r.queryByText(/blijft wat je opzijlegde/)).toBeNull(); // nothing was put aside yet
    await press(r, 'Stop met sparen');
    expect(mockDecide.mock.calls).toEqual([[{ id: 3, outcome: 'stop' }]]);
    expect(useOverlay.getState()).toMatchObject({ sheet: null, toast: { text: 'Sparen gestopt' } });
  });
  test('once something was put aside: where that stays', async () => {
    const v = demoAffordView(null, 'saving') as AffordReady;
    mockView.mockReturnValue(ready({ ...v, plans: v.plans.map((p) => ({ ...p, startsOn: '2026-08-24', deadline: '2027-01-24' })) }));
    const r = await renderSheet(<WishDecide {...rome} />);
    expect(r.getByText('€ 334,00 is hier al voor opzijgezet.')).toBeTruthy();
    expect(r.getByText('Als je stopt of het laat gaan, blijft wat je opzijlegde op je rekening staan. Het komt niet terug in Vrij te besteden.')).toBeTruthy();
  });
});

describe('without an answer', () => {
  test('while the figures are read there is no card, and the wish can be decided all the same', async () => {
    mockView.mockReturnValue({ status: 'loading', split: null, retry });
    const r = await renderSheet(<WishDecide {...wish} />);
    expect([r.queryByTestId('verdict'), !!r.getByText('Gekocht')]).toEqual([null, true]);
  });
  test('they could not be read: it says so and tries again', async () => {
    mockView.mockReturnValue({ status: 'error', split: null, retry });
    const r = await renderSheet(<WishDecide {...wish} />);
    expect(r.getByText('Kompas kon dit niet uitrekenen. Probeer het opnieuw.')).toBeTruthy();
    await press(r, 'Opnieuw proberen');
    expect(retry).toHaveBeenCalledTimes(1);
  });
  test('a balance that is too old, or no payday: what is needed first', async () => {
    mockView.mockReturnValue(ready({ ready: false, missing: 'balance', balanceAsOf: '2026-09-04', account: 'bunq', bank: 'none', old: 1, total: 2 }));
    const r = await renderSheet(<WishDecide {...wish} />);
    expect([r.queryByTestId('verdict'), !!r.getByText('Importeer eerst het afschrift van bunq.')]).toEqual([null, true]);
    await r.unmount();
    mockView.mockReturnValue(ready({ ready: false, missing: 'income' }));
    expect((await renderSheet(<WishDecide {...wish} />)).getByText('Voeg eerst je inkomen en salarisdag toe. Dan kan Kompas dit beantwoorden.')).toBeTruthy();
  });
});

test('when it cannot be stored the sheet stays', async () => {
  mockBuy.mockRejectedValueOnce(new Error('disk'));
  const r = await renderSheet(<WishDecide {...wish} />);
  await press(r, 'Gekocht');
  expect(useOverlay.getState()).toMatchObject({ sheet: { id: 'decide' }, toast: { text: 'Opslaan mislukt. Probeer het opnieuw.' } });
});

test('the two frames, in the demo, and nothing is stored', async () => {
  useSession.setState({ demo: true, lang: 'en' });
  mockView.mockImplementation((on, frame) => jest.requireActual('@/hooks/useAfford').useAffordView(on, frame));
  let r = await renderSheet(<WishDecide />);
  for (const text of ['Sneakers · €80', 'Saved as a wish on 6 Sep', 'Yes, you can.', '7 more days']) expect(r.getByText(text)).toBeTruthy();
  await press(r, 'Bought');
  expect(useOverlay.getState().toast?.text).toBe('Bought, recorded as Clothing');
  await r.unmount();
  r = await renderSheet(<WishDecide saving />);
  for (const text of ['Weekend in Rome · €2,000', 'Not yet.', 'You are putting €334 a period aside for this.', 'Stop saving']) expect(r.getByText(text)).toBeTruthy();
  await press(r, 'Stop saving');
  expect(useOverlay.getState().toast?.text).toBe('Saving stopped');
  expect([mockBuy.mock.calls, mockDecide.mock.calls]).toEqual([[], []]);
});
