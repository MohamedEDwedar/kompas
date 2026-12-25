import { render } from '@testing-library/react-native';
import { Txt } from '../Txt';
import { LtrText } from '../LtrText';
import { runtime } from '@/platform/runtime';
import { useSession } from '@/state/session';

// The pixel gate is blind to amount order (final review I1): in an RTL paragraph a bare "+ € 6" reorders
// to "6 € +" unless the amount sits in an LTR isolate, as the prototype's t() puts it (9-i18n.html:56).
const LRI = '⁦', PDI = '⁩';
afterEach(() => useSession.setState({ lang: 'en', digits: 'auto' }));

test('in Arabic a plain Txt LTR-isolates bare amounts: signed delta and bare amount', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByTestId } = await render(<><Txt testID="d">{'+ € 6'}</Txt><Txt testID="b">{'€ 312'}</Txt><Txt testID="s">{'+ '}{'€ 120'}</Txt></>);
  expect(getByTestId('d').props.children).toEqual([`${LRI}+ € 6${PDI}`]);
  expect(getByTestId('b').props.children).toEqual([`${LRI}€ 312${PDI}`]);
  expect(getByTestId('s').props.children).toEqual([`${LRI}+ € 120${PDI}`]);
});

test('in Arabic a percentage is not isolated (the prototype isolates only € amounts) and reads RTL', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByTestId } = await render(<Txt testID="p">{'13 %'}</Txt>);
  expect(getByTestId('p').props.children).toEqual(['13 %']);
  expect(getByTestId('p').props.style).toEqual(expect.objectContaining({ direction: 'rtl' }));
});

test('already-isolated text and LtrText are left as they are', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByTestId } = await render(<><Txt testID="i">{`من ${LRI}€ 480${PDI}`}</Txt><LtrText testID="l">{'€ 312'}</LtrText></>);
  expect(getByTestId('i').props.children).toEqual([`من ${LRI}€ 480${PDI}`]);
  expect(getByTestId('l').props.children).toBe('€ 312');
});

test('non-Arabic text is left as it is', async () => {
  const { getByTestId } = await render(<Txt testID="e">{'+ € 6'}</Txt>);
  expect(getByTestId('e').props.children).toBe('+ € 6');
});

// Identity refresh (kompas-ui-spec.md §2.2, 24 Sep 2026): display styles set in Fraunces, UI in Manrope;
// Arabic words in Noto Naskh (display) / Noto Sans Arabic (UI); figures stay Fraunces in every language.
test('display styles use Fraunces and UI styles use Manrope', async () => {
  const { getByTestId } = await render(<><Txt testID="h" style="hero">1</Txt><Txt testID="b">b</Txt><Txt testID="t" style="title">T</Txt></>);
  expect(getByTestId('h').props.style.fontFamily).toBe('Fraunces_600SemiBold');
  expect(getByTestId('b').props.style.fontFamily).toBe('Manrope_400Regular');
  expect(getByTestId('t').props.style.fontFamily).toBe('Fraunces_600SemiBold');
});

test('in Arabic words use Noto Naskh / Noto Sans Arabic while numeric display text with Latin digits stays Fraunces', async () => {
  useSession.setState({ lang: 'ar', digits: 'latn' });
  const { getByTestId } = await render(<><Txt testID="t" style="title">T</Txt><Txt testID="m" style="meta">m</Txt><LtrText testID="f" style="figure">€ 1</LtrText></>);
  expect(getByTestId('t').props.style.fontFamily).toBe('NotoNaskhArabic_600SemiBold');
  expect(getByTestId('m').props.style.fontFamily).toBe('NotoSansArabic_400Regular');
  expect(getByTestId('f').props.style.fontFamily).toBe('Fraunces_600SemiBold');
});

// Arabic-Indic digits (Arabic's default) have no glyphs in Fraunces: numeric text takes the Arabic display face.
test('in Arabic with Arabic-Indic digits numeric display text takes the Arabic face', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByTestId } = await render(<LtrText testID="f" style="figure">١٢ يورو</LtrText>);
  expect(getByTestId('f').props.style.fontFamily).toBe('NotoNaskhArabic_600SemiBold');
});

// Android cuts a text at its own box, and React Native ends the last line's box at the line height: the dots under a final ya lie below it.
test('Arabic on Android has room under its last line, without moving what is below it; nowhere else', async () => {
  const styleOf = async (lang: 'en' | 'ar', os: 'android' | 'web', textStyle?: object) => {
    useSession.setState({ lang });
    const as = jest.replaceProperty(runtime, 'os', os);
    try {
      const { getByTestId, unmount } = await render(<Txt testID="t" textStyle={textStyle}>في</Txt>);
      const { paddingBottom, marginBottom } = getByTestId('t').props.style;
      await unmount();
      return [paddingBottom, marginBottom];
    } finally { as.restore(); }
  };
  expect(await styleOf('ar', 'android')).toEqual([4, -4]);
  expect(await styleOf('ar', 'android', { marginBottom: 12, paddingVertical: 2 })).toEqual([6, 8]);
  expect(await styleOf('ar', 'web')).toEqual([undefined, undefined]);
  expect(await styleOf('en', 'android')).toEqual([undefined, undefined]);
});
