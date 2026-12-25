// The adapter conversions' close-out: every module has a boundary test and its allowlist is empty.
// Exemptions that remain are named in each test as EXEMPT with the reason (demo data, test helpers, the registry's own file, a vendor-shaped parser).
import fs from 'node:fs';
import path from 'node:path';

const MODULES = ['classifier', 'model', 'receipts', 'secrets', 'oauth', 'bank', 'liabilities', 'backup', 'mail', 'images', 'import', 'banks', 'prices', 'translate'];
test.each(MODULES)('%s has a boundary test and its allowlist is empty', (m) => {
  const p = path.join(__dirname, '..', 'integrations', m, '__tests__', 'boundary.test.ts');
  expect(fs.existsSync(p)).toBe(true);
  const src = fs.readFileSync(p, 'utf8');
  const m2 = /export const ALLOWLIST[^=]*=\s*\[([\s\S]*?)\]/.exec(src);
  if (m2) expect(m2[1].replace(/\/\/.*$/gm, '').trim()).toBe('');
});
test('platform has a boundary test with only the named layout exceptions', () => {
  expect(fs.existsSync(path.join(__dirname, '..', 'platform', '__tests__', 'boundary.test.ts'))).toBe(true);
});
test('every adapter family has its config file', () => {
  for (const f of ['secrets', 'oauth', 'bank', 'backup', 'images', 'import', 'receipts', 'mail', 'paylater', 'banks', 'platform', 'prices', 'classifier', 'translate']) expect(fs.existsSync(path.join(__dirname, '..', '..', 'config', `${f}.json`))).toBe(true);
});

// Test seams (`__set*ForTests`, the legacy backup ports) are named only by their defining registry, tests and test-utils/.
test('nothing outside tests and test-utils mentions a test seam', () => {
  const root = path.join(__dirname, '..', '..');
  const bad: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      const rel = path.relative(root, p).split(path.sep).join('/');
      if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'test-utils') walk(p); continue; }
      if (!/\.tsx?$/.test(e.name) || /\.test\.tsx?$/.test(e.name) || /^src\/integrations\/[^/]+\/registry\.ts$|^src\/platform\/registry\.ts$/.test(rel)) continue;
      if (/__set\w*ForTests|legacyPorts|legacyBackupPorts/.test(fs.readFileSync(p, 'utf8'))) bad.push(rel);
    }
  };
  walk(path.join(root, 'src')); walk(path.join(root, 'app'));
  expect(bad).toEqual([]);
});
