#!/usr/bin/env node
// Creates a stub file under app/ for every distinct route path in routes.json. Never overwrites an existing file.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const routes = JSON.parse(fs.readFileSync(path.join(root, 'tools/design-sync/tests/routes.json'), 'utf8')).screens;
const byPath = new Map();
for (const [id, { route }] of Object.entries(routes)) { const p = route.split('?')[0]; if (!byPath.has(p)) byPath.set(p, id); }
let created = 0;
for (const [p, id] of byPath) {
  const file = fileFor(p);
  const abs = path.join(root, 'app', file);
  if (fs.existsSync(abs)) continue;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `import { ScreenStub } from '@/components/ScreenStub';\nexport default function Screen() { return <ScreenStub id="${id}" />; }\n`);
  created++;
}
function fileFor(p) {
  const map = {
    '/': '(tabs)/index.tsx', '/transactions': '(tabs)/transactions/index.tsx', '/scan': '(tabs)/scan/index.tsx', '/plan': '(tabs)/plan/index.tsx', '/insights': '(tabs)/insights/index.tsx',
    '/transactions/demo-ah-67-42': '(tabs)/transactions/[id].tsx', '/transactions/demo-huur-1150': '(tabs)/transactions/[id].tsx',
    '/receipts/demo-ah-10sep': 'receipts/[id].tsx', '/purchases/demo-bol-103': 'purchases/[id].tsx',
    '/scan/review/demo-lidl-34-18': '(tabs)/scan/review/[id].tsx',
    '/plan/fixed/demo-huur': '(tabs)/plan/fixed/[id].tsx',
    '/insights/category/boodschappen': '(tabs)/insights/category/[id].tsx',
    '/insights/groceries/fruit': '(tabs)/insights/groceries/[sub]/index.tsx', '/insights/groceries/fruit/banaan': '(tabs)/insights/groceries/[sub]/[product].tsx',
    '/settings/banks/demo-abnamro': 'settings/banks/[id].tsx', '/settings/receipts/login/jumbo': 'settings/receipts/login/[source].tsx',
  };
  if (map[p]) return map[p];
  const segs = p.slice(1).split('/');
  const top = segs[0];
  const under = ['transactions', 'scan', 'plan', 'insights'].includes(top) ? '(tabs)/' : '';
  return under + segs.join('/') + '.tsx';
}
console.log(`${created} stub files created`);
