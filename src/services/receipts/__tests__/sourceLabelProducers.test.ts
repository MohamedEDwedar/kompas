import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(__dirname, '../../..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? (e.name === '__tests__' ? [] : files(p)) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
});

// Auto-record decision 5 and the Clarity ruling: a receipt's "Email · ..." / "Shop · ..." label has one producer.
test('only receiptSourceLabel (and the i18n helpers it calls) produce a receipt source label', () => {
  const allowed = new Set(['i18n/compose.ts', 'services/receipts/sourceLabel.ts']);
  const offenders = files(SRC).filter((f) => !allowed.has(path.relative(SRC, f).replace(/\\/g, '/'))).filter((f) => /\b(shopSource|emailSource|sourceLabel)\(/.test(fs.readFileSync(f, 'utf8')));
  expect(offenders.map((f) => path.relative(SRC, f))).toEqual([]);
});
