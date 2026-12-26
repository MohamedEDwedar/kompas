import { render, fireEvent } from '@testing-library/react-native';
import { About } from '../About';
import { aboutModel } from '@/hooks/settings/about';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));
// review fix-round-1: outside demo mode, About's version row reads Constants.expoConfig/.nativeBuildVersion
// (src/hooks/settings/about.ts's aboutModel) — mocked so that behaviour is deterministic here too.
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3' }, nativeBuildVersion: 44 } }));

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

test('demo mode shows the prototype fixture version and the privacy note', async () => {
  useSession.setState({ lang: 'en', demo: true, theme: 'light' });
  const { getByText } = await render(<About />);
  expect(getByText('0.1 (build 42)')).toBeTruthy();
  expect(getByText('Your data is stored on this phone, not on a server of Kompas.')).toBeTruthy();
});

// K-5: "processed locally only" was untrue as soon as the owner switches a service on.
test.each([
  ['en', 'Your data is stored on this phone, not on a server of Kompas.', 'What goes to the AI services you switch on is listed under Assistant.'],
  ['nl', 'Je gegevens staan op deze telefoon, niet op een server van Kompas.', 'Wat naar de AI-diensten gaat die jij aanzet, staat bij Assistent.'],
  ['ar', 'بياناتك محفوظة على هذا الهاتف، لا على خادم لـ Kompas.', 'ما يُرسل إلى خدمات الذكاء الاصطناعي التي تفعّلها مذكور في صفحة المساعد.'],
] as const)('where the data is, and where it says what is sent (%s)', async (lang, stored, sent) => {
  useSession.setState({ lang, demo: false, theme: 'light' });
  const { getByText } = await render(<About />);
  expect(getByText(stored)).toBeTruthy();
  expect(getByText(sent)).toBeTruthy();
});

test('outside demo mode, the version reads the real app config instead of the fixture', async () => {
  useSession.setState({ lang: 'en', demo: false, theme: 'light' });
  const { getByText, queryByText } = await render(<About />);
  expect(getByText('1.2.3 (build 44)')).toBeTruthy();
  expect(queryByText('0.1 (build 42)')).toBeNull();
});

test('Licences/Privacy rows do not crash when pressed (no destination, no toast id)', async () => {
  useSession.setState({ lang: 'en', demo: false, theme: 'light' });
  const { getByText } = await render(<About />);
  await fireEvent.press(getByText('Licences'));
  await fireEvent.press(getByText('Privacy'));
  expect(mockBack).not.toHaveBeenCalled();
});

// Closeout C: the model itself carries no server outside demo, and no "Server" row renders.
test('outside demo the about model has no server and the Server row is absent', async () => {
  useSession.setState({ lang: 'en', demo: false, theme: 'light' });
  expect(aboutModel(false).server).toBeNull();
  const { queryByText } = await render(<About />);
  expect(queryByText('Server')).toBeNull();
});
