import { and, eq, like } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { settings, shareFields, shareLinks } from '@/data/schema';
import { adapters, type Adapter } from './adapters';
import { recordLocalChanges } from './record';
import { switchOf, type SharedType } from './records';
import { BACKFILL, backfillKey, getHousehold, sharedTypes } from './repo';
import { deleteSetting, setSetting } from '@/data/repos/settings';

/** Where a type's backfill stands: `at` is the adapter being walked (a list's items come after the lists), `afterId` the last local id handled. */
interface Marker { afterId: number; at?: SharedType }

/** The switches that still have rows to send, each with what is left to walk: the adapters in order, the first one from `afterId` on. */
async function openMarkers(db: Db): Promise<{ type: SharedType; walk: Adapter[]; afterId: number }[]> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(like(settings.key, `${BACKFILL}%`));
  return rows.map((m) => {
    const type = m.key.slice(BACKFILL.length) as SharedType;
    const marker = JSON.parse(m.value) as Marker;
    const walk = adapters().filter((a) => switchOf(a.type) === type && a.snapshot);
    return { type, walk: walk.slice(Math.max(0, walk.findIndex((a) => a.type === (marker.at ?? walk[0]?.type)))), afterId: marker.afterId };
  });
}

/** `type:local id` of every row whose `_created` was recorded once (sent, or edited meanwhile: an edit sends the whole row). */
async function sentRows(db: Db): Promise<Set<string>> {
  const rows = await db.select({ t: shareLinks.entityType, l: shareLinks.localId }).from(shareLinks).innerJoin(shareFields, and(eq(shareFields.shareId, shareLinks.shareId), eq(shareFields.field, '_created')));
  return new Set(rows.map((r) => `${r.t}:${r.l}`));
}

/** The rows of one adapter that are shareable today, come after `afterId` and were never sent, lowest id first. */
async function unsent(db: Db, a: Adapter, afterId: number, sent: ReadonlySet<string>): Promise<number[]> {
  const ids: number[] = [];
  for await (const id of a.snapshot!(db)) if (id > afterId && !sent.has(`${a.type}:${id}`)) ids.push(id);
  return ids.sort((x, y) => x - y);
}

/**
 * How many rows a switch that was just turned on still has to record, by switch. They wait as much as a recorded change does: the next file or
 * sync carries them. A switch with nothing left is not in it. One select when no switch is new.
 */
export async function backfillWaiting(db: Db, on: ReadonlySet<SharedType>): Promise<Map<SharedType, number>> {
  const out = new Map<SharedType, number>();
  const open = (await openMarkers(db)).filter((m) => on.has(m.type));
  if (!open.length) return out;
  const sent = await sentRows(db);
  for (const m of open) {
    let n = 0;
    for (const [i, a] of m.walk.entries()) n += (await unsent(db, a, i ? 0 : m.afterId, sent)).length;
    if (n) out.set(m.type, n);
  }
  return out;
}

/**
 * Sends the rows that existed when a type was switched on (setSharedType leaves a marker), at most `budget` rows per call, ordered by
 * local id, so a big phone catches up over a few syncs and a tap never waits. Rows that already have a `_created` clock (sent, or
 * edited meanwhile: an edit sends the whole row) and private rows are skipped; the marker advances and is removed when done.
 * Cost with nothing to do: one select. Returns the rows recorded.
 */
export async function backfillStep(db: Db, now: Date, budget: number): Promise<number> {
  const markers = await openMarkers(db);
  if (!markers.length || budget <= 0 || !(await getHousehold(db))) return 0;
  const on = await sharedTypes(db);
  let left = budget;
  let done = 0;
  for (const m of markers) {
    if (!on.has(m.type)) { await deleteSetting(db, backfillKey(m.type)); continue; }
    let i = 0;
    let afterId = m.afterId;
    while (i < m.walk.length && left > 0) {
      const a = m.walk[i];
      const ids = await unsent(db, a, afterId, await sentRows(db)); // read again: recording an item records its list first
      const todo = ids.slice(0, left);
      if (todo.length) await recordLocalChanges(db, a.type, todo.map((id) => [id, 'created'] as const), now);
      left -= todo.length; done += todo.length;
      if (ids.length > todo.length) { afterId = todo[todo.length - 1]; break; }
      i += 1; afterId = 0;
    }
    if (i >= m.walk.length) await deleteSetting(db, backfillKey(m.type));
    else await setSetting(db, backfillKey(m.type), { afterId, at: m.walk[i].type } satisfies Marker);
  }
  return done;
}
