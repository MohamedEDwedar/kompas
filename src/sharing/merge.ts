import { compareHlc, MAX_DRIFT_MS, type Hlc } from './hlc';
import type { ChangeRecord } from './records';

export interface EntityState { fields: Record<string, { value: unknown; hlc: Hlc }>; deleted: Hlc | null }

const newer = (a: Hlc, b: Hlc | null | undefined) => !b || compareHlc(a, b) > 0;

/** Last-writer-wins per field; `_deleted` is a tombstone, `_created` a re-add. Pure, idempotent and order-independent. */
export function applyRecords(state: Map<string, EntityState>, records: ChangeRecord[]): Map<string, EntityState> {
  const out = new Map<string, EntityState>();
  for (const [k, e] of state) out.set(k, { fields: { ...e.fields }, deleted: e.deleted });
  const touched = new Set<string>();
  for (const r of records) {
    const key = `${r.entity.type}:${r.entity.shareId}`;
    let e = out.get(key);
    if (!e) out.set(key, (e = { fields: {}, deleted: null }));
    touched.add(key);
    if (r.field === '_deleted') { if (newer(r.hlc, e.deleted)) e.deleted = r.hlc; }
    else if (newer(r.hlc, e.fields[r.field]?.hlc)) e.fields[r.field] = { value: r.value, hlc: r.hlc };
  }
  // A tombstone beats every older edit: those fields are dropped, newer ones belong to the re-added entity.
  for (const key of touched) {
    const e = out.get(key)!;
    if (!e.deleted) continue;
    for (const f of Object.keys(e.fields)) if (compareHlc(e.fields[f].hlc, e.deleted) < 0) delete e.fields[f];
  }
  // Insertion order must not depend on arrival order either: states compare equal as serialised text.
  const sorted = new Map<string, EntityState>();
  for (const key of [...out.keys()].sort()) {
    const e = out.get(key)!;
    sorted.set(key, { fields: Object.fromEntries(Object.keys(e.fields).sort().map((f) => [f, e.fields[f]])), deleted: e.deleted });
  }
  return sorted;
}

export const isLive = (e: EntityState): boolean => !e.deleted || (!!e.fields._created && compareHlc(e.fields._created.hlc, e.deleted) > 0);

/** Drops records stamped further ahead than now + MAX_DRIFT_MS (a skewed clock would win every later edit); the caller logs `dropped`. */
export function acceptable(records: ChangeRecord[], now: number): { accepted: ChangeRecord[]; dropped: number } {
  const accepted = records.filter((r) => r.hlc.wall <= now + MAX_DRIFT_MS);
  return { accepted, dropped: records.length - accepted.length };
}
