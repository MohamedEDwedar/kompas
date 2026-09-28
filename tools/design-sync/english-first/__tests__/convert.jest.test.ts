// Runs the conversion script's node:test suite (convert.test.mjs, ESM) from jest.
import { spawnSync } from 'child_process';
import path from 'path';

test('english-first convert.mjs: node:test suite passes', () => {
  const r = spawnSync(process.execPath, ['--test', path.join(__dirname, 'convert.test.mjs')], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${r.stdout}\n${r.stderr}`);
}, 120000);
