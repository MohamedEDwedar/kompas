// node tools/clarity/sync-routes.mjs : moves every route of tools/design-sync/tests/routes.json to its new address through the legacy table.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const file = path.join(root, 'tools/design-sync/tests/routes.json');
const table = JSON.parse(fs.readFileSync(path.join(root, 'src/navigation/legacyTable.json'), 'utf8'));
const compiled = table.map((r) => ({ r, re: new RegExp('^' + r.from.replace(/:[a-z]+/g, '([^/]+)') + '$') }));
function resolve(href) {
  const [pathname, search = ''] = href.split('?');
  for (const { r, re } of compiled) {
    const m = re.exec(pathname);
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
const json = JSON.parse(fs.readFileSync(file, 'utf8'));
let moved = 0;
for (const section of ['screens', 'sheets']) {
  for (const [, e] of Object.entries(json[section] ?? {})) {
    const next = resolve(e.route);
    if (next !== e.route) { e.route = next; moved++; }
  }
}
fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
console.log(`${moved} routes moved`);
