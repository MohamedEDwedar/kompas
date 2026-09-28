// English first, Task 3: lists string literals in src/ and app/ that still equal an old (Dutch-slug) id whose new id
// differs — ids that reach t() in a way the codemod does not follow. Internal keys (category keys, statuses, kinds)
// are left out: they stay Dutch by design (src/i18n/keyIds.ts).
//   node tools/english-first/leftover.ts [--tests]
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const idMap: Record<string, string> = JSON.parse(fs.readFileSync(path.join(root, 'tools/design-sync/english-first/id-map.json'), 'utf8'));
const newIds = new Set(Object.values(idMap));
const keys: string[] = JSON.parse(fs.readFileSync(path.join(root, 'src/data/seed/taxonomy.json'), 'utf8')).map((c: { key: string }) => c.key);
const skip = new Set([...keys, 'over', 'vers', 'drank', 'kant-en-klaar', 'zorg', 'anders', 'verzekering', 'internet', 'staple', 'snack', 'non-food']);
const tests = process.argv.includes('--tests');
const walk = (d: string, o: string[] = []): string[] => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, o); } else if (/\.tsx?$/.test(e.name) && /__tests__/.test(p) === tests) o.push(p);
  }
  return o;
};
let n = 0;
for (const f of [...walk(path.join(root, 'src')), ...walk(path.join(root, 'app'))]) {
  const src = fs.readFileSync(f, 'utf8');
  const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = src.split('\n');
  const v = (node: ts.Node) => {
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && idMap[node.text] !== undefined && idMap[node.text] !== node.text
      && !newIds.has(node.text) && !skip.has(node.text) && !ts.isImportDeclaration(node.parent) && !ts.isLiteralTypeNode(node.parent)) {
      const l = sf.getLineAndCharacterOfPosition(node.getStart()).line;
      console.log(`${path.relative(root, f)}:${l + 1} ${node.getText()} → ${idMap[node.text]}  | ${lines[l].trim().slice(0, 110)}`);
      n++;
    }
    node.forEachChild(v);
  };
  v(sf);
}
console.log(`${n} literal(s)`);
