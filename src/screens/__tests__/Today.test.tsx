import { render } from '@testing-library/react-native';
import { Today } from '../Today';
import { useToday, type TodayModel } from '@/hooks/useToday';
import { useSession } from '@/state/session';
import { belowZero } from '@/i18n/compose';

// Today reads `useToday()` (react-query) directly; mock it so each test controls the model without a
// database. `expo-router`'s useRouter is only ever used inside onPress closures below, never called
// during render, so a bare stub is enough (same reasoning as TabBar's tests using fake navigation props).
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/hooks/useToday', () => ({ useToday: jest.fn() }));
// TabScreen (shared BrandBar+header shell, Task 9) reads this hook for the bell/chat/settings cluster —
// mocked the same way useToday is, since it hits react-query/the db and isn't what these tests assert on.
jest.mock('@/hooks/useHeaderIcons', () => ({ useHeaderIcons: () => [] }));
const mockUseToday = useToday as unknown as jest.Mock;

// A fully-populated "data" state model; each test overrides only what that state changes, mirroring
// buildToday's own real shapes (src/hooks/useToday.ts) so the screen never sees an impossible model.
function baseModel(overrides: Partial<TodayModel> = {}): TodayModel {
  return {
    setup: false,
    payday: 24,
    cycle: { start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 20, left: 11, nextPayday: '2026-09-24' },
    hero: { safeCents: 41230, perDayEuros: 23, negative: false },
    balance: { cents: 205255, asOf: '2026-09-12', accounts: 2 },
    fixed: { remainingCents: 115000, foundCents: 183000, next: { label: 'Huur', date: '2026-09-24', status: 'fine' } },
    liabilitiesCents: 41200,
    categories: [
      { categoryKey: 'boodschappen', label: 'Boodschappen', spentCents: 31200, limitCents: 48000 },
      { categoryKey: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 },
    ],
    explain: { incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, freeCents: 41230, perDayCents: 3748, days: 11 },
    rulers: [
      { categoryKey: 'boodschappen', label: 'Boodschappen', spentCents: 31200, limitCents: 48000, status: 'fine' },
      { categoryKey: 'uiteten', label: 'Uit eten', spentCents: 9600, limitCents: 9000, status: 'over' },
      { categoryKey: 'vervoer', label: 'Vervoer', spentCents: 2000, limitCents: 6000, status: 'fine' },
    ],
    toConfirm: { fixed: 3, receipts: 2 },
    latest: [
      { id: 1, kind: 'transaction', name: 'Albert Heijn', merchantKey: 'albert heijn', searchHaystack: 'albert heijn', initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Boodschappen', commitmentLabel: null, amountCents: -2450, income: false, dateLabel: 'gisteren', hasReceipt: false, receiptId: null, needsReview: false, pending: false, mail: false, refunded: false, klarnaPlan: null, accountShort: 'Betaal' },
    ],
    sync: { state: 'ok', text: 'bijgewerkt 14:02' },
    banners: [],
    showReview: false,
    paydayBanner: false,
    ...overrides,
  };
}

function renderState(state: string | null, model: TodayModel) {
  useSession.setState({ state, lang: 'en' });
  mockUseToday.mockReturnValue({ data: model });
  return render(<Today />);
}

afterEach(() => useSession.setState({ state: null, lang: 'en' }));

test('data state shows the figures card, budgets and latest transactions', async () => {
  const { getByTestId, getByText } = await renderState(null, baseModel());
  expect(getByTestId('screen-today')).toBeTruthy();
  expect(getByText('Balance')).toBeTruthy();
  expect(getByText('Budgets')).toBeTruthy();
  expect(getByText('Albert Heijn')).toBeTruthy();
});

test('setup state shows the empty/import budgets state and no figures', async () => {
  const { getByTestId, getByText, queryByText } = await renderState(
    'setup',
    baseModel({ setup: true, payday: null, cycle: null, hero: null, balance: null, rulers: [], banners: [] }),
  );
  expect(getByTestId('screen-today-setup')).toBeTruthy();
  expect(getByText('After importing I will suggest budgets.')).toBeTruthy();
  expect(queryByText('Balance')).toBeNull();
});

test('nopayday state has no budgets section and shows the set-your-payday link', async () => {
  const { getByTestId, getByText, queryByText } = await renderState(
    'nopayday',
    baseModel({ payday: null, cycle: null, hero: null, rulers: [], paydayBanner: true, banners: [] }),
  );
  expect(getByTestId('screen-today-nopayday')).toBeTruthy();
  expect(getByText('Set your payday')).toBeTruthy();
  expect(queryByText('Budgets')).toBeNull();
});

test('payday state shows the review card and no figures card', async () => {
  const { getByTestId, getByText, queryByText } = await renderState(
    'payday',
    baseModel({ showReview: true, hero: { safeCents: 100500, perDayEuros: 32, negative: false }, banners: [] }),
  );
  expect(getByTestId('screen-today-payday')).toBeTruthy();
  expect(getByText('Weekly review ready')).toBeTruthy();
  expect(queryByText('Balance')).toBeNull();
});

test('negative state shows the below-zero meta and no Klarna row', async () => {
  const { getByTestId, getByText, queryByText } = await renderState(
    'negative',
    baseModel({ hero: { safeCents: -8410, perDayEuros: 0, negative: true }, banners: [] }),
  );
  expect(getByTestId('screen-today-negative')).toBeTruthy();
  expect(getByText(belowZero(8410, 'en'))).toBeTruthy();
  expect(queryByText('Klarna')).toBeNull();
});
