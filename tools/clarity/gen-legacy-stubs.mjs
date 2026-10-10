// node tools/clarity/gen-legacy-stubs.mjs [outDir] : rewrites app/(legacy)/ (or outDir) from src/navigation/legacyTable.json (one Redirect stub per row).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const table = JSON.parse(fs.readFileSync(path.join(root, 'src/navigation/legacyTable.json'), 'utf8'));
const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'app/(legacy)');
// Only the default app/(legacy), an empty dir or one under the OS temp dir may be wiped.
const underTmp = path.relative(os.tmpdir(), dir).split(path.sep)[0] !== '..' && !path.isAbsolute(path.relative(os.tmpdir(), dir));
const empty = !fs.existsSync(dir) || fs.readdirSync(dir).length === 0;
if (dir !== path.join(root, 'app/(legacy)') && !empty && !underTmp) throw new Error(`refusing to wipe ${dir}`);
fs.rmSync(dir, { recursive: true, force: true });
for (const { from } of table) {
  const file = path.join(dir, from.replace(/:([a-z]+)/g, '[$1]').replace(/^\//, '') + '.tsx');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "export { LegacyRedirect as default } from '@/navigation/LegacyRedirect';\n");
}
console.log(`wrote ${table.length} stubs under ${dir}`);
