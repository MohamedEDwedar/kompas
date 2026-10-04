import fs from 'node:fs';
import path from 'node:path';
import { statementKeys, dedupeHash } from '@/integrations/camt/parser';
import { importerFor } from '@/integrations/import';

// Every statement file under tests/fixtures, reduced to a stable summary; GOLDEN=1 rewrites the fixture.
const root = 'tests/fixtures';
const files = ['camt', 'mt940'].flatMap((d) => fs.readdirSync(path.join(root, d)).sort().map((f) => `${d}/${f}`));

test('every fixture statement parses to the recorded summary', () => {
  const out = files.map((f) => {
    const content = fs.readFileSync(path.join(root, f), 'utf8');
    const imp = importerFor(content)!;
    return { file: f, id: imp.id, statements: imp.parse(content).map((s) => ({ iban: s.iban, entries: s.entries.length, firstKey: statementKeys(s.entries)[0], firstHash: s.entries[0] ? dedupeHash(s.entries[0]) : null })) };
  });
  const golden = path.join(root, 'import-golden/out.json');
  if (process.env.GOLDEN) fs.writeFileSync(golden, JSON.stringify(out, null, 2) + '\n');
  expect(out).toEqual(JSON.parse(fs.readFileSync(golden, 'utf8')));
});
