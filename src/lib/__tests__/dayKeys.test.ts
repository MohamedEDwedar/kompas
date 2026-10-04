import fs from 'fs';
import path from 'path';

// The app's day is the Europe/Amsterdam day (lib/dateMath amsterdamDay). A UTC day key (toISOString().slice(0, 10))
// is a day behind between 00:00 and 02:00 Amsterdam time, so it may not stand in for "today" anywhere in src/.
// Not scanned: lib/dateMath (the helper itself), tests, and src/sharing (a file name stamp, not a day key).
const SRC = path.join(__dirname, '..', '..');
const BANNED = /toISOString\(\)\s*\.slice\(\s*0\s*,\s*10\s*\)/;

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'sharing') walk(p, out); }
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !p.endsWith(path.join('lib', 'dateMath.ts'))) out.push(p);
  }
  return out;
}

test('no UTC day key (toISOString().slice(0, 10)) outside lib/dateMath', () => {
  const hits = walk(SRC).filter((f) => BANNED.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SRC, f));
  expect(hits).toEqual([]);
});

// The same for "what month / year / day is it": local getters on `now` read the device zone, not Amsterdam's.
// useFixed and useFixedDetail are lane F3's (the Fixed status rewrite removes both); drop them from the list there.
const LOCAL_GETTER = /\b(now|i\.now|new Date\(\))\.get(Month|FullYear|Date|Day)\(\)/;
const F3_PENDING = ['hooks/useFixed.ts', 'hooks/useFixedDetail.ts'].map((f) => f.replace(/\//g, path.sep));

test('no local getMonth/getFullYear/getDate/getDay on now outside lib/dateMath', () => {
  const hits = walk(SRC).filter((f) => LOCAL_GETTER.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SRC, f)).filter((f) => !F3_PENDING.includes(f));
  expect(hits).toEqual([]);
});
