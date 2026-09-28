// Dev-only (English first, Task 4): rewrites the test expectations that assert English or Arabic text with source-notation
// numbers ("€ 1.234,56" in English, Latin digits in Arabic) to the language's own notation, from a jest --json run.
// An expectation is rewritten only when the formatter's reading of it (localizeNumbers) is exactly what the test received
// (toBe / toEqual / toMatchObject diffs), or — for a getByText miss, where nothing was received — what the formatter gives.
// The literal is replaced only inside the failing test's own body; everything else is listed for a hand edit.
// usage: npx tsx tools/english-first/fixtests.ts <jest.json> <manual-out.txt>
import fs from 'node:fs';
import { localizeNumbers } from '../../src/lib/format';

const NB = '\u00a0';
const ALM = '\u061c';
const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');
const manual: string[] = [];
const loc = (s: string, lang: 'en' | 'ar') => localizeNumbers(s, lang, lang === 'ar' ? 'arab' : 'latn');
const isArabic = (s: string) => /[؀-ۿ⁦]/.test(s);
const unjson = (s: string): string | null => { try { const v = JSON.parse(s); return typeof v === 'string' ? v : null; } catch { return null; } };

type Edit = { title: string; from: string; to: string };
const edits = new Map<string, Edit[]>();
const add = (file: string, e: Edit) => { const l = edits.get(file) ?? []; l.push(e); edits.set(file, l); };

for (const f of report.testResults) {
  for (const a of f.assertionResults) {
    if (a.status !== 'failed') continue;
    const title: string = a.title;
    const msg = strip(a.failureMessages[0] ?? '');
    const be = /Expected: (".*")\n\s*Received: (".*")/.exec(msg);
    const miss = /Unable to find an element with text: (.*)\n/.exec(msg);
    const minus = [...msg.matchAll(/^\s*-\s+(".*?")(?:,|$)/gm)].map((m) => unjson(m[1])).filter((x): x is string => x != null);
    const plus = new Set([...msg.matchAll(/^\s*\+\s+(".*?")(?:,|$)/gm)].map((m) => unjson(m[1])).filter((x): x is string => x != null));
    // "text": StringMatching / "title": "..." inside object diffs
    for (const m of msg.matchAll(/^\s*-\s+"\w+": (".*?"),?$/gm)) { const v = unjson(m[1]); if (v != null) minus.push(v); }
    for (const m of msg.matchAll(/^\s*\+\s+"\w+": (".*?"),?$/gm)) { const v = unjson(m[1]); if (v != null) plus.add(v); }
    let found = 0;
    if (be) {
      const x = unjson(be[1]); const y = unjson(be[2]);
      if (x != null && y != null) for (const lang of ['en', 'ar'] as const) if (loc(x, lang) === y) { add(f.name, { title, from: x, to: y }); found++; break; }
    }
    for (const x of minus) for (const lang of ['en', 'ar'] as const) { const y = loc(x, lang); if (y !== x && plus.has(y)) { add(f.name, { title, from: x, to: y }); found++; break; } }
    if (miss) { const x = miss[1]; const y = loc(x, isArabic(x) ? 'ar' : 'en'); if (y !== x) { add(f.name, { title, from: x, to: y }); found++; } }
    if (!found) manual.push(`${f.name} :: ${a.fullName} :: ${msg.split('\n').slice(0, 12).join(' | ').slice(0, 600)}`);
  }
}

const lit = (s: string) => {
  const visible = s.split(NB).join(' ').split(ALM).join('');
  const q = `'${visible.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  return visible === s ? q : `arText(${q})`;
};
let n = 0;
for (const [file, list] of edits) {
  let src = fs.readFileSync(file, 'utf8');
  let usedAr = false;
  for (const e of list) {
    // the test's own body: from its title to the next test/it/describe at the start of a line
    const at = src.indexOf(e.title.replace(/^(en|nl|ar): /, ''));
    const start = at < 0 ? -1 : src.lastIndexOf('\n', at);
    const next = at < 0 ? -1 : src.slice(at).search(/\n(?:test|it|describe)(?:\.each)?[(`]/);
    const end = next < 0 ? src.length : at + next;
    const forms = [`'${e.from.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`, `"${e.from}"`, `\`${e.from}\``];
    const body = start < 0 ? '' : src.slice(start, end);
    const form = forms.find((x) => body.includes(x));
    if (!form) { manual.push(`${file} :: ${e.title} :: ${JSON.stringify(e.from)} → ${JSON.stringify(e.to)} (literal not in the test body)`); continue; }
    const repl = lit(e.to);
    if (repl.startsWith('arText(')) usedAr = true;
    src = src.slice(0, start) + body.split(form).join(repl) + src.slice(end);
    n++;
  }
  if (usedAr && !/from '@\/test-utils\/arabic'/.test(src)) {
    const lines = src.split('\n');
    const last = lines.reduce((k, l, i) => (l.startsWith('import ') ? i : k), -1);
    lines.splice(last + 1, 0, "import { arText } from '@/test-utils/arabic';");
    src = lines.join('\n');
  }
  fs.writeFileSync(file, src);
}
console.log(`edited ${n} literals in ${edits.size} files`);
fs.writeFileSync(process.argv[3], manual.join('\n'));
console.log(`${manual.length} left for a hand edit`);
