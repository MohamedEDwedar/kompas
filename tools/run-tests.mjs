// `npm test [-- jest args]`: the main run, then the suites that assert a millisecond budget (*perf.test.ts[x]) on their own,
// serially: budgets of a few ms cannot hold while hundreds of suites run in parallel. package.json's jest.testPathIgnorePatterns
// keeps them out of the main run. With no args the perf run is the whole set; with args, both runs get them (so `--ci` works).
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const bin = createRequire(import.meta.url).resolve('jest/bin/jest');
const args = process.argv.slice(2);
const jest = (extra) => spawnSync(process.execPath, [bin, ...args, '--passWithNoTests', ...extra], { stdio: 'inherit' }).status ?? 1;
const main = jest([]);
// --testPathIgnorePatterns on the command line replaces the config's list, so it is restated (minus the perf pattern).
const perf = jest(['--runInBand', '--testPathPattern=perf[.]test[.]tsx?$', '--testPathIgnorePatterns=/node_modules/', '/tools/', '<rootDir>/.claude/']);
process.exit(main || perf);
