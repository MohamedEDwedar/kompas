import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { WishDecide } from '../WishDecide';
import { Check } from '../Check';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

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
  useOverlay.setState({ sheet: { id: 'check' }, toast: null });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('Check "Bewaar als wens" stores the wish (the category names it) and toasts the decide day; no second sheet', async () => {
  useOverlay.setState({ sheet: { id: 'check' } });
  const { getByText } = await renderSheet(<Check categoryKey="kleding" amountText="80" />);
  await act(async () => { fireEvent.press(getByText('Bewaar als wens')); });
  expect(mockAdd).toHaveBeenCalledWith({ label: 'Kleding', amountCents: 8000, categoryKey: 'kleding', url: null });
  expect(useOverlay.getState().sheet).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Bewaard als wens tot 20 sep');
});

test('Check in Arabic stores the untranslated category label, not its translation', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByText } = await renderSheet(<Check categoryKey="kleding" amountText="80" />);
  await act(async () => { fireEvent.press(getByText(t('save-as-wish', 'ar'))); });
  expect(mockAdd).toHaveBeenCalledWith({ label: 'Kleding', amountCents: 8000, categoryKey: 'kleding', url: null });
});

test('Check names the wish after a shared title, and stores nothing without an amount', async () => {
  const { getByText } = await renderSheet(<Check categoryKey="kleding" amountText="80" label="Sneakers" />);
  await act(async () => { fireEvent.press(getByText('Bewaar als wens')); });
  expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ label: 'Sneakers' }));
  mockAdd.mockClear();
  useOverlay.setState({ sheet: { id: 'check' }, toast: null });
  const r = await renderSheet(<Check categoryKey="kleding" amountText="" />);
  await act(async () => { fireEvent.press(r.getAllByText('Bewaar als wens').at(-1)!); });
  expect(mockAdd).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Vul een bedrag in.');
});

test('Check stores the typed name (trimmed); an empty or whitespace-only name falls back to the shared title, else the category', async () => {
  const typed = await renderSheet(<Check categoryKey="kleding" amountText="80" />);
  await act(async () => { fireEvent.changeText(typed.getByLabelText(t('name-optional', 'nl')), '  Zomerjas '); });
  await act(async () => { fireEvent.press(typed.getByText('Bewaar als wens')); });
  expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ label: 'Zomerjas' }));
  for (const blank of ['', '   ']) {
    useOverlay.setState({ sheet: { id: 'check' }, toast: null });
    const r = await renderSheet(<Check categoryKey="kleding" amountText="80" label="Sneakers" />);
    await act(async () => { fireEvent.changeText(r.getAllByLabelText(t('name-optional', 'nl')).at(-1)!, blank); });
    await act(async () => { fireEvent.press(r.getAllByText('Bewaar als wens').at(-1)!); });
    expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ label: 'Sneakers' }));
    useOverlay.setState({ sheet: { id: 'check' }, toast: null });
    const c = await renderSheet(<Check categoryKey="kleding" amountText="80" />);
    await act(async () => { fireEvent.changeText(c.getAllByLabelText(t('name-optional', 'nl')).at(-1)!, blank); });
    await act(async () => { fireEvent.press(c.getAllByText('Bewaar als wens').at(-1)!); });
    expect(mockAdd).toHaveBeenLastCalledWith(expect.objectContaining({ label: 'Kleding' }));
  }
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
test('a shared title shows on Check', async () => {
  useOverlay.setState({ sheet: { id: 'check' } });
  const { getByText } = await renderSheet(<Check amountText="129,95" label="Nike Air Max 90" />);
  expect(getByText('Nike Air Max 90')).toBeTruthy();
});
