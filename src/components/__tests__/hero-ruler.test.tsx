import { render } from '@testing-library/react-native';
import { PaceRuler } from '../PaceRuler';
import { HeroNumber } from '../HeroNumber';

test('ruler fill width follows spent/limit and clamps at 100 % when over', async () => {
  const { getByTestId } = await render(<PaceRuler categoryKey="uiteten" label="Uit eten" spentCents={9600} limitCents={9000} status="over" elapsed={0.677} />);
  expect(getByTestId('ruler-fill').props.style).toEqual(expect.objectContaining({ width: '100%' }));
  expect(getByTestId('ruler-over')).toBeTruthy();
});

test('ruler tick sits at the elapsed fraction', async () => {
  const { getByTestId } = await render(<PaceRuler categoryKey="boodschappen" label="Boodschappen" spentCents={31200} limitCents={48000} status="fine" elapsed={0.677} />);
  expect(getByTestId('ruler-tick').props.style).toEqual(expect.objectContaining({ left: '67.7%' }));
});

test('hero shows an em dash when there is no figure', async () => {
  const { getByText } = await render(<HeroNumber safeCents={null} meta="x" />);
  expect(getByText('—')).toBeTruthy();
});
