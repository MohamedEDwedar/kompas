import fs from 'node:fs';
import path from 'node:path';

// AGENTS.md section 6: repos depend on nothing above them. No import of a service or an integration (by alias or by a
// relative path), except the receipt-source descriptors: pure data that AGENTS.md section 6 names as safe for the data layer.
const REPOS = path.join('src', 'data', 'repos');
const ALLOWED = ['@/integrations/receipts/descriptors'];
const FORBIDDEN = /^(@\/(services|integrations)\/|(\.\.\/)+(services|integrations)\/)/;

const importsOf = (src: string): string[] => [...src.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"`;]*?from\s+['"]([^'"]+)['"]|(?:^|\n)\s*import\s+['"]([^'"]+)['"]|\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

test('repos import no service and no integration', () => {
  const bad = fs.readdirSync(REPOS).filter((f) => f.endsWith('.ts')).flatMap((f) =>
    importsOf(fs.readFileSync(path.join(REPOS, f), 'utf8')).filter((i) => FORBIDDEN.test(i) && !ALLOWED.includes(i)).map((i) => `${f}: ${i}`));
  expect(bad).toEqual([]);
});
