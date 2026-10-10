import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { Wish } from '../Wish';
import { WishDecide } from '../WishDecide';
import { Check } from '../Check';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

// Phase 6b Task 4–5 (§15.5): outside demo the wishlist sheets store their result.
const mockAdd = jest.fn(async (_v: unknown) => ({ id: 3, decideAfter: '2026-09-20' }));
const mockDecide = jest.fn(async (_v: { id: number; outcome: string }) => (_v.outcome === 'wait' ? '2026-09-27' : null));
jest.mock('@/hooks/usePlanWrites', () => ({ useAddWish: () => ({ mutateAsync: mockAdd }), useDecideWish: () => ({ mutateAsync: mockDecide }) }));
const TODAY = { cycle: { left: 11 }, explain: { freeCents: 41230, perDayCents: 3748 }, categories: [{ categoryKey: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 }] };
jest.mock('@/hooks/useToday', () => ({ useToday: () => ({ data: TODAY }) }));
jest.mock('@/hooks/useCategories', () => ({ useCategories: () => ({ data: [{ key: 'kleding', label: 'Kleding' }] }) }));

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));

beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'nl', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'wish' }, toast: null });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('Wish parks name, amount, link and the category from the check, and toasts the decide day', async () => {
  const { getByText, getByLabelText } = await renderSheet(<Wish amountText="80" categoryKey="kleding" />);
  await fireEvent.changeText(getByLabelText('Wat'), 'Sneakers');
  await fireEvent.changeText(getByLabelText('Link of categorie (optioneel)'), 'https://zalando.nl/x');
  await act(async () => { fireEvent.press(getByText('Parkeren')); });
  expect(mockAdd).toHaveBeenCalledWith({ label: 'Sneakers', amountCents: 8000, categoryKey: 'kleding', url: 'https://zalando.nl/x' });
  expect(useOverlay.getState().toast?.text).toBe('Bewaard als wens tot 20 sep');
});

test('Wish without a name or amount says so and stores nothing', async () => {
  const { getByText, getByLabelText } = await renderSheet(<Wish />);
  await act(async () => { fireEvent.press(getByText('Parkeren')); });
  expect(getByText('Vul een naam in.')).toBeTruthy();
  await fireEvent.changeText(getByLabelText('Wat'), 'Sneakers');
  await act(async () => { fireEvent.press(getByText('Parkeren')); });
  expect(getByText('Vul een bedrag in.')).toBeTruthy();
  expect(mockAdd).not.toHaveBeenCalled();
});

test('the 14-day cooling-off shows from € 250', async () => {
  const { getByText } = await renderSheet(<Wish amountText="300" />);
  expect(getByText('Beslis over 14 dagen')).toBeTruthy();
});

test('Check → "Zet op wensenlijst" opens the Wish sheet with the amount and category', async () => {
  useOverlay.setState({ sheet: { id: 'check' } });
  const { getByText } = await renderSheet(<Check categoryKey="kleding" amountText="80" />);
  await fireEvent.press(getByText('Zet op wensenlijst'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'wish', props: { amountText: '80', categoryKey: 'kleding' } }));
});

const wish = { wishId: 3, label: 'Sneakers', amountCents: 8000, categoryKey: 'kleding', createdAt: '2026-09-06T08:00:00.000Z' };
test('WishDecide shows when it was parked and a fresh check; Gekocht stores it and names the category', async () => {
  const { getByText } = await renderSheet(<WishDecide {...wish} />);
  expect(getByText('Bewaard als wens op 6 sep')).toBeTruthy();
  expect(getByText('Krap.')).toBeTruthy();
  expect(getByText('Kleding staat dan op € 176 van € 150.')).toBeTruthy();
  await act(async () => { fireEvent.press(getByText('Gekocht')); });
  expect(mockDecide).toHaveBeenLastCalledWith({ id: 3, outcome: 'bought' });
  expect(useOverlay.getState().toast?.text).toBe('Gekocht, genoteerd als Kleding');
});

test('WishDecide: Nog 7 dagen moves the decide day and says until when', async () => {
  const { getByText } = await renderSheet(<WishDecide {...wish} />);
  await act(async () => { fireEvent.press(getByText('Nog 7 dagen')); });
  expect(mockDecide).toHaveBeenLastCalledWith({ id: 3, outcome: 'wait' });
  expect(useOverlay.getState().toast?.text).toBe('Nog 7 dagen, tot 27 sep');
});

test('WishDecide: Laten gaan drops the wish', async () => {
  const { getByText } = await renderSheet(<WishDecide {...wish} />);
  await act(async () => { fireEvent.press(getByText('Laten gaan')); });
  expect(mockDecide).toHaveBeenLastCalledWith({ id: 3, outcome: 'dropped' });
});

// Phase 6b Task 3: a shared product's title shows under the check and becomes the wish's name.
test('a shared title shows on Check and carries into the Wish sheet', async () => {
  useOverlay.setState({ sheet: { id: 'check' } });
  const { getByText } = await renderSheet(<Check amountText="129,95" label="Nike Air Max 90" />);
  expect(getByText('Nike Air Max 90')).toBeTruthy();
  await fireEvent.press(getByText('Zet op wensenlijst'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'wish', props: { amountText: '129,95', categoryKey: null, label: 'Nike Air Max 90' } }));
});

test('Wish opens with the shared name filled in', async () => {
  const { getByDisplayValue } = await renderSheet(<Wish amountText="129,95" label="Nike Air Max 90" />);
  expect(getByDisplayValue('Nike Air Max 90')).toBeTruthy();
});
