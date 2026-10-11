import { act, fireEvent, render } from '@testing-library/react-native';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { Agenda } from '../Agenda';

// Ruling 9c: any typed item that is shared or private (an appointment too) opens its sharing sheet first.
jest.mock('expo-router', () => ({ usePathname: () => '/agenda', useRouter: () => ({ push: jest.fn(), setParams: jest.fn() }), useLocalSearchParams: () => ({}) }));
jest.mock('@/hooks/useAgenda', () => ({
  useAgendaWrites: () => ({ setDone: jest.fn() }),
  useAgenda: () => ({
    empty: false, pastCount: 0, sharing: true,
    sections: [{ key: 'd', title: 'Today', rows: [{ key: 'k', type: 'appointment', title: 'Samen eten', sub: 'All day', subParts: ['All day'], alert: null, alertParts: [], amount: null, chips: [], tone: 'normal', tick: false, done: false, taskId: 5, priv: true }] }],
  }),
}));

test('a private typed appointment opens share-item with the edit form as its edit', async () => {
  useSession.setState({ lang: 'en', demo: true, state: null });
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(<Agenda />), client));
  await settleQueries(client);
  await act(async () => { fireEvent.press(r.getByText('Samen eten')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { type: 'task', localId: 5, edit: { sheet: 'agenda-item', props: { id: 5 } } } });
});
