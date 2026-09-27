import { render } from '@testing-library/react-native';
import { Txt } from '../Txt';
import { LtrText } from '../LtrText';
import { useSession } from '@/state/session';

// Settings → Taal & thema: in Arabic the owner can choose Arabic-Indic digits; every displayed number follows.
afterEach(() => useSession.setState({ lang: 'en', digits: 'latn' }));

test('Arabic with Arabic-Indic digits shows ٠–٩ in text and amounts', async () => {
  useSession.setState({ lang: 'ar', digits: 'arab' });
  const { getByText } = await render(<><Txt>بقيت 3 خطوات</Txt><LtrText style="figure">€ 1.234,56</LtrText></>);
  expect(getByText(/بقيت ٣ خطوات/)).toBeTruthy();
  expect(getByText('€ ١.٢٣٤,٥٦')).toBeTruthy();
});

test('Western digits stay Western, and other languages never convert', async () => {
  useSession.setState({ lang: 'ar', digits: 'latn' });
  expect((await render(<LtrText>€ 1.234,56</LtrText>)).getByText('€ 1.234,56')).toBeTruthy();
  useSession.setState({ lang: 'en', digits: 'arab' });
  expect((await render(<LtrText>€ 1.234,56</LtrText>)).getByText('€ 1.234,56')).toBeTruthy();
});
