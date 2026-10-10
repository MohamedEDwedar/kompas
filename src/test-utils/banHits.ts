import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// Clarity (spec section 2): the retired-word lists, shared by the id test and the names scan.
const root = path.resolve(__dirname, '../..');
export type Lang = 'en' | 'nl' | 'ar';
const read = <T>(f: string) => JSON.parse(fs.readFileSync(path.join(root, 'tools/clarity', f), 'utf8')) as T;
type Ban = Record<Lang, { id: string; re: string; hint: string }[]>;
type Allow = { re: string; frames?: string[] | '*' }[];

/**
 * Builds the checker from a ban list and an allow list. An allow entry with a `frames` list excuses a word only inside those
 * prototype frames: the audit (tools/clarity/audit.mjs) applies it there. App strings have no frame here, so only entries without
 * `frames` (or with frames "*") apply to them. A hit is skipped only when an allow match covers the span the ban rule matched
 * (ruling F22). Each ban rule is reported once per text, however often it matches.
 */
export function createBanHits(ban: Ban, allowAll: Allow) {
  return (text: string, lang: Lang, frame?: string): { id: string; hint: string }[] => {
    // `frame` names the prototype frame an app string is known to be the text of (a reviewed exemption); without it, frames-only entries stay off.
    const allow = allowAll.filter((a) => a.frames == null || a.frames === '*' || (frame != null && a.frames.includes(frame)));
    const spans = allow.flatMap((a) => [...text.matchAll(new RegExp(a.re, 'gi'))].map((m) => [m.index!, m.index! + m[0].length]));
    const out: { id: string; hint: string }[] = [];
    for (const rule of ban[lang]) {
      const hit = [...text.matchAll(new RegExp(rule.re, 'gi'))].some((m) => !spans.some(([s, e]) => s <= m.index! && m.index! + m[0].length <= e));
      if (hit) out.push({ id: rule.id, hint: rule.hint });
    }
    return out;
  };
}

export const banHits = createBanHits(read<Ban>('names-ban.json'), read<Allow>('names-allow.json'));

const CALLS = new Set(['tr', 'named', 'verbatim', 'verbatimPair']);
const FIELDS = new Set(['label', 'sub', 'title', 'meta', 'text', 'hint', 'value', 'placeholder', 'accessibilityLabel']);
const isLit = (n: ts.Node): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail =>
  ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n);

/**
 * The string literals of a source text that the user can read: every literal when `all` (the sentence-builder files), otherwise the
 * literals inside the arguments of tr / named / verbatim / verbatimPair calls and the values of the UI fields (label, sub, title,
 * meta, text, hint, value, placeholder, accessibilityLabel; object properties and JSX attributes). Log messages, prompts, keys and
 * table names fall outside both. The TypeScript scanner finds them, so an apostrophe in a comment never opens a literal.
 */
export function uiLiterals(source: string, fileName: string, all = false): { text: string; line: number }[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { text: string; line: number }[] = [];
  const grab = (n: ts.Node) => {
    const visit = (x: ts.Node) => { if (isLit(x)) out.push({ text: x.text, line: sf.getLineAndCharacterOfPosition(x.getStart()).line + 1 }); x.forEachChild(visit); };
    visit(n);
  };
  const walk = (n: ts.Node) => {
    if (all) { if (isLit(n)) out.push({ text: n.text, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1 }); }
    else if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && CALLS.has(n.expression.text)) n.arguments.forEach(grab);
    else if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) && FIELDS.has(n.name.text)) grab(n.initializer);
    else if (ts.isJsxAttribute(n) && n.initializer && FIELDS.has(n.name.getText())) grab(n.initializer);
    n.forEachChild(walk);
  };
  walk(sf);
  return out;
}
