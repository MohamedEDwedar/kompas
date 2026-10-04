import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const EXEMPT = ['src/data/demo/', 'src/test-utils/', 'src/i18n', 'src/integrations/liabilities/paylater.ts'];
const LITERAL = /['"`](klarna|riverty|in3|afterpay|billink)['"`]/;      // a provider id literal (t('klarna') is an i18n id: stripped below)
const PROSE = /\bklarna\b.*\briverty\b|\briverty\b.*\bin3\b/i;           // a list of providers in a string or regex
const strip = (s: string) => s.replace(/\bt\(\s*'[^']*'[^)]*\)/g, '');   // t('…') is an i18n string id, whatever the words in it
export const ALLOWLIST: string[] = [];
function files(dir: string, out: string[] = []): string[] { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(dir, e.name); if (e.isDirectory()) files(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p); } return out; }
test('provider names come from the registry', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...(fs.existsSync(path.join(ROOT, 'app')) ? files(path.join(ROOT, 'app')) : [])]) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (EXEMPT.some((e) => rel.startsWith(e)) || /\/(__tests__|__fixtures__)\//.test(rel) || ALLOWLIST.includes(rel)) continue;
    const src = strip(fs.readFileSync(f, 'utf8'));
    if (LITERAL.test(src)) bad.push(`${rel}: provider id literal`);
    if (PROSE.test(src)) bad.push(`${rel}: provider list in prose`);
  }
  expect(bad).toEqual([]);
});
