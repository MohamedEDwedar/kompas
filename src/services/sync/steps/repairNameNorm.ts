import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { nameNorm } from '@/normalise/item';

export const NAME_NORM_MARKER = 'receiptItems.nameNorm.v1';
const BATCH = 500;

/** Deep review P3: receipt lines stored before the name_norm column get it (nameNorm is JS, so not in the migration), once. */
export async function repairNameNorm(db: Db): Promise<number> {
  if ((await getSetting<string>(db, NAME_NORM_MARKER)) === 'done') return 0;
  let n = 0;
  for (;;) {
    const rows = (await db.values<[number, string]>(sql`select id, name from receipt_items where name_norm = '' and name <> '' and id > ${n} order by id limit ${BATCH}`)) as unknown as [number, string][];
    if (!rows.length) break;
    const upd = rows.map(([id, name]) => [id, nameNorm(name)]).filter(([, v]) => v);
    if (upd.length) await db.run(sql`UPDATE receipt_items SET name_norm = json_extract(j.value, '$[1]') FROM json_each(${JSON.stringify(upd)}) j WHERE receipt_items.id = json_extract(j.value, '$[0]')`);
    n = rows[rows.length - 1][0];
  }
  await setSetting(db, NAME_NORM_MARKER, 'done');
  return n;
}
