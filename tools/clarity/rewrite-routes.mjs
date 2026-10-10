// node tools/clarity/rewrite-routes.mjs [--write] : rewrites old route string literals in src/ and app/ through the legacy table.
// Without --write it only lists the files it would change. The table is src/navigation/legacyTable.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LITERAL = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function rewriteSource(text, resolve) {
  let changes = 0;
  const out = text.replace(LITERAL, (lit) => {
    const quote = lit[0];
    const body = lit.slice(1, -1);
    if (!/^\/[a-z]/.test(body)) return lit;
    const holes = [];
    const probe = body.replace(/\$\{[^}]*\}/g, (h) => { holes.push(h); return `PLACEHOLDER${holes.length - 1}`; });
    const next = resolve(probe);
    if (next === probe) return lit;
    changes++;
    return quote + next.replace(/PLACEHOLDER(\d+)/g, (_, i) => holes[Number(i)]) + quote;
  });
  return { text: out, changes };
}

// Equivalent to src/navigation/legacyRoutes.ts resolveLegacy for plain ids (that one also re-encodes params and strips a trailing
// slash); a script cannot import the TypeScript file. The only copy in tools/.
export function resolve(href) {
  const table = JSON.parse(fs.readFileSync(path.join(root, 'src/navigation/legacyTable.json'), 'utf8'));
  const [pathname, search = ''] = href.split('?');
  for (const r of table) {
    const m = new RegExp('^' + r.from.replace(/:[a-z]+/g, '([^/]+)') + '$').exec(pathname);
    if (!m) continue;
    let i = 0;
    const [to, own = ''] = r.to.replace(/:[a-z]+/g, () => m[++i]).split('?');
    const q = new URLSearchParams(own);
    for (const [k, v] of new URLSearchParams(search)) if (!q.has(k)) q.append(k, v);
    const s = q.toString();
    return s ? `${to}?${s}` : to;
  }
  return href;
}

function main() {
  const write = process.argv.includes('--write');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === '(legacy)' ? [] : walk(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
  const skip = new Set(['src/navigation/legacyRoutes.ts', 'src/navigation/__tests__/legacyRoutes.test.ts', 'src/navigation/__tests__/legacyStubs.test.ts', 'src/navigation/routes.ts',
    // tests that name an old route on purpose
    'src/integrations/bank/__tests__/requests.golden.test.ts', 'src/screens/__tests__/noContracts.test.ts', 'src/screens/__tests__/Inbox.test.tsx']);
  let total = 0;
  for (const file of [...walk(path.join(root, 'src')), ...walk(path.join(root, 'app'))]) {
    const rel = path.relative(root, file).replace(/\\/g, '/');
    if (skip.has(rel)) continue;
    const { text, changes } = rewriteSource(fs.readFileSync(file, 'utf8'), resolve);
    if (!changes) continue;
    total += changes;
    console.log(`${changes}\t${rel}`);
    if (write) fs.writeFileSync(file, text);
  }
  console.log(`${total} literal(s) ${write ? 'rewritten' : 'would change (run with --write)'}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
