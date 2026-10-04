import fs from 'node:fs';
import path from 'node:path';

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const norm = (f: string) => f.split(path.sep).join('/');
const src = walk('src').map(norm).filter((f) => /\.tsx?$/.test(f));
const inImport = (f: string) => f.startsWith('src/integrations/import/');

test('only the registry and the providers themselves import a statement provider', () => {
  const bad = src.filter((f) => !f.startsWith('src/integrations/import/providers/') && f !== 'src/integrations/import/registry.ts' && !f.includes('/__tests__/'))
    .filter((f) => /providers\/(camt053|mt940|csv)/.test(fs.readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});

test('the old src/integrations/camt folder is gone', () => {
  expect(fs.existsSync('src/integrations/camt')).toBe(false);
});

test('no importer id literal outside import/, config and tests', () => {
  const bad = src.filter((f) => !inImport(f) && !f.includes('/__tests__/')).filter((f) => /['"](camt053|mt940)['"]/.test(fs.readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});
