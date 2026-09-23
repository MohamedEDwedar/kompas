import { render, within } from '@testing-library/react-native';
import { PaceRuler } from '../PaceRuler';
import { HeroNumber } from '../HeroNumber';
import { useSession } from '@/state/session';

test('ruler fill width follows spent/limit and clamps at 100 % when over', async () => {
  const { getByTestId } = await render(<PaceRuler categoryKey="uiteten" label="Uit eten" spentCents={9600} limitCents={9000} status="over" elapsed={0.677} />);
  expect(getByTestId('ruler-fill').props.style).toEqual(expect.objectContaining({ width: '100%' }));
  expect(getByTestId('ruler-over')).toBeTruthy();
});

test('ruler tick sits at the elapsed fraction from the inline start', async () => {
  const { getByTestId } = await render(<PaceRuler categoryKey="boodschappen" label="Boodschappen" spentCents={31200} limitCents={48000} status="fine" elapsed={0.677} />);
  const style = getByTestId('ruler-tick').props.style;
  expect(style).toEqual(expect.objectContaining({ start: '67.7%' }));
  expect(style.left).toBeUndefined();
  expect(style.transform).toBeUndefined();
});

test('in Arabic the tick shifts one tick-width toward the end, like the prototype translateX(100%)', async () => {
  useSession.setState({ lang: 'ar' });
  try {
    const { getByTestId } = await render(<PaceRuler categoryKey="boodschappen" label="Boodschappen" spentCents={31200} limitCents={48000} status="fine" elapsed={0.677} />);
    expect(getByTestId('ruler-tick').props.style).toEqual(expect.objectContaining({ start: '67.7%', transform: [{ translateX: 2 }] }));
  } finally {
    useSession.setState({ lang: 'en' });
  }
});

test('hero shows an em dash when there is no figure', async () => {
  const { getByText } = await render(<HeroNumber safeCents={null} meta="x" />);
  expect(getByText('—')).toBeTruthy();
});

test('in Arabic the over-badge keeps "+ € 6" in reading order (LTR isolate), as ar/today.png', async () => {
  useSession.setState({ lang: 'ar' });
  try {
    const { getByTestId } = await render(<PaceRuler categoryKey="uiteten" label="Uit eten" spentCents={9600} limitCents={9000} status="over" elapsed={0.677} />);
    expect(within(getByTestId('ruler-over')).getByText('⁦+ € 6⁩')).toBeTruthy();
  } finally {
    useSession.setState({ lang: 'en' });
  }
});
