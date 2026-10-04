import { render, fireEvent } from '@testing-library/react-native';
import { PlanFixed } from '../PlanFixed';
import { useFixed, type FixedModel } from '@/hooks/useFixed';
import { useSession } from '@/state/session';
import { formatCents } from '@/lib/money';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));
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

test('every row opens its own detail by commitment id (final-review M6)', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Rent'));
  expect(mockPush).toHaveBeenLastCalledWith('/plan/fixed/1');
  await fireEvent.press(getByText('Municipality'));
  expect(mockPush).toHaveBeenLastCalledWith('/plan/fixed/6');
  expect(mockPush).toHaveBeenCalledTimes(2);
});

// Household sharing S2: a shared row says "shared · your share €575" (the whole bill stays at the right) instead of its cadence.
const SHARED: FixedModel = { ...MODEL, groups: [{ ...MODEL.groups[0], rows: [{ ...MODEL.groups[0].rows[0], share: { cents: 57500, name: 'Sara', hue: 'vers', others: 1 } }, MODEL.groups[0].rows[1]] }] };

test.each([
  ['en', 'shared · your share', '€575.00', '€1,150.00'],
  ['nl', 'gedeeld · jouw deel', '€ 575,00', '€ 1.150,00'],
  ['ar', 'مشترك · حصتك', '575', '1,150'],
] as const)('a shared row in %s: the share marker, the share and the whole bill, amounts isolated', async (lang, marker, shareText, wholeText) => {
  const share = lang === 'ar' ? formatCents(57500, { lang }) : shareText;
  const whole = lang === 'ar' ? formatCents(115000, { lang }) : wholeText;
  useSession.setState({ lang });
  mockUseFixed.mockReturnValue({ data: SHARED });
  const { getByText, queryByText, getAllByTestId } = await render(<PlanFixed />);
  expect(getByText(marker)).toBeTruthy();
  expect(getByText(share)).toBeTruthy();
  expect(getByText(whole)).toBeTruthy();
  expect(getAllByTestId('shared-marker')).toHaveLength(1);
  expect(queryByText(/Sara/)).toBeNull(); // the row shows her avatar, not her name
});

test('an unshared row keeps its cadence line and no marker', async () => {
  const { queryByTestId, getByText } = await renderScreen();
  expect(queryByTestId('shared-marker')).toBeNull();
  expect(getByText('monthly, 24th')).toBeTruthy();
});
