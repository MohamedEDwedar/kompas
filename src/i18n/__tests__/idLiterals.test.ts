// English first (Task 3, Review Focus 5): every string id the app hands to t() is a key of i18n/en.json. The type
// checker follows each t() argument back to its literals, the way the English-first codemod (Task 3, now in git history) converted them:
//   - a literal argument, and each branch of `c ? 'x' : 'y'`, `a ?? 'x'`, `a || 'x'`;
//   - t(x) with x a const: its initializer; t(k) with k a parameter of a named function: the literals at its call sites;
//   - t(MAP[k]): every string value of the object literal MAP (also through an import);
//   - xs.map((id) => t(id)): every element of the array literal xs;
//   - t(obj.fooId): every string value of a property named fooId anywhere in src/ and app/.
// labelIdOf(key) is exempt (a key maps through KEY_LABEL_ID, checked on its own below).
import ts from 'typescript';
import path from 'path';
import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import { banHits } from '../../test-utils/banHits';
import { KEY_LABEL_ID } from '../keyIds';

const root = path.resolve(__dirname, '../../..');
const isStr = (n: ts.Node): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);
const unwrap = (e: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e) ? unwrap(e.expression) : e);

function idLiterals(): { id: string; where: string }[] {
  const cfg = ts.getParsedCommandLineOfConfigFile(path.join(root, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined })!;
  const program = ts.createProgram(cfg.fileNames, cfg.options);
  const checker = program.getTypeChecker();
  const files = program.getSourceFiles().filter((sf) => /^(src|app)[\\/]/.test(path.relative(root, sf.fileName)) && !/__tests__/.test(sf.fileName));
  const found: { id: string; where: string }[] = [];
  const seen = new Set<ts.Node>();
  const idProps = new Set<string>();
  const where = (n: ts.Node) => `${path.relative(root, n.getSourceFile().fileName)}:${n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const declOf = (id: ts.Identifier) => {
    let s = checker.getSymbolAtLocation(id);
    if (s && s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
    return s?.valueDeclaration ?? s?.declarations?.[0];
  };
  const objectOrArray = (d: ts.Declaration | undefined) => (d && ts.isVariableDeclaration(d) && d.initializer ? unwrap(d.initializer) : undefined);
  const idExpr = (e0: ts.Expression): void => {
    const e = unwrap(e0);
    if (seen.has(e)) return;
    seen.add(e);
    if (isStr(e)) { found.push({ id: e.text, where: where(e) }); return; }
    if (ts.isConditionalExpression(e)) { idExpr(e.whenTrue); idExpr(e.whenFalse); return; }
    if (ts.isBinaryExpression(e) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(e.operatorToken.kind)) { idExpr(e.left); idExpr(e.right); return; }
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'labelIdOf') return;
    if (ts.isIdentifier(e)) {
      const d = declOf(e);
      if (d && ts.isVariableDeclaration(d) && d.initializer && ts.getCombinedNodeFlags(d) & ts.NodeFlags.Const) return idExpr(d.initializer);
      if (d && ts.isParameter(d)) {
        const fn = d.parent;
        const idx = fn.parameters.indexOf(d);
        // xs.map((id) => t(id)) over an array literal
        if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && ts.isCallExpression(fn.parent) && ts.isPropertyAccessExpression(fn.parent.expression) && fn.parent.expression.name.text === 'map' && idx === 0) {
          const recv = unwrap(fn.parent.expression.expression);
          const arr = ts.isIdentifier(recv) ? objectOrArray(declOf(recv)) : undefined;
          if (arr && ts.isArrayLiteralExpression(arr)) { arr.elements.forEach((x) => idExpr(x)); return; }
        }
        let fnName: ts.Identifier | undefined;
        if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name)) fnName = fn.parent.name;
        if (ts.isFunctionDeclaration(fn) && fn.name) fnName = fn.name;
        const fnSym = fnName && checker.getSymbolAtLocation(fnName);
        if (fnSym) {
          const visit = (n: ts.Node) => { if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && checker.getSymbolAtLocation(n.expression) === fnSym && n.arguments[idx]) idExpr(n.arguments[idx]); n.forEachChild(visit); };
          visit(fn.getSourceFile());
        }
      }
      return;
    }
    if (ts.isElementAccessExpression(e) && ts.isIdentifier(unwrap(e.expression))) {
      const init = objectOrArray(declOf(unwrap(e.expression) as ts.Identifier));
      if (init && ts.isObjectLiteralExpression(init)) for (const p of init.properties) if (ts.isPropertyAssignment(p)) idExpr(p.initializer);
      return;
    }
    if (ts.isPropertyAccessExpression(e) && /Id$/.test(e.name.text)) idProps.add(e.name.text);
  };
  const isT = (c: ts.CallExpression) => (ts.isIdentifier(c.expression) && c.expression.text === 't') || (ts.isPropertyAccessExpression(c.expression) && c.expression.name.text === 't');
  for (const sf of files) { const v = (n: ts.Node) => { if (ts.isCallExpression(n) && isT(n) && n.arguments.length) idExpr(n.arguments[0]); n.forEachChild(v); }; v(sf); }
  for (const sf of files) { const v = (n: ts.Node) => { if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && idProps.has(n.name.text)) idExpr(n.initializer); n.forEachChild(v); }; v(sf); }
  return found;
}

test('every string id reaching t() in src/ and app/ is a key of i18n/en.json', () => {
  const found = idLiterals();
  expect(found.length).toBeGreaterThan(1000); // the analysis really ran over the app
  expect(found.filter((f) => !(f.id in en)).map((f) => `${f.where} '${f.id}'`)).toEqual([]);
}, 120000);

test('every internal key maps to a key of i18n/en.json', () => {
  expect(Object.entries(KEY_LABEL_ID).filter(([, id]) => !(id in en))).toEqual([]);
});

// Clarity (spec section 2): no string the app can show reads a word the names table retired, in any language. The ban list is
// tools/clarity/names-ban.json; an exception is an entry of tools/clarity/names-allow.json with its reason, and covers only the span it matches.
// Ids whose text is, word for word, a line of a prototype frame that the names-allow list names (checked: the line is in that frame).
// The allow entry then excuses it; every other app string must be clean without a frame.
const FRAME_TEXT: Record<string, string> = {
  contract: 'plan-fixed-detail', 'add-contract-details': 'plan-fixed-detail', 'contract-details-optional': 'sh-candidate',
  notifications: 'settings-notifications', 'no-notifications-except-at-risk-and-bank-connect': 'sh-quiet', 'household-2-2': 'sh-item-edit',
};
test('no id the app passes to t() reads a banned word in English, Dutch or Arabic', () => {
  const tables = { en, nl, ar } as Record<'en' | 'nl' | 'ar', Record<string, string>>;
  const hits: string[] = [];
  for (const f of idLiterals()) {
    for (const lang of ['en', 'nl', 'ar'] as const) {
      const text = tables[lang][f.id];
      if (typeof text !== 'string') continue;
      for (const h of banHits(text, lang, FRAME_TEXT[f.id])) hits.push(`${f.where} '${f.id}' ${lang} [${h.id}] "${text.slice(0, 60)}" -> ${h.hint}`);
    }
  }
  expect([...new Set(hits)]).toEqual([]);
}, 120000);
