import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { banHits } from '../test-utils/banHits';

// The sentence builders are code, not dictionary ids: scan their string literals (with a space in them, so not identifiers) for the
// retired words, in the languages those builders write (English and Dutch; Arabic builders use the same table in compose.ts).
// The TypeScript scanner finds the literals, so an apostrophe in a comment never opens one.
const root = path.resolve(__dirname, '../..');
const FILES = ['src/i18n/compose.ts', 'src/services/alerts/copy.ts', 'src/data/demo/alertCopy.ts'];

function literals(file: string): string[] {
  const sf = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) out.push(n.text);
    n.forEachChild(visit);
  };
  visit(sf);
  return out;
}

test.each(FILES)('%s writes no retired word in a sentence', (file) => {
  const hits: string[] = [];
  for (const s of literals(file)) {
    if (!/\s/.test(s)) continue;
    for (const lang of ['en', 'nl', 'ar'] as const) for (const h of banHits(s, lang)) hits.push(`[${h.id}] "${s.slice(0, 70)}" -> ${h.hint}`);
  }
  expect(hits).toEqual([]);
});
