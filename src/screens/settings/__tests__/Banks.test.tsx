import { render } from '@testing-library/react-native';
import { Banks } from '../Banks';
import { useSession } from '@/state/session';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));

beforeEach(() => { useSession.setState({ lang: 'en', theme: 'light', demo: false, state: null }); });

// The pixel gate can't see same-shape rows in the wrong order (controller ruling 3) — this pins
// prototype/parts/4c-extra-screens.html:132-134's connection order: ABN AMRO, bunq, then the CAMT import.
test('lists bank connections in the prototype order', async () => {
  const { getAllByText } = await render(<Banks />);
  const names = getAllByText(/^(ABN AMRO|bunq|Imported \(CAMT\))$/).map((el) => el.props.children);
  expect(names).toEqual(['ABN AMRO', 'bunq', 'Imported (CAMT)']);
});
