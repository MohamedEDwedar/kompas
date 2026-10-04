import fs from 'node:fs';
import path from 'node:path';
import { makeTestDb } from '@/data/__tests__/testDb';
import { purchases } from '@/data/schema';
import { purchaseAdapter } from '../adapters/purchase';

// F10: a day key in src/sharing is the Amsterdam day (amsterdamDay), never the UTC date of an instant (wrong between 00:00 and 02:00 local time).
function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? (e.name === '__tests__' ? [] : sources(p)) : /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

test('no source file under src/sharing derives a day from toISOString().slice(0, 10)', () => {
  const hits = sources(path.join(__dirname, '..')).filter((f) => /toISOString\(\)\s*\.slice\(\s*0\s*,\s*10\s*\)/.test(fs.readFileSync(f, 'utf8')));
  expect(hits.map((f) => path.relative(path.join(__dirname, '..'), f))).toEqual([]);
});

test('a purchase received at 00:30 Amsterdam time is dated that Amsterdam day, not the UTC one', async () => {
  const { db } = makeTestDb();
  const now = new Date('2026-10-04T22:30:00.000Z'); // 00:30 on 5 Oct in Amsterdam (CEST)
  await purchaseAdapter.apply(db, 'a'.repeat(32), { merchant: 'Lidl', totalCents: 500 }, { author: 'x', now });
  expect((await db.select().from(purchases))[0].purchasedAt).toBe('2026-10-05');
});
