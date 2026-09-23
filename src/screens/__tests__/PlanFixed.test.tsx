import { render, fireEvent } from '@testing-library/react-native';
import { PlanFixed } from '../PlanFixed';
import { useFixed, type FixedModel } from '@/hooks/useFixed';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));
jest.mock('@/hooks/useFixed', () => ({ useFixed: jest.fn() }));
const mockUseFixed = useFixed as unknown as jest.Mock;

const MODEL: FixedModel = {
  summary: '€ 1.830 per month · paid € 680 this period, € 1.150 to go',
  groups: [
    {
      categoryKey: 'wonen',
      title: 'Housing',
      rows: [
        { id: 1, label: 'Rent', amountCents: 115000, day: 24, cadenceLabel: 'monthly, 24th', status: { text: 'expected 24 Sep', tone: 'ink-2' } },
        { id: 5, label: 'Energy · Eneco', amountCents: 14500, day: 1, cadenceLabel: 'monthly, 1st', status: { text: 'paid 1 Sep', tone: 'ink-2' } },
        { id: 6, label: 'Municipality', amountCents: 9500, day: null, cadenceLabel: 'quarterly', status: { text: 'not seen for 2 periods', tone: 'tight' } },
      ],
    },
    {
      categoryKey: 'verzekeringen',
      title: 'Insurance',
      rows: [
        { id: 7, label: 'Health insurance', amountCents: 14200, day: 28, cadenceLabel: 'monthly, 28th', status: { text: 'expected 28 Sep', tone: 'ink-2' } },
      ],
    },
  ],
};

function renderScreen(model: FixedModel | undefined = MODEL) {
  useSession.setState({ lang: 'en' });
  mockUseFixed.mockReturnValue({ data: model });
  return render(<PlanFixed />);
}

test('renders the title, summary, every group and row, in the prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen();
  expect(getByTestId('screen-plan-fixed')).toBeTruthy();
  expect(getByText('Fixed costs')).toBeTruthy();
  expect(getByText(MODEL.summary)).toBeTruthy();
  const groupTitles = getAllByText(/Housing|Insurance/).map((n) => n.props.children);
  expect(groupTitles).toEqual(['Housing', 'Insurance']);
  const rowLabels = getAllByText(/Rent|Energy|Municipality|Health insurance/).map((n) => n.props.children);
  expect(rowLabels).toEqual(['Rent', 'Energy · Eneco', 'Municipality', 'Health insurance']);
  expect(getByText('not seen for 2 periods')).toBeTruthy();
});

test('only the Huur row (id 1) navigates, to the stable demo-huur route', async () => {
  const { getByText, queryByText } = await renderScreen();
  await fireEvent.press(getByText('Rent'));
  expect(mockPush).toHaveBeenCalledWith('/plan/fixed/demo-huur');
  mockPush.mockClear();
  // Municipality (id 6, quarterly) has no onclick in the prototype — pressing it does nothing.
  await fireEvent.press(getByText('Municipality'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(queryByText('Municipality')).toBeTruthy();
});
