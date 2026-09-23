import { render, fireEvent } from '@testing-library/react-native';
import { PlanBudgets } from '../PlanBudgets';
import { useBudgets, type BudgetsModel } from '@/hooks/useBudgets';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));
jest.mock('@/hooks/useBudgets', () => ({ useBudgets: jest.fn() }));
const mockUseBudgets = useBudgets as unknown as jest.Mock;

const MODEL: BudgetsModel = {
  total: '€ 1.120 per periode · 24 aug – 23 sep',
  elapsed: 21 / 31,
  rows: [
    { key: 'boodschappen', label: 'Boodschappen', nibud: '€ 420', median: '€ 540', limit: '€ 480', spentCents: 31200, limitCents: 48000, status: 'fine' },
    { key: 'uiteten', label: 'Uit eten', nibud: '€ 60', median: '€ 110', limit: '€ 90', spentCents: 9600, limitCents: 9000, status: 'over' },
    { key: 'bezorgd', label: 'Bezorgd', nibud: '—', median: '€ 58', limit: '€ 60', spentCents: 4400, limitCents: 6000, status: 'tight' },
    { key: 'koffie', label: 'Koffie & snacks', nibud: '—', median: '€ 38', limit: '€ 40', spentCents: 3100, limitCents: 4000, status: 'tight' },
    { key: 'vervoer', label: 'Vervoer', nibud: '€ 110', median: '€ 95', limit: '€ 120', spentCents: 4100, limitCents: 12000, status: 'fine' },
    { key: 'kleding', label: 'Kleding', nibud: '€ 70', median: '€ 120', limit: '€ 150', spentCents: 9600, limitCents: 15000, status: 'fine' },
    { key: 'overig', label: 'Overig', nibud: '—', median: '€ 40', limit: '€ 80', spentCents: 2270, limitCents: 8000, status: 'fine' },
  ],
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en' });
  mockUseBudgets.mockReturnValue({ data: MODEL });
  return render(<PlanBudgets />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  mockPush.mockClear();
  mockBack.mockClear();
});

// Order test (controller ruling 3: the pixel gate is blind to same-shape rows in the wrong order).
test('renders the budget table rows in model order', async () => {
  const { getByTestId, getAllByText } = await renderScreen();
  expect(getByTestId('screen-plan-budgets')).toBeTruthy();
  const labels = MODEL.rows.map((r) => r.label);
  const escaped = labels.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(labels);
});

test('renders a PaceRuler row for every budget', async () => {
  const { getAllByTestId } = await renderScreen();
  expect(getAllByTestId('ruler-fill')).toHaveLength(MODEL.rows.length);
});

test('the two secondary buttons navigate to Proposal and What-if', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Make a proposal'));
  expect(mockPush).toHaveBeenCalledWith('/plan/proposal');
  await fireEvent.press(getByText('What if…'));
  expect(mockPush).toHaveBeenCalledWith('/plan/what-if');
});
