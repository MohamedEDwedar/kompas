import fs from 'fs';
import path from 'path';

// src/engine/* must not import (even transitively) from src/data, src/integrations, React or zustand.
//
// A runtime jest.mock('react', () => { throw }) approach was tried first, but jest-expo's own setup.js eagerly
// touches expo's fetch polyfill, which pulls in react-native's NativeViewManagerAdapter (and so 'react') as a
// side effect of registering *any* mock for 'react' or 'zustand' in this preset -- it crashes the test file
// before the assertion even runs, regardless of what src/engine actually imports. A static scan of the import
// graph proves the same boundary without touching the module registry jest-expo depends on, and is stricter:
// it walks every transitive local import, not just cycle.ts and budget.ts themselves.
const SRC = path.join(__dirname, '..', '..'); // src/
const ENTRY_FILES = ['engine/cycle.ts', 'engine/budget.ts'];
const IMPORT_RE = /(?:import|export)\s+(?:[^'"]*?\bfrom\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveLocal(fromFile: string, specifier: string): string | null {
  let target: string;
  if (specifier.startsWith('@/')) target = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith('.')) target = path.join(path.dirname(fromFile), specifier);
  else return null; // an external package (react, zustand, drizzle-orm, ...): checked by name below, not walked
  for (const candidate of [target + '.ts', target + '.tsx', path.join(target, 'index.ts')]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

test('src/engine/cycle.ts and src/engine/budget.ts never import react, zustand, src/data or src/integrations', () => {
  const banned = /^(react|zustand)(\/|$)/;
  const visited = new Set<string>();
  const queue = ENTRY_FILES.map((f) => path.join(SRC, f));
  const violations: string[] = [];

  while (queue.length) {
    const file = queue.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(IMPORT_RE)) {
      const specifier = match[1] ?? match[2];
      if (banned.test(specifier)) {
        violations.push(`${path.relative(SRC, file)} imports '${specifier}'`);
        continue;
      }
      const resolved = resolveLocal(file, specifier);
      if (!resolved) continue;
      const rel = path.relative(SRC, resolved).replace(/\\/g, '/');
      if (rel.startsWith('data/') || rel.startsWith('integrations/')) {
        violations.push(`${path.relative(SRC, file)} imports 'src/${rel}'`);
        continue;
      }
      if (!visited.has(resolved)) queue.push(resolved);
    }
  }

  expect(violations).toEqual([]);
  expect(visited.size).toBeGreaterThan(0); // sanity: the scan actually walked files
});
