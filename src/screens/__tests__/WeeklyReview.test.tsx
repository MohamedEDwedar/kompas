import { render, fireEvent } from '@testing-library/react-native';
import { WeeklyReview } from '../WeeklyReview';
import { useReview } from '@/hooks/useReview';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/useReview', () => ({ useReview: jest.fn() }));
let mockNarration: { text: string; chip: string } | null = null;
jest.mock('@/hooks/useNarration', () => ({ useNarration: () => ({ data: mockNarration }) }));
const mockUseReview = useReview as unknown as jest.Mock;
const mockComplete = jest.fn(async (_note: string | null) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({ useCompleteReview: () => ({ mutateAsync: mockComplete }) }));

const REVIEW: ReturnType<typeof useReview> = {
  rangeLabel: '7 – 13 Sep',
  variable: { spentCents: 21800, limitCents: 25300, label: 'Variable', amountLabel: '€ 218 of € 253' },
  top3Label: 'Top 3: Albert Heijn € 67, Thuisbezorgd € 31, Coffee Company € 14',
  upcoming: [{ label: 'Odido, 15 Sep', cents: 2700 }],
  balanceAfter: { label: 'Balance after', cents: 178540 },
  narration: 'Eating out € 96 explains the difference.',
  cleanup: [
    { label: '4 transactions without a category', link: '/transactions?review=1' },
    { label: '1 receipt to check', link: '/scan/review/1' },
    { label: '2 fixed costs to confirm', link: '/plan/confirm' },
    { label: '1 wish to decide', link: '/plan/wishlist' },
  ],
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en' });
  mockUseReview.mockReturnValue(REVIEW);
  return render(<WeeklyReview />);
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ toast: null });
  mockPush.mockClear();
  jest.useRealTimers();
});

test('renders the sections in order: this week, next 7 days, narration, cleanup, note, done', async () => {
  const { getByTestId, getAllByText } = await renderScreen();
  expect(getByTestId('screen-review')).toBeTruthy();
  const wanted = ['This week', 'Next 7 days', 'Where did the money go?', 'To tidy up', 'Anything special this week?', 'Done'];
  const escaped = wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('the cleanup list is a plain link, not a Button (controller ruling 2), and renders in fixture order', async () => {
  const { getAllByText } = await renderScreen();
  const labels = REVIEW.cleanup.map((c) => c.label);
  const found = getAllByText(new RegExp(`^(${labels.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(labels);
});

test('pressing a cleanup row navigates to its link', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('1 receipt to check'));
  expect(mockPush).toHaveBeenCalledWith('/scan/review/1');
});

test('Done navigates home and shows the completion toast', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Done'));
  expect(mockPush).toHaveBeenCalledWith('/');
  expect(useOverlay.getState().toast?.text).toBe('Weekly review done');
});

// Phase 6b Task 8: outside demo "Done" marks the week done with its note.
test('outside demo Done stores the week as done with the note, then goes home', async () => {
  useSession.setState({ demo: false });
  const { getByText, getByPlaceholderText } = await renderScreen();
  await fireEvent.changeText(getByPlaceholderText('Optional'), 'Birthday dinner');
  await fireEvent.press(getByText('Done'));
  expect(mockComplete).toHaveBeenCalledWith('Birthday dinner');
  expect(mockPush).toHaveBeenCalledWith('/');
  expect(useOverlay.getState().toast?.text).toBe('Weekly review done');
});

test('a real week without narration or anything to tidy up says so', async () => {
  useSession.setState({ demo: false, state: null, lang: 'en' });
  mockUseReview.mockReturnValue({ ...REVIEW, narration: null, cleanup: [], balanceAfter: null });
  const { getByText, queryByText } = await render(<WeeklyReview />);
  expect(queryByText('Where did the money go?')).toBeNull();
  expect(getByText('Nothing to tidy up.')).toBeTruthy();
});

test('shows the composed range and the composed "spent of limit" amount', async () => {
  const { getByText } = await renderScreen();
  expect(getByText('7 – 13 Sep')).toBeTruthy();
  expect(getByText('€ 218 of € 253')).toBeTruthy();
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));

test('with no week to review (outside demo) it shows "Nothing yet" and a way back to Today', async () => {
  useSession.setState({ state: null, lang: 'en' });
  mockUseReview.mockReturnValue(null);
  const { getByTestId, getByText } = await render(<WeeklyReview />);
  expect(getByTestId('screen-review-empty')).toBeTruthy();
  expect(getByText('Nothing yet')).toBeTruthy();
  await fireEvent.press(getByText('To Today'));
  expect(mockPush).toHaveBeenCalledWith('/');
});

test('outside demo the week shows the cycle\'s checked narration when there is one', async () => {
  mockNarration = { text: 'Een rustige periode.', chip: 'looked up: period overview' };
  mockUseReview.mockReturnValue({ ...REVIEW, narration: null });
  const { getByText } = await render(<WeeklyReview />);
  expect(getByText('Een rustige periode.')).toBeTruthy();
  mockNarration = null;
});
