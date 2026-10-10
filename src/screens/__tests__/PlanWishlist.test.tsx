import { render, fireEvent } from '@testing-library/react-native';
import { PlanWishlist } from '../PlanWishlist';
import { useWishlist, type WishlistModel } from '@/hooks/useWishlist';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useWishlist', () => ({ useWishlist: jest.fn() }));
const mockUseWishlist = useWishlist as unknown as jest.Mock;

function model(): WishlistModel {
  return {
    meta: '€ 384 in wensen',
    items: [
      { id: 1, label: 'Sneakers', amountCents: 8000, status: { text: 'beslis nu', tone: 'tight' }, decide: { wishId: 1, label: 'Sneakers', amountCents: 8000, categoryKey: 'kleding', createdAt: '2026-08-30T10:00:00.000Z' } },
      { id: 2, label: 'Koptelefoon', amountCents: 24900, status: { text: 'beslis over 14 dagen', tone: 'ink-2' }, decide: { wishId: 2, label: 'Koptelefoon', amountCents: 24900, categoryKey: null, createdAt: '2026-09-13T08:00:00.000Z' } },
      { id: 3, label: 'Koptelefoon', amountCents: 2500, status: { text: 'beslis over 7 dagen', tone: 'ink-2' }, decide: { wishId: 3, label: 'Koptelefoon', amountCents: 2500, categoryKey: null, createdAt: '2026-09-13T09:00:00.000Z' } },
      { id: 4, label: 'Boodschappen', amountCents: 3000, status: { text: 'beslis over 7 dagen', tone: 'ink-2' }, decide: { wishId: 4, label: 'Boodschappen', amountCents: 3000, categoryKey: 'boodschappen', createdAt: '2026-09-13T09:30:00.000Z' } },
    ],
  };
}

function renderScreen() {
  useSession.setState({ lang: 'nl' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseWishlist.mockReturnValue({ data: model() });
  return render(<PlanWishlist />);
}

afterEach(() => {
  useSession.setState({ lang: 'en' });
  mockBack.mockClear();
});

test('renders the title, meta and rows in the prototype order (prototype/parts/3-scan-plan.html Screen/PlanWishlist)', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen();
  expect(getByTestId('screen-plan-wishlist')).toBeTruthy();
  expect(getByText('Wensen')).toBeTruthy();
  expect(getByText('€ 384 in wensen')).toBeTruthy();
  const wanted = ['Sneakers', 'beslis nu', 'Koptelefoon', 'beslis over 14 dagen', 'Koptelefoon', 'beslis over 7 dagen', 'Boodschappen', 'beslis over 7 dagen'];
  const found = getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
  expect(getByText('€ 80,00')).toBeTruthy();
  expect(getByText('€ 249,00')).toBeTruthy();
  expect(getByText('€ 25,00')).toBeTruthy();
  expect(getByText('€ 30,00')).toBeTruthy();
});

test('pressing a row opens the decide sheet', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Sneakers'));
  expect(useOverlay.getState().sheet).toEqual({ id: 'decide', props: { wishId: 1, label: 'Sneakers', amountCents: 8000, categoryKey: 'kleding', createdAt: '2026-08-30T10:00:00.000Z' }, instant: undefined });
});
