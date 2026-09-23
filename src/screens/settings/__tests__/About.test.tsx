import { render, fireEvent } from '@testing-library/react-native';
import { About } from '../About';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));

afterEach(() => {
  useSession.setState({ lang: 'en', demo: false });
  mockBack.mockClear();
});

test('Server row (demo-only) is hidden outside demo mode', async () => {
  useSession.setState({ lang: 'en', demo: false, theme: 'light' });
  const { queryByText } = await render(<About />);
  expect(queryByText('Kompas.Api 0.8')).toBeNull();
});

test('Server row (demo-only) shows in demo mode', async () => {
  useSession.setState({ lang: 'en', demo: true, theme: 'light' });
  const { getByText } = await render(<About />);
  expect(getByText('Kompas.Api 0.8')).toBeTruthy();
});

test('shows version and the privacy note', async () => {
  useSession.setState({ lang: 'en', demo: false, theme: 'light' });
  const { getByText } = await render(<About />);
  expect(getByText('0.1 (build 42)')).toBeTruthy();
  expect(getByText('Your data stays on your phone.')).toBeTruthy();
});

test('Licences/Privacy rows do not crash when pressed (no destination, no toast id)', async () => {
  useSession.setState({ lang: 'en', demo: false, theme: 'light' });
  const { getByText } = await render(<About />);
  await fireEvent.press(getByText('Licences'));
  await fireEvent.press(getByText('Privacy'));
  expect(mockBack).not.toHaveBeenCalled();
});
