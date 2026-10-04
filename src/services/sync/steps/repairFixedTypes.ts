import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, commitments } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { suggestContract } from '@/engine/fixedContract';

export const FIXED_TYPES_MARKER = 'fixed.types.v1';
const edited = (j: string | null) => { try { return !!(JSON.parse(j ?? '{}') as { edited?: boolean }).edited; } catch { return false; } };

/** Clarity C1: fixed costs recorded before types existed get the suggestion their merchant allows — once; an owner's edit or a type already set is left alone. */
export async function repairFixedTypes(db: Db): Promise<number> {
  if ((await getSetting<string>(db, FIXED_TYPES_MARKER)) === 'done') return 0;
  let n = 0;
  const rows = await db.select({ id: commitments.id, label: commitments.label, key: categories.key, j: commitments.detectedJson, provider: commitments.provider })
    .from(commitments).innerJoin(categories, eq(categories.id, commitments.categoryId)).where(and(isNull(commitments.type), eq(commitments.active, 1)));
  for (const r of rows) {
    if (edited(r.j)) continue;
    const s = suggestContract({ label: r.label, categoryKey: r.key });
    if (!s.type) continue;
    await db.update(commitments).set({ type: s.type, ...(r.provider == null && { provider: s.provider }) }).where(eq(commitments.id, r.id));
    n++;
  }
  await setSetting(db, FIXED_TYPES_MARKER, 'done');
  return n;
}
