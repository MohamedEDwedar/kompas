import { StyleSheet } from 'react-native';
import { render, fireEvent, within } from '@testing-library/react-native';
import { PlanFixed } from '../PlanFixed';
import { useFixed, type FixedModel, type FixedRow } from '@/hooks/useFixed';
import { useSession } from '@/state/session';
import { formatCents } from '@/lib/money';
import { useOverlay } from '@/state/overlay';
import { textEnd } from '@/components/Table';

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: { filter?: string } = {};
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }), useLocalSearchParams: () => mockParams }));
jest.mock('@/hooks/useFixed', () => ({ useFixed: jest.fn() }));
const mockUseFixed = useFixed as unknown as jest.Mock;

const MODEL: FixedModel = {
  summary: '€ 1.830 per month · paid € 680 this period, € 1.150 to go',
  groups: [
    {
      categoryKey: 'wonen',
      title: 'Housing',
      rows: [
        { id: 1, label: 'Rent', amountCents: 115000, day: 24, cadenceLabel: 'monthly, 24th', amountUnknown: false, status: { text: 'expected 24 Sep', tone: 'ink-2' } },
        { id: 5, label: 'Energy · Eneco', amountCents: 14500, day: 1, cadenceLabel: 'monthly, 1st', amountUnknown: false, status: { text: 'paid 1 Sep', tone: 'ink-2' } },
        { id: 6, label: 'Municipality', amountCents: 9500, day: null, cadenceLabel: 'quarterly', amountUnknown: false, status: { text: 'not seen for 2 periods', tone: 'tight' } },
      ],
    },
    {
      categoryKey: 'verzekeringen',
      title: 'Insurance',
      rows: [
        { id: 7, label: 'Health insurance', amountCents: 14200, day: 28, cadenceLabel: 'monthly, 28th', amountUnknown: false, status: { text: 'expected 28 Sep', tone: 'ink-2' } },
      ],
    },
  ],
  ending: [],
  yearly: [],
  yearlySummary: '€0 per month set aside',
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

const ENDING: FixedRow[] = [
  { id: 5, label: 'Energy · Eneco', amountCents: 14500, day: null, cadenceLabel: '€145 per month · Notice by 30 Jan', amountUnknown: false, status: { text: 'ends 1 Mar', tone: 'tight' } },
  { id: 8, label: 'Mobile · Odido', amountCents: 0, day: null, cadenceLabel: 'amount unknown · Edit', amountUnknown: true, status: { text: '', tone: 'ink-2' } },
];

test('"With an end date" lists the fixed costs that end; "All" brings the groups back', async () => {
  const { getByText, queryByText, getByTestId } = await renderScreen({ ...MODEL, ending: ENDING });
  await fireEvent.press(getByText('With an end date'));
  expect(getByTestId('screen-plan-fixed-ending')).toBeTruthy(); // the frame's own id
  expect(getByText('2 with an end date · 1 notice deadline soon')).toBeTruthy();
  expect(getByText('Mobile · Odido')).toBeTruthy();
  expect(getByText('€145 per month · Notice by 30 Jan')).toBeTruthy();
  expect(getByText('ends 1 Mar')).toBeTruthy();
  expect(queryByText('Rent')).toBeNull();
  await fireEvent.press(getByText('All'));
  expect(getByText('Rent')).toBeTruthy();
  expect(queryByText('Mobile · Odido')).toBeNull();
});

test('a row whose amount is unknown opens its detail, where Edit is', async () => {
  const { getByText } = await renderScreen({ ...MODEL, ending: ENDING });
  await fireEvent.press(getByText('With an end date'));
  await fireEvent.press(getByText('Mobile · Odido'));
  expect(mockPush).toHaveBeenCalledWith('/plan/fixed/8');
});

// Clarity C6: every cost that is not monthly, with what is set aside for it (Screen/PlanFixed-Yearly).
const YEARLY: FixedModel = {
  ...MODEL,
  yearlySummary: '€165 per month set aside',
  yearly: [
    { id: 15, label: 'Holiday', amountCents: 120000, day: null, cadenceLabel: 'yearly, July', amountUnknown: false, status: { text: '€100 per month set aside', tone: 'ink-2' } },
    { id: 6, label: 'Municipality', amountCents: 9500, day: null, cadenceLabel: 'quarterly', amountUnknown: false, status: { text: 'not seen for 2 periods', tone: 'tight' } },
  ],
};
afterEach(() => { mockParams = {}; });

test('"Yearly and quarterly" lists the costs that are not monthly with their month and what is set aside; "All" brings the groups back', async () => {
  const { getByText, queryByText, getByTestId } = await renderScreen(YEARLY);
  await fireEvent.press(getByText('Yearly and quarterly'));
  expect(getByTestId('screen-plan-fixed-yearly')).toBeTruthy(); // the frame's own id
  expect(getByText('€165 per month set aside')).toBeTruthy();
  expect(queryByText('Rent')).toBeNull();
  for (const text of ['Holiday', 'yearly, July', '€1,200.00', '€100 per month set aside', 'Municipality', 'quarterly', 'not seen for 2 periods']) expect(getByText(text)).toBeTruthy();
  await fireEvent.press(getByText('Holiday'));
  expect(mockPush).toHaveBeenLastCalledWith('/plan/fixed/15');
  await fireEvent.press(getByText('All'));
  expect(getByText('Rent')).toBeTruthy();
  expect(queryByText('Holiday')).toBeNull();
});

test('?filter=yearly opens on that list, and Back goes to all fixed costs', async () => {
  mockParams = { filter: 'yearly' };
  mockBack.mockClear();
  const { getByTestId, getAllByText } = await renderScreen(YEARLY);
  expect(getByTestId('screen-plan-fixed-yearly')).toBeTruthy();
  await fireEvent.press(getAllByText('Fixed costs')[0]); // the header's Back; the second is the title
  expect(getByTestId('screen-plan-fixed')).toBeTruthy();
  expect(mockBack).not.toHaveBeenCalled();
});

test('an unknown filter in a link shows all fixed costs', async () => {
  mockParams = { filter: 'weekly' };
  expect((await renderScreen(YEARLY)).getByTestId('screen-plan-fixed')).toBeTruthy();
});

// Review of Task 12, M-3: "€100 per month set aside" at large text took the row; the name keeps its part and the text wraps at the end edge.
test.each(['en', 'ar'] as const)('in %s the amount and the status take at most a part of the row', async (lang) => {
  useSession.setState({ lang });
  mockUseFixed.mockReturnValue({ data: MODEL });
  const r = await render(<PlanFixed />);
  const [end] = r.getAllByTestId('fixed-row-end');
  expect(StyleSheet.flatten(end.props.style)).toMatchObject({ maxWidth: '55%', flexShrink: 1, alignItems: 'flex-end' });
  expect(StyleSheet.flatten(within(end).getByText('expected 24 Sep').props.style)).toMatchObject({ textAlign: textEnd(lang) });
});

// M-6: the address of the old page opens this list on an app without such costs too.
test('no yearly or quarterly costs: it says so with a button to add one, and names no amount', async () => {
  mockParams = { filter: 'yearly' };
  const r = await renderScreen({ ...MODEL, yearly: [] });
  mockParams = {};
  expect(r.queryByText(/set aside/)).toBeNull();
  const empty = within(r.getByTestId('fixed-yearly-empty'));
  expect(empty.getByText('Nothing yet')).toBeTruthy();
  useOverlay.setState({ sheet: null });
  await fireEvent.press(empty.getByText('Add'));
  expect(useOverlay.getState().sheet?.id).toBe('candidate');
});
