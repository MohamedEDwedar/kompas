import { fireEvent, render } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { Sheet } from '../../Sheet';
import { Explain } from '../Explain';
import { useToday } from '@/hooks/useToday';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, navigate: mockNavigate }), usePathname: () => '/' }));
jest.mock('@/hooks/useToday', () => ({ useToday: jest.fn() }));
const mockUseToday = useToday as unknown as jest.Mock;
const explain = (o: object) => ({ incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, instalmentsCents: 0, instalments: [], freeCents: 41230, perDayCents: 3748, days: 11, ...o });
const show = () => render(withQueryClient(withSafeArea(<Sheet onClose={useOverlay.getState().closeSheet} instant><Explain /></Sheet>)));
beforeEach(() => { useSession.setState({ lang: 'en', demo: false }); useOverlay.setState({ sheet: { id: 'explain', props: { kind: 'left' } } }); });

test('the explain lists the instalments due, each with its day, when there are some', async () => {
  mockUseToday.mockReturnValue({ data: { explain: explain({ instalmentsCents: 10300, instalments: [{ label: 'Klarna · bol.com', date: '2026-09-18', amountCents: 10300 }], freeCents: 30930 }) } });
  const { getByText } = await show();
  expect(getByText('− Instalments due')).toBeTruthy();
  expect(getByText('Klarna · bol.com · 18 Sep · €103.00')).toBeTruthy();
});

test.each([
  ['− Fixed costs', '/plan/fixed'],
  ['− Yearly fixed costs', '/plan/fixed?filter=yearly'],
  ['− Savings (Buffer)', '/plan/savings'],
  ['− Instalments due', '/plan/outstanding'],
  ['− Variable spent', '/money/transactions'],
])('the row %s closes the sheet and pushes %s', async (label, route) => {
  mockPush.mockClear();
  mockNavigate.mockClear();
  mockUseToday.mockReturnValue({ data: { explain: explain({ instalmentsCents: 10300, instalments: [] }) } });
  const { getByText } = await show();
  await fireEvent.press(getByText(label));
  expect(mockPush.mock.calls).toEqual([[route]]);
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(useOverlay.getState().sheet).toBeNull();
});

test('the income row opens the income sheet', async () => {
  mockUseToday.mockReturnValue({ data: { explain: explain({}) } });
  const { getByText } = await show();
  await fireEvent.press(getByText('Income this period'));
  expect(useOverlay.getState().sheet?.id).toBe('income');
});

test('without instalments the explain has no such row', async () => {
  mockUseToday.mockReturnValue({ data: { explain: explain({}) } });
  const { queryByText } = await show();
  expect(queryByText('− Instalments due')).toBeNull();
});
