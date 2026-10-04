import fs from 'node:fs';
import path from 'node:path';
import taxonomy from '@/data/seed/taxonomy.json';
import { CATEGORY_KEY } from '../categoryKeys';

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const norm = (f: string) => f.split(path.sep).join('/');
// These spell the vocabulary (prompts, the schema's comment and enum, i18n ids, the demo fixture, the seed) or live in the
// sharing branch; they do not look a category up.
const EXEMPT = ['src/data/seed/', 'src/data/demo/', 'src/data/schema.ts', 'src/i18n/', 'src/integrations/llm/prompts/', 'src/sharing/', 'src/components/sheets/ShareImport.tsx', 'src/components/shareKinds.ts', 'src/screens/settings/Sharing.tsx', 'src/test-utils/', 'src/lib/categoryKeys.ts'];

test('CATEGORY_KEY lists exactly the seeded taxonomy keys', () => {
  expect(Object.values(CATEGORY_KEY).sort()).toEqual(taxonomy.map((c) => c.key).sort());
});

test('no quoted taxonomy key outside the seed, the prompts and tests: code uses CATEGORY_KEY', () => {
  const quoted = new RegExp(`(['"])(${Object.values(CATEGORY_KEY).join('|')})\\1`);
  const bad = walk('src').concat(walk('app')).map(norm)
    .filter((f) => /\.tsx?$/.test(f) && !/\/(__tests__|__fixtures__)\//.test(f) && !f.includes('.test.') && !EXEMPT.some((e) => f.startsWith(e)))
    .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').map((l, i) => [f, i + 1, l] as const)
      .filter(([, , l]) => !/^\s*(\/\/|\*|\/\*)/.test(l) && !l.includes('not a category key') && quoted.test(l)).map(([file, n]) => `${file}:${n}`));
  expect(bad).toEqual([]);
});
