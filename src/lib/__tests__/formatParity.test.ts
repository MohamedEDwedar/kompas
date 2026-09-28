// The prototype's number pass (prototype/parts/9-i18n.html localizeNumbers) and the app's (src/lib/format.ts) are the same
// algorithm over the same table: every dictionary string reads the same in both, in English and in Arabic with either digits.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import en from '@i18n/en.json';
import ar from '@i18n/ar.json';
import { localizeNumbers } from '../format';

const src = fs.readFileSync(path.resolve(__dirname, '../../../prototype/parts/9-i18n.html'), 'utf8');
const slice = (start: string, end: string) => { const i = src.indexOf(start); const j = src.indexOf(end, i); return src.slice(i, j); };
const js = `${slice('const NUMBER_FORMATS = {', 'const RULES = [')}\n${slice('const NUMBER_SOURCE', 'const heroSrc')}
this.localizeNumbers = localizeNumbers; this.setDigits = (d) => { digitsChoice = d; };`;
const proto: { localizeNumbers: (s: string, l: string) => string; setDigits: (d: string) => void } = {} as never;
vm.runInNewContext(js, proto);

const samples = ['€ 1.284,50 · − € 12,50 · + € 3 · € 0,002 · € 2.000–2.750 · 2,8 s · 1.842 new · 4,5 % · 14:02 · 24 Sep 2026'];

test('English: every dictionary string and the samples read the same in the prototype and the app', () => {
  for (const s of [...Object.values(en as Record<string, string>), ...samples]) expect(localizeNumbers(s, 'en', 'latn')).toBe(proto.localizeNumbers(s, 'en'));
});

test.each(['arab', 'latn'] as const)('Arabic (%s digits): every dictionary string and the samples read the same', (digits) => {
  proto.setDigits(digits);
  for (const s of [...Object.values(ar as Record<string, string>), ...samples]) expect(localizeNumbers(s, 'ar', digits)).toBe(proto.localizeNumbers(s, 'ar'));
});

test('Dutch is the source notation: the prototype leaves it as written', () => {
  for (const s of samples) expect(proto.localizeNumbers(s, 'nl')).toBe(s);
});
