import { render } from '@testing-library/react-native';
import { Txt } from '../Txt';
import { LtrText } from '../LtrText';
import { MoneyText } from '../../MoneyText';
import { useSession } from '@/state/session';
import { stepsDone } from '@/i18n/compose';
import { arText } from '@/test-utils/arabic';

// Settings → Language & theme: Arabic shows Arabic-Indic digits unless the owner chose Latin (English first, Task 4). The
// digits come from the formatters and the i18n layer (src/lib/format.ts) — the one place — and Txt shows its text as given.
afterEach(() => useSession.setState({ lang: 'en', digits: 'auto' }));

test('Arabic shows ٠–٩ in composed text and amounts by default', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByText } = await render(<><Txt>{stepsDone(3, 4)}</Txt><MoneyText cents={123456} size="figure" /></>);
  expect(getByText('٣ من ٤')).toBeTruthy();
  expect(getByText(arText('١٬٢٣٤٫٥٦ يورو'))).toBeTruthy();
});

test('Latin digits chosen: the same Arabic layout with 0–9; other languages never convert', async () => {
  useSession.setState({ lang: 'ar', digits: 'latn' });
  expect((await render(<MoneyText cents={123456} size="figure" />)).getByText(arText('1٬234٫56 يورو'))).toBeTruthy();
  useSession.setState({ lang: 'en', digits: 'arab' });
  expect((await render(<MoneyText cents={123456} size="figure" />)).getByText('€1,234.56')).toBeTruthy();
});

test('Txt never converts digits itself (the formatter already did)', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByText } = await render(<><Txt>بقيت 3 خطوات</Txt><LtrText>€ 1.234,56</LtrText></>);
  expect(getByText('بقيت 3 خطوات')).toBeTruthy();
  expect(getByText('€ 1.234,56')).toBeTruthy();
});
