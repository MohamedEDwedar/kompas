// English first, Task 3 (docs/superpowers/plans/2026-09-27-english-first.md): rewrites the app's string ids from the
// old Dutch slugs to the English ones (tools/design-sync/english-first/id-map.json). Dev-only, one-off.
//
//   node tools/english-first/codemod.ts            → report only: writes tools/english-first/dynamic-ids.md
//   node tools/english-first/codemod.ts --write    → also rewrites src/ and app/
//
// Every old id goes through the map, never by assumption ("english" is an old id AND the new id of another
// string). Converted automatically, with the type checker following the id to its literal:
//   - a string literal passed to t(), and each branch of `c ? 'x' : 'y'`, `a ?? 'x'`, `a || 'x'`;
//   - t(x) where x is a local const: the literals of its initializer;
//   - t(k) where k is a parameter of a local function: the literals passed at that position at its call sites;
//   - t(MAP[k]): every string value of the object literal MAP;
//   - t(obj.fooId): every string value of a property named fooId anywhere in src/ and app/.
// Listed in dynamic-ids.md for a hand conversion: whatever else reaches t() (an internal key such as a category key,
// an array of ids that doubles as internal keys, a template literal).
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const idMap: Record<string, string> = JSON.parse(fs.readFileSync(path.join(root, 'tools/design-sync/english-first/id-map.json'), 'utf8'));
const write = process.argv.includes('--write');

type Item = { file: string; line: number; kind: string; text: string; note?: string };
const dynamic: Item[] = [];
const converted: Item[] = [];

const isStr = (n: ts.Node): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);
const calleeName = (c: ts.Expression) => ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : null;
const inScope = (f: string) => { const r = path.relative(root, f); return (r.startsWith('src' + path.sep) || r.startsWith('app' + path.sep)) && !r.endsWith('.d.ts'); };

