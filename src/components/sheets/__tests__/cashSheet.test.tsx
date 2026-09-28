import type { ReactNode } from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { Cash } from '../Cash';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

// Phase 6b Task 6 (§15.14): outside demo the Cash sheet notes the purchase in its category.
const mockAddCash = jest.fn(async (_v: unknown) => 1);
jest.mock('@/hooks/usePlanWrites', () => ({ useAddCash: () => ({ mutateAsync: mockAddCash }) }));
jest.mock('@/hooks/useToday', () => ({ useToday: () => ({ data: { categories: [] } }) }));
jest.mock('@/hooks/useCategories', () => ({ useCategories: () => ({ data: ['boodschappen', 'koffie', 'uiteten', 'vervoer', 'overig', 'kleding'].map((key, i) => ({ id: i + 1, key, label: key === 'koffie' ? 'Koffie & snacks' : key[0].toUpperCase() + key.slice(1), kind: 'variable' })) }) }));

const renderSheet = (node: ReactNode) => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant>{node}</Sheet>)));
beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'nl', demo: false, state: null });
  useOverlay.setState({ sheet: { id: 'cash' }, toast: null });
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('the five cash categories are offered even without budgets; Opslaan stores amount, category and note', async () => {
  const { getByText, getByLabelText, queryByText } = await renderSheet(<Cash />);
  expect(queryByText('Kleding')).toBeNull();
  await fireEvent.changeText(getByLabelText('Bedrag'), '3,50');
  await fireEvent.press(getByText('Koffie & snacks'));
  await fireEvent.changeText(getByLabelText('Notitie'), 'station');
  await act(async () => { fireEvent.press(getByText('Opslaan')); });
  expect(mockAddCash).toHaveBeenCalledWith({ amountCents: 350, categoryKey: 'koffie', note: 'station' });
  expect(useOverlay.getState().toast?.text).toBe('Contant genoteerd');
});

test('without an amount it asks for one and stores nothing', async () => {
  const { getByText } = await renderSheet(<Cash />);
  await act(async () => { fireEvent.press(getByText('Opslaan')); });
  expect(getByText('Vul een bedrag in.')).toBeTruthy();
  expect(mockAddCash).not.toHaveBeenCalled();
});

// English first (Task 5): the amount field reads Arabic-Indic digits with Arabic's own marks, and the other conventions.
test.each([
  ['ar', '١٬٢٨٤٫٥٠', 128450],
  ['ar', '١٢٫٥', 1250],
  ['en', '1,284.50', 128450],
  ['nl', '1.284,50', 128450],
] as const)('in %s typing "%s" stores %i cents', async (lang, typed, cents) => {
  const { t } = require('@/i18n') as typeof import('@/i18n');
  useSession.setState({ lang });
  const { getByText, getByLabelText } = await renderSheet(<Cash />);
  await fireEvent.changeText(getByLabelText(t('amount', lang)), typed);
  await act(async () => { fireEvent.press(getByText(t('save', lang))); });
  expect(mockAddCash).toHaveBeenCalledWith({ amountCents: cents, categoryKey: 'boodschappen', note: null });
});
