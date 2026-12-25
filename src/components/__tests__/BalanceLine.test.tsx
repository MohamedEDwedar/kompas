import { fireEvent, render } from '@testing-library/react-native';
import { useSession } from '@/state/session';
import { BalanceLine } from '../BalanceLine';

beforeEach(() => useSession.setState({ lang: 'en', theme: 'light' }));
afterAll(() => useSession.setState({ lang: 'en' }));
const SARA = { name: 'Sara', hue: 'vers' }, CAS = { name: 'Cas', hue: 'koffie' };

test('one sentence with who owes whom, for the eye and for a screen reader, and a tap opens Shared', async () => {
  const onPress = jest.fn();
  const r = await render(<BalanceLine line={{ kind: 'owed', text: '⁨Sara⁩ owes you €86.40' }} others={[SARA]} onPress={onPress} />);
  await fireEvent.press(r.getByRole('button', { name: /Sara.? owes you €86\.40/ }));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(r.getByText('S')).toBeTruthy();
});

test('several members: the net with its amount and its sign, and everybody\'s avatar', async () => {
  const r = await render(<BalanceLine line={{ kind: 'net', text: 'Net balance', cents: -3000 }} others={[SARA, CAS]} onPress={jest.fn()} />);
  expect([r.getByText('Net balance'), r.getByText('−€30.00'), r.getByText('S'), r.getByText('C')]).toHaveLength(4);
});
