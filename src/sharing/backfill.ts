import { and, eq, like } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { settings, shareFields, shareLinks } from '@/data/schema';
import { adapters } from './adapters';
import { recordLocalChanges } from './record';
import { switchOf, type SharedType } from './records';
import { backfillKey, getHousehold, sharedTypes } from './repo';
import { deleteSetting, setSetting } from '@/data/repos/settings';

/** Where a type's backfill stands: `at` is the adapter being walked (a list's items come after the lists), `afterId` the last local id handled. */
interface Marker { afterId: number; at?: SharedType }

/**
 * Sends the rows that existed when a type was switched on (setSharedType leaves a marker), at most `budget` rows per call, ordered by
 * local id, so a big phone catches up over a few syncs and a tap never waits. Rows that already have a `_created` clock (sent, or
 * edited meanwhile: an edit sends the whole row) and private rows are skipped; the marker advances and is removed when done.
 * Cost with nothing to do: one select. Returns the rows recorded.
 */
export async function backfillStep(db: Db, now: Date, budget: number): Promise<number> {
  const markers = await db.select({ key: settings.key, value: settings.value }).from(settings).where(like(settings.key, 'share.backfill.%'));
  if (!markers.length || budget <= 0 || !(await getHousehold(db))) return 0;
  const on = await sharedTypes(db);
  let left = budget;
  let done = 0;
  for (const m of markers) {
    const type = m.key.slice('share.backfill.'.length) as SharedType;
    if (!on.has(type)) { await deleteSetting(db, m.key); continue; }
    const marker = JSON.parse(m.value) as Marker;
    const walk = adapters().filter((a) => switchOf(a.type) === type && a.snapshot);
    let i = Math.max(0, walk.findIndex((a) => a.type === (marker.at ?? walk[0]?.type)));
    let afterId = marker.afterId;
    while (i < walk.length && left > 0) {
      const a = walk[i];
      const sent = new Set((await db.select({ l: shareLinks.localId }).from(shareLinks).innerJoin(shareFields, and(eq(shareFields.shareId, shareLinks.shareId), eq(shareFields.field, '_created'))).where(eq(shareLinks.entityType, a.type))).map((r) => r.l));
      const ids: number[] = [];
      for await (const id of a.snapshot!(db)) if (id > afterId) ids.push(id);
      const todo = ids.sort((x, y) => x - y).filter((id) => !sent.has(id)).slice(0, left);
      const next = ids.filter((id) => !sent.has(id)).length > todo.length;
      if (todo.length) await recordLocalChanges(db, a.type, todo.map((id) => [id, 'created'] as const), now);
      left -= todo.length; done += todo.length;
      if (next) { afterId = todo[todo.length - 1]; break; }
      i += 1; afterId = 0;
    }
    if (i >= walk.length) await deleteSetting(db, m.key);
    else await setSetting(db, m.key, { afterId, at: walk[i].type } satisfies Marker);
  }
  return done;
}
