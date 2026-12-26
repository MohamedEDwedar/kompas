import { render } from '@testing-library/react-native';
import { Txt } from '@/components/primitives/Txt';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { useSession } from '@/state/session';
import { digitAfterDot } from '@/test-utils/arabic';
import { dotLine } from '../compose';
import { isolateAmounts, t, tr } from '../index';

// F11: the zero of the Arabic digits is a dot. In a line from right to left the "·" between two parts then stands beside the number after it, and "· 5 October" reads as 50.
// Before a number the parts are divided by a comma; before a word the dot stays.
beforeEach(() => useSession.setState({ lang: 'ar', digits: 'auto' }));
afterEach(() => useSession.setState({ lang: 'en', digits: 'auto' }));
const bare = (s: string) => s.replace(/[\u061c\u200f\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');

test.each<[name: string, line: () => string, expected: string]>([
  ['a sentence of the dictionary', () => tr('€ 103,00 · 5 Oct', 'ar'), '١٠٣٫٠٠ يورو، ٥ أكتوبر'],
  ['parts put together', () => isolateAmounts(`${t('next-instalment', 'ar')} · ${formatDay('2026-10-05', 'ar')} · ${formatCents(10300, { lang: 'ar' })}`, 'ar'), 'القسط التالي، ٥ أكتوبر، ١٠٣٫٠٠ يورو'],
  ['an amount with a sign', () => isolateAmounts(`${t('fixed-costs', 'ar')} · ${formatCents(-10300, { lang: 'ar', sign: 'auto' })}`, 'ar'), 'التكاليف الثابتة، −١٠٣٫٠٠ يورو'],
  ['before a word', () => tr('Klarna · Zalando', 'ar'), 'Klarna · Zalando'],
  ['a number before the dot, a word after it', () => isolateAmounts(`${formatCents(10300, { lang: 'ar' })} · Klarna`, 'ar'), '١٠٣٫٠٠ يورو · Klarna'],
  ['each part in an isolate of its own', () => isolateAmounts(dotLine(['Klarna', formatDay('2026-10-05', 'ar')], 'ar'), 'ar'), 'Klarna، ٥ أكتوبر'],
])('%s', (_name, line, expected) => {
  expect(bare(line())).toBe(expected);
  expect(digitAfterDot(line())).toBe(false);
  expect(isolateAmounts(line(), 'ar')).toBe(line()); // a second pass changes nothing
});

test('Txt does it for a line that was put together on the screen', async () => {
  const { getByTestId } = await render(<Txt testID="line">{'Klarna · '}{formatDay('2026-10-05', 'ar')}</Txt>);
  expect(bare([getByTestId('line').props.children].flat().join(''))).toBe('Klarna، ٥ أكتوبر');
});

test('with the digits 0 to 9 a dot is a dot, and the other languages keep it', () => {
  useSession.setState({ digits: 'latn' });
  expect(bare(tr('€ 103,00 · 5 Oct', 'ar'))).toBe('103٫00 يورو · 5 أكتوبر');
  expect(tr('€ 103,00 · 5 Oct', 'nl')).toBe('€ 103,00 · 5 okt');
  expect(tr('€ 103,00 · 5 Oct', 'en')).toBe('€103.00 · 5 Oct');
});
