import { render, fireEvent } from '@testing-library/react-native';
import { Hub } from '../Hub';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));

function renderScreen(demo: boolean, lang: 'en' | 'nl' | 'ar' = 'en') {
  useSession.setState({ lang, demo, theme: 'light' });
  return render(<Hub />);
}

afterEach(() => {
  useSession.setState({ demo: false, lang: 'en' });
  mockPush.mockClear();
  mockBack.mockClear();
});

test('demo rows (Server, Telegram) are hidden outside demo mode', async () => {
  const { queryByText } = await renderScreen(false);
  expect(queryByText('Server')).toBeNull();
  expect(queryByText('Telegram')).toBeNull();
});

test('demo rows (Server, Telegram) show in demo mode', async () => {
  const { getByText } = await renderScreen(true);
  expect(getByText('Server')).toBeTruthy();
  expect(getByText('Telegram')).toBeTruthy();
});

test('rows render in the prototype order (Server first, About last)', async () => {
  const { getAllByText } = await renderScreen(true);
  // 'e-mail' lowercase, not 'E-mail': a known (sub-pixel-diff) deviation from the prototype's literal
  // capitalisation — see useSettingsDemo.ts's HUB_DEFS comment and task-3-report.md.
  const names = ['Server', 'Banks', 'Receipts', 'e-mail', 'AI', 'Import', 'Backup', 'Telegram', 'Notifications', 'Language & theme', 'Diagnostics', 'About'];
  const escaped = names.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(names);
});

test('pressing a row navigates to its route', async () => {
  const { getByText } = await renderScreen(true);
  await fireEvent.press(getByText('Banks'));
  expect(mockPush).toHaveBeenCalledWith('/settings/banks');
});

test('back goes to Today', async () => {
  const { getByText } = await renderScreen(false);
  await fireEvent.press(getByText('Today'));
  expect(mockBack).toHaveBeenCalled();
});
