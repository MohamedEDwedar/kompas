import fs from 'node:fs';
import path from 'node:path';

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const norm = (f: string) => f.split(path.sep).join('/');
// The bank-format adapters (the ABN AMRO description parser, the statement providers) and the demo data may name banks.
const EXEMPT = ['src/integrations/bank/parsers/abnamro.ts', 'src/integrations/import/providers/', 'src/data/demo/', 'src/data/__tests__/perfSeed.ts', 'src/hooks/useSettingsDemo.ts'];
export const ALLOWLIST: string[] = [];

test('IBAN bank codes, the abnamro:// scheme and Play Store links live only in config/banks.json and the bank adapters', () => {
  const bad = walk('src').map(norm).filter((f) => /\.tsx?$/.test(f) && !/\/(__tests__|__fixtures__)\//.test(f) && !EXEMPT.some((e) => f.startsWith(e)) && !ALLOWLIST.includes(f))
    .filter((f) => /\b(ABNA|INGB|RABO|BUNQ|REVO|TRIO|ASNB|SNSB|RBRB|KNAB)\b|abnamro:\/\/|play\.google\.com\/store/.test(fs.readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});

test('every file is converted: the allowlist is empty', () => { expect(ALLOWLIST).toEqual([]); });
