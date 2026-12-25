import { render, fireEvent } from '@testing-library/react-native';
import { About } from '../About';
import { aboutModel } from '@/hooks/settings/about';
import { useSession } from '@/state/session';
import { StyleSheet } from 'react-native';
import { __setPlatformForTests } from '@/platform/registry';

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

// Google's rules for an app that shows its translations: its name, a link and the disclaimer word for word (P-6).
test('Google Translate: the link opens Google’s page, and the disclaimer stands word for word, in English in every language', async () => {
  const open = jest.fn(async () => undefined);
  __setPlatformForTests({ urlOpener: { open, canOpen: async () => true } });
  const DISCLAIMER = 'THIS SERVICE MAY CONTAIN TRANSLATIONS POWERED BY GOOGLE. GOOGLE DISCLAIMS ALL WARRANTIES RELATED TO THE TRANSLATIONS, EXPRESS OR IMPLIED, INCLUDING ANY WARRANTIES OF ACCURACY, RELIABILITY, AND ANY IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.';
  try {
    for (const lang of ['en', 'nl', 'ar'] as const) {
      useSession.setState({ lang, demo: false, theme: 'light' });
      const r = await render(<About />);
      expect(StyleSheet.flatten(r.getByText(DISCLAIMER).props.style)).toMatchObject({ writingDirection: 'ltr' });
      await fireEvent.press(r.getByText('Google Translate'));
      await r.unmount();
    }
    expect(open.mock.calls).toEqual(Array(3).fill(['https://translate.google.com']));
  } finally {
    __setPlatformForTests();
  }
});
test('Google Translate: the sentence before the disclaimer', async () => {
  useSession.setState({ lang: 'en', demo: false, theme: 'light' });
  const { getByText } = await render(<About />);
  expect(getByText('Google translates some texts in Kompas. A translation can be wrong; the received text stays under it.')).toBeTruthy();
});
