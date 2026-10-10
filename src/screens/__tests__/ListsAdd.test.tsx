import { act, fireEvent, render } from '@testing-library/react-native';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { DEMO_LISTS } from '@/data/demo/lists';
import { Lists } from '../Lists';

// Final fix A6: "Add an item" waits while the open lists load, and starts a list when only finished ones exist.
let mockLists: { current: unknown; history: unknown };
jest.mock('@/hooks/useLists', () => ({ useLists: () => ({ ...mockLists, hasMore: false, loadMore: jest.fn(), reuse: jest.fn() }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }), usePathname: () => '/shopping' }));

beforeEach(() => {
  useOverlay.setState({ sheet: null });
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
});

async function press() {
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(<Lists />), client));
  await settleQueries(client);
  await act(async () => { fireEvent.press(r.getByText('Add an item')); });
}

test('while the open lists are loading, Add an item does nothing', async () => {
  mockLists = { current: undefined, history: DEMO_LISTS.history };
  await press();
  expect(useOverlay.getState().sheet).toBeNull();
});

test('finished lists and no open list: Add an item opens new-list', async () => {
  mockLists = { current: [], history: DEMO_LISTS.history };
  await press();
  expect(useOverlay.getState().sheet?.id).toBe('new-list');
});