export function run() {
  const cfg = ts.getParsedCommandLineOfConfigFile(path.join(root, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(String(d.messageText)); } })!;
  const program = ts.createProgram(cfg.fileNames, cfg.options);
  const checker = program.getTypeChecker();
  const files = program.getSourceFiles().filter(sf => inScope(sf.fileName));
  const edits = new Map<string, Map<number, { end: number; text: string }>>();
  const where = (n: ts.Node) => { const sf = n.getSourceFile(); return { file: path.relative(root, sf.fileName), line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1 }; };
  const isI18nT = (call: ts.CallExpression) => {
    if (calleeName(call.expression) !== 't') return false;
    const s = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(call.expression) ? call.expression.name : call.expression);
    const decl = s && (s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s).declarations?.[0];
    if (!decl) return true;
    const df = decl.getSourceFile().fileName;
    if (/src[\\/]i18n[\\/]index\.ts$/.test(df)) return true;
    // `const { t } = useT()` / `(id) => t(id, lang)` wrappers: a binding or a property typed (id: string) => string
    return ts.isBindingElement(decl) || ts.isPropertySignature(decl) || ts.isPropertyAssignment(decl) || ts.isParameter(decl);
  };
  const convertLit = (lit: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral, kind: string) => {
    const w = where(lit);
    const old = lit.text; const neu = idMap[old];
    if (neu === undefined) {
      if (Object.values(idMap).includes(old)) return; // already an English id
      dynamic.push({ ...w, kind, text: lit.getText(), note: 'not an id' }); return;
    }
    if (neu === old) return;
    const q = lit.getText()[0];
    const fe = edits.get(lit.getSourceFile().fileName) ?? new Map(); edits.set(lit.getSourceFile().fileName, fe);
    if (fe.has(lit.getStart())) return;
    fe.set(lit.getStart(), { end: lit.getEnd(), text: q + neu + q });
    converted.push({ ...w, kind, text: `${old} → ${neu}` });
  };
  const seen = new Set<ts.Node>();
  const idExpr = (e: ts.Expression, kind: string): void => {
    if (seen.has(e)) return; seen.add(e);
    if (isStr(e)) return convertLit(e, kind);
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression(e)) return idExpr(e.expression, kind);
    if (ts.isConditionalExpression(e)) { idExpr(e.whenTrue, kind); idExpr(e.whenFalse, kind); return; }
    if (ts.isBinaryExpression(e) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(e.operatorToken.kind)) { idExpr(e.left, kind); idExpr(e.right, kind); return; }
    if (ts.isIdentifier(e)) {
      const s = checker.getSymbolAtLocation(e); const d = s?.valueDeclaration ?? s?.declarations?.[0];
      if (d && ts.isVariableDeclaration(d) && d.initializer && (ts.getCombinedNodeFlags(d) & ts.NodeFlags.Const)) return idExpr(d.initializer, `${kind} via const ${e.text}`);
      if (d && ts.isParameter(d)) {
        const fn = d.parent; const idx = fn.parameters.indexOf(d);
        let fnSym: ts.Symbol | undefined;
        if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name)) fnSym = checker.getSymbolAtLocation(fn.parent.name);
        if (ts.isFunctionDeclaration(fn) && fn.name) fnSym = checker.getSymbolAtLocation(fn.name);
        if (fnSym) {
          let calls = 0;
          const find = (n: ts.Node) => { if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && checker.getSymbolAtLocation(n.expression) === fnSym && n.arguments[idx]) { calls++; idExpr(n.arguments[idx], `${kind} via ${fnSym!.name}()`); } n.forEachChild(find); };
          find(fn.getSourceFile());
          if (calls) return;
        }
      }
      dynamic.push({ ...where(e), kind, text: e.getText() }); return;
    }
    if (ts.isElementAccessExpression(e) && ts.isIdentifier(e.expression)) {
      const s = checker.getSymbolAtLocation(e.expression); const d = s?.valueDeclaration;
      if (d && ts.isVariableDeclaration(d) && d.initializer) {
        let init: ts.Expression = d.initializer; while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init)) init = init.expression;
        if (ts.isObjectLiteralExpression(init)) { for (const p of init.properties) if (ts.isPropertyAssignment(p)) idExpr(p.initializer, `${kind} via map ${e.expression.text}`); return; }
      }
    }
    if (ts.isPropertyAccessExpression(e) && /Id$/.test(e.name.text)) { idProps.add(e.name.text); return; }
    dynamic.push({ ...where(e), kind, text: e.getText() });
  };
  const idProps = new Set<string>();
  for (const sf of files) { const v = (n: ts.Node) => { if (ts.isCallExpression(n) && n.arguments.length && isI18nT(n)) idExpr(n.arguments[0], 't()'); n.forEachChild(v); }; v(sf); }
  // Properties read as ids (t(x.labelId)): every literal value of such a property.
  for (const sf of files) { const v = (n: ts.Node) => { if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && idProps.has(n.name.text)) idExpr(n.initializer, `property ${n.name.text}`); n.forEachChild(v); }; v(sf); }

  let changedFiles = 0;
  if (write) for (const [f, fe] of edits) {
    let s = fs.readFileSync(f, 'utf8');
    for (const [start, e] of [...fe.entries()].sort((a, b) => b[0] - a[0])) s = s.slice(0, start) + e.text + s.slice(e.end);
    fs.writeFileSync(f, s); changedFiles++;
  }
  const md: string[] = ['# English first — dynamic ids (Task 3, Review Focus 5)', '', 'Generated by `node tools/english-first/codemod.ts`. Every static id reaching `t()` was converted through `tools/design-sync/english-first/id-map.json` ' + `(${converted.length} literals). What follows reaches \`t()\` some other way and was converted by hand; the resolution of each is in the table below the list.`, ''];
  md.push('| Where | Reaches t() as | Expression | Note |', '|---|---|---|---|');
  for (const d of dynamic) md.push(`| ${d.file}:${d.line} | ${d.kind} | \`${d.text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 120)}\` | ${d.note ?? ''} |`);
  md.push('', `Properties followed as ids: ${[...idProps].sort().join(', ')}.`, '');
  fs.writeFileSync(path.join(root, 'tools/english-first/dynamic-ids.md'), md.join('\n') + '\n');
  console.log(`${write ? 'rewrote' : 'would rewrite'} ${converted.length} id literals${write ? ` in ${changedFiles} files` : ''}; ${dynamic.length} dynamic`);
}
run();
if (process.argv.includes('--list')) for (const c of converted.filter(c => c.kind !== 't()')) console.log(`${c.file}:${c.line} [${c.kind}] ${c.text}`);
