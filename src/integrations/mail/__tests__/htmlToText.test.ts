import { htmlToText } from '../htmlToText';

test('S9: unclosed style tags are linear, not quadratic', () => {
  const t0 = Date.now();
  const out = htmlToText('<p>Totaal € 12,50</p>' + '<style>'.repeat(60_000));
  expect(Date.now() - t0).toBeLessThan(1000);
  expect(out).toContain('Totaal € 12,50');
});
test('S9: a numeric entity beyond Unicode is dropped, not thrown', () => {
  expect(htmlToText(`<p>a&${'#'}99999999;b &${'#'}x110000; &${'#'}128512;</p>`)).toBe('ab \u{1F600}');
});
test('S9: closed blocks are still removed, nested names and case included', () => {
  expect(htmlToText('<HEAD><title>x</title></HEAD><p>hi</p><style>p{}</style><p>there</p><blockquote>old</blockquote>')).toBe('hi\nthere');
});
