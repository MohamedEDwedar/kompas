import { sql } from 'drizzle-orm';
import { atomic } from '@/data/atomic';
import { transactions } from '@/data/schema';
import { makeTestDb } from '../../__tests__/testDb';
import { fixture } from '../fixture';
import { ORDER, seedDemo } from '../seed';
import { schema } from '../../schema';

// TEMPORARY: why the seed is not rolled back on SQLite 3.50.
const text = (e: unknown) => { const x = e as { message?: string; code?: string; cause?: { message?: string; code?: string } }; return [x?.message?.slice(0, 160), x?.code, x?.cause?.message, x?.cause?.code].join(' | '); };
test('probe', async () => {
  const out: string[] = [];
  for (const defer of ['as is', 'without defer', 'raw']) {
    const { raw, db } = makeTestDb();
    await seedDemo(db, null);
    const n = () => Object.fromEntries(['transactions', 'receipts', 'categories', 'settings', 'alerts'].map((t) => [t, raw.prepare(`select count(*) from ${t}`).pluck().get()]));
    const before = JSON.stringify(n());
    const clash = { ...fixture.transactions!.at(-1)!, id: 990 };
    let thrown = 'nothing', rolled = 'not tried';
    if (defer === 'as is') {
      fixture.transactions!.push(clash);
      try { await seedDemo(db, null); } catch (e) { thrown = text(e); } finally { fixture.transactions!.pop(); }
    } else {
      const run = (s: string) => (defer === 'raw' ? raw.exec(s) : db.run(sql.raw(s)));
      run('BEGIN');
      if (defer === 'raw') run('PRAGMA defer_foreign_keys = ON');
      else raw.pragma('foreign_keys');
      for (const t of ['transactions', 'receipt_items']) try { run(`DELETE FROM ${t}`); } catch (e) { out.push(`${defer} delete ${t}: ${text(e)}`); }
      try { await db.insert(transactions).values([fixture.transactions!.at(-1)!, clash]); } catch (e) { thrown = text(e); }
      out.push(`${defer}: in a transaction after the failure: ${raw.inTransaction}`);
      try { run('ROLLBACK'); rolled = 'ok'; } catch (e) { rolled = text(e); }
    }
    out.push(`${defer}: thrown ${thrown}; rollback ${rolled}; open ${raw.inTransaction}; before ${before}; after ${JSON.stringify(n())}`);
  }
  // atomic over the same failure
  const { raw, db } = makeTestDb();
  await seedDemo(db, null);
  const c = () => raw.prepare('select count(*) from transactions').pluck().get();
  const before = c();
  let thrown = 'nothing';
  await atomic(db, async () => { await db.run(sql`DELETE FROM receipt_items`); await db.insert(transactions).values([{ ...fixture.transactions!.at(-1)!, id: 990 }]); }).catch((e) => { thrown = text(e); });
  out.push(`atomic: thrown ${thrown}; open ${raw.inTransaction}; transactions ${before} ${c()}; lines ${raw.prepare('select count(*) from receipt_items').pluck().get()}`);
  // the whole seed, by table
  const all = makeTestDb();
  const tables = (r: typeof raw) => ORDER.map((name) => { const t = (schema[name] as unknown as Record<symbol, string>)[Symbol.for('drizzle:Name')]; return [t, r.prepare(`select count(*) from "${t}"`).pluck().get()] as const; });
  await seedDemo(all.db, null);
  const b = tables(all.raw);
  fixture.transactions!.push({ ...fixture.transactions!.at(-1)!, id: 990 });
  try { await seedDemo(all.db, null); } catch (e) { thrown = text(e); } finally { fixture.transactions!.pop(); }
  const a = tables(all.raw);
  out.push(`tables that differ: ${JSON.stringify(b.filter(([, x], i) => x !== a[i][1]).map(([t, x], i) => [t, x, a.find(([y]) => y === t)?.[1], i]))}; thrown ${thrown}; open ${all.raw.inTransaction}`);
  out.push(`sqlite ${raw.prepare('select sqlite_version()').pluck().get()}`);
  throw new Error(`PROBE\n${out.join('\n')}`);
});
