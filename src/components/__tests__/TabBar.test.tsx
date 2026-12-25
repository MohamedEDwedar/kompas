import { act, render } from '@testing-library/react-native';
import { TabBar, HIDDEN_ROUTES } from '../TabBar';
import { useSession } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';

const NAMES = ['index', 'money', 'plan', 'agenda', 'shopping', 'inbox', 'assistant', 'settings', 'scan'];
const routes = NAMES.map((name) => ({ key: `${name}-k`, name }));

async function bar(active: string) {
  const state = { index: routes.findIndex((r) => r.name === active), routes } as never;
  const descriptors = Object.fromEntries(routes.map((r) => [r.key, { options: {} }])) as never;
  const navigation = { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn() } as never;
  const insets = { top: 0, bottom: 0, left: 0, right: 0 } as never;
  return render(withSafeArea(<TabBar state={state} descriptors={descriptors} navigation={navigation} insets={insets} />));
}

beforeEach(() => useSession.setState({ lang: 'en' }));

test('five tabs in order, no centre scan button', async () => {
  const r = await bar('index');
  expect(r.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Today', 'Money', 'Plan', 'Agenda', 'Shopping']);
  expect(r.queryByLabelText('Scan receipt')).toBeNull();
});

test('the hidden routes highlight Today', async () => {
  expect(HIDDEN_ROUTES).toEqual({ inbox: 'index', assistant: 'index', settings: 'index', scan: 'index' });
  for (const hidden of ['inbox', 'assistant', 'settings']) {
    const r = await bar(hidden);
    const selected = r.getAllByRole('tab').filter((t) => t.props.accessibilityState.selected).map((t) => t.props.accessibilityLabel);
    expect(selected).toEqual(['Today']);
  }
});

test('a real tab highlights itself', async () => {
  const r = await bar('agenda');
  expect(r.getAllByRole('tab').filter((t) => t.props.accessibilityState.selected).map((t) => t.props.accessibilityLabel)).toEqual(['Agenda']);
});

test('the bar hides when the active screen sets tabBarStyle display none', async () => {
  const state = { index: routes.findIndex((r) => r.name === 'scan'), routes } as never;
  const descriptors = Object.fromEntries(routes.map((r) => [r.key, { options: r.name === 'scan' ? { tabBarStyle: { display: 'none' } } : {} }])) as never;
  const navigation = { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn() } as never;
  const r = await render(withSafeArea(<TabBar state={state} descriptors={descriptors} navigation={navigation} insets={{ top: 0, bottom: 0, left: 0, right: 0 } as never} />));
  expect(r.queryByTestId('tab-bar')).toBeNull();
});

test('the labels follow a language switch made after mount', async () => {
  const r = await bar('index');
  await act(async () => { useSession.setState({ lang: 'ar' }); });
  expect(r.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).not.toContain('Today');
});

// Five tabs share the width, so at the largest text a label broke inside a word ("Agend|a"). It grows to 1,4 times, what fits the narrowest phone, and stays on one line.
test('a label stays on one line, whatever the text size', async () => {
  const r = await bar('index');
  for (const label of ['Today', 'Money', 'Plan', 'Agenda', 'Shopping']) expect(r.getByText(label).props).toMatchObject({ numberOfLines: 1, maxFontSizeMultiplier: 1.4 });
});
