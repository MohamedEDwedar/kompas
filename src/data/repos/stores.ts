import { and, eq, inArray, like, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { bandsFor } from '@/engine/bands';
import { PAYEE_TYPE_TASK } from '@/engine/classifierTasks';
import { merchantAliases, settings, storePairDecisions, storeVariants } from '../schema';

// Winkels (stores spec §2.1): the store identity. A store is one merchant key; other keys join it through one
// alias hop. Aliases never chain: an alias always points at a store key, and a key that joins another store takes
// its own aliases along. `manual` rows (the owner's merge, split and yes/no answers) always win over `link` and
// `ai`; a manual "not the same" pair keeps two keys apart for good.

export type AliasSource = 'link' | 'ai' | 'manual';
/** Where a spelling was seen; `ai` is the clean name the owner's model wrote in the categorise call. */
export type VariantSource = 'bank' | 'app' | 'photo' | 'mail' | 'bnpl' | 'ai';
export interface StoreVariant { aliasKey: string; rawName: string; source: VariantSource; firstSeen: string; lastSeen: string; seenCount: number }
export interface PairDecision { same: boolean; source: 'ai' | 'manual'; confidence: number | null; answered: boolean }

// SQLite binds one variable per value; IN lists are chunked well below the limit.
const CHUNK = 500;
const chunks = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));

/** The store a key belongs to: its alias target, or the key itself. */
export async function resolveStore(db: Db, key: string): Promise<string> {
  const [row] = await db.select({ to: merchantAliases.merchantKey }).from(merchantAliases).where(eq(merchantAliases.aliasKey, key));
  return row?.to ?? key;
}

/** resolveStore for many keys at once; every key asked is in the map. */
// Test seam (no production caller): the tests resolve store keys in bulk through it.
export async function resolveStores(db: Db, keys: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(keys)];
  const out = new Map(unique.map((k) => [k, k]));
  for (const part of chunks(unique)) {
    const rows = await db.select({ from: merchantAliases.aliasKey, to: merchantAliases.merchantKey }).from(merchantAliases).where(inArray(merchantAliases.aliasKey, part));
    for (const r of rows) out.set(r.from, r.to);
  }
  return out;
}

const ordered = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

/** The judged pair, in either order; null when never judged. */
export async function pairDecision(db: Db, a: string, b: string): Promise<PairDecision | null> {
  const [x, y] = ordered(a, b);
  const [row] = await db.select().from(storePairDecisions).where(and(eq(storePairDecisions.aKey, x), eq(storePairDecisions.bKey, y)));
  return row ? { same: row.same === 1, source: row.source, confidence: row.confidence, answered: row.answered === 1 } : null;
}

/**
 * Records whether two keys are the same store. Stored ordered (a < b). The owner's answer is `manual` and
 * answered; it replaces an AI decision. An AI decision never replaces a manual one.
 */
export async function decidePair(db: Db, a: string, b: string, same: boolean, source: 'ai' | 'manual', now: Date, confidence?: number): Promise<void> {
  if (a === b) return;
  const [x, y] = ordered(a, b);
  const prev = await pairDecision(db, x, y);
  if (prev?.source === 'manual' && source !== 'manual') return;
  const row = { same: same ? 1 : 0, source, confidence: source === 'manual' ? null : confidence ?? null, answered: source === 'manual' ? 1 : 0, createdAt: now.toISOString() };
  await db.insert(storePairDecisions).values({ aKey: x, bKey: y, ...row }).onConflictDoUpdate({ target: [storePairDecisions.aKey, storePairDecisions.bKey], set: row });
}

/**
 * Joins `aliasKey` to the store `merchantKey` belongs to. Returns false when nothing was written: a self-alias
 * (also when the target is one of aliasKey's own aliases), a non-manual write over a manual alias, or a
 * non-manual write between two keys the owner said are not the same. Aliases that pointed at aliasKey move with
 * it, so no chain is ever made.
 */
export async function setAlias(db: Db, aliasKey: string, merchantKey: string, source: AliasSource, confidence: number | null, now: Date): Promise<boolean> {
  const target = await resolveStore(db, merchantKey);
  if (target === aliasKey || aliasKey === merchantKey) return false;
  if (source !== 'manual') {
    const [prev] = await db.select({ source: merchantAliases.source }).from(merchantAliases).where(eq(merchantAliases.aliasKey, aliasKey));
    if (prev?.source === 'manual') return false;
    for (const other of new Set([merchantKey, target])) {
      const d = await pairDecision(db, aliasKey, other);
      if (d?.source === 'manual' && !d.same) return false;
    }
  }
  const createdAt = now.toISOString();
  await db
    .insert(merchantAliases)
    .values({ aliasKey, merchantKey: target, source, confidence, createdAt })
    .onConflictDoUpdate({ target: merchantAliases.aliasKey, set: { merchantKey: target, source, confidence, createdAt } });
  await db.update(merchantAliases).set({ merchantKey: target }).where(eq(merchantAliases.merchantKey, aliasKey));
  return true;
}

/** The key becomes its own store again (a split). Its own aliases stay with it. */
export async function removeAlias(db: Db, aliasKey: string): Promise<void> {
  await db.delete(merchantAliases).where(eq(merchantAliases.aliasKey, aliasKey));
}

/** The keys joined to a store key. */
export async function aliasesOf(db: Db, merchantKey: string): Promise<{ aliasKey: string; source: string; confidence: number | null }[]> {
  return db
    .select({ aliasKey: merchantAliases.aliasKey, source: merchantAliases.source, confidence: merchantAliases.confidence })
    .from(merchantAliases)
    .where(eq(merchantAliases.merchantKey, merchantKey))
    .orderBy(merchantAliases.aliasKey);
}

export interface VariantSeen { aliasKey: string; rawName: string; source: VariantSource; firstSeen: string; lastSeen: string; count: number }
/** Many spellings in one go (post-processing): grouped first, so each (key, name, source) is one row of the insert. */
export async function recordVariants(db: Db, seen: VariantSeen[]): Promise<void> {
  const groups = new Map<string, VariantSeen>();
  for (const v of seen) {
    const rawName = v.rawName.replace(/\s+/g, ' ').trim();
    if (!rawName || !v.aliasKey) continue;
    const k = `${v.aliasKey}\u0000${rawName}\u0000${v.source}`;
    const g = groups.get(k);
    if (!g) groups.set(k, { ...v, rawName });
    else { g.count += v.count; if (v.firstSeen < g.firstSeen) g.firstSeen = v.firstSeen; if (v.lastSeen > g.lastSeen) g.lastSeen = v.lastSeen; }
  }
  const rows = [...groups.values()];
  // 6 columns a row: 100 rows stay far below SQLite's variable limit.
  for (let i = 0; i < rows.length; i += 100) {
    await db
      .insert(storeVariants)
      .values(rows.slice(i, i + 100).map((v) => ({ aliasKey: v.aliasKey, rawName: v.rawName, source: v.source, firstSeen: v.firstSeen, lastSeen: v.lastSeen, seenCount: v.count })))
      .onConflictDoUpdate({
        target: [storeVariants.aliasKey, storeVariants.rawName, storeVariants.source],
        set: {
          seenCount: sql`${storeVariants.seenCount} + excluded.seen_count`,
          firstSeen: sql`min(${storeVariants.firstSeen}, excluded.first_seen)`,
          lastSeen: sql`max(${storeVariants.lastSeen}, excluded.last_seen)`,
        },
      });
  }
}
/** Counts one sighting of a spelling: first sighting inserts, later ones add to the count and widen the dates. */
export async function recordVariant(db: Db, aliasKey: string, rawName: string, source: VariantSource, seenAt: string): Promise<void> {
  await recordVariants(db, [{ aliasKey, rawName, source, firstSeen: seenAt, lastSeen: seenAt, count: 1 }]);
}

/** Every spelling of the store (the key's store, its own key and all its aliases), most seen first. */
export async function variantsOfStore(db: Db, merchantKey: string): Promise<StoreVariant[]> {
  const store = await resolveStore(db, merchantKey);
  const keys = [store, ...(await aliasesOf(db, store)).map((a) => a.aliasKey)];
  const out: StoreVariant[] = [];
  for (const part of chunks(keys)) {
    out.push(...(await db
      .select({ aliasKey: storeVariants.aliasKey, rawName: storeVariants.rawName, source: storeVariants.source, firstSeen: storeVariants.firstSeen, lastSeen: storeVariants.lastSeen, seenCount: storeVariants.seenCount })
      .from(storeVariants)
      .where(inArray(storeVariants.aliasKey, part))));
  }
  return out.sort((a, b) => b.seenCount - a.seenCount || a.firstSeen.localeCompare(b.firstSeen) || a.rawName.localeCompare(b.rawName));
}

/** Where Jev's payee-type verdict of a store key is kept (settings), one row per key. */
export const PAYEE_TYPE_PREFIX = 'store.payeeType.';

/** The `iban:` keys whose stored payee type is `person` at the act band, as a subquery a grouped query can leave out. */
export function personKeysSql(db: Db) {
  return db.select({ key: sql<string>`substr(${settings.key}, ${PAYEE_TYPE_PREFIX.length + 1})` }).from(settings).where(and(
    like(settings.key, `${PAYEE_TYPE_PREFIX}iban:%`),
    sql`json_extract(${settings.value}, '$.type') = 'person'`,
    sql`json_extract(${settings.value}, '$.confidence') >= ${bandsFor(PAYEE_TYPE_TASK).act}`,
  ));
}

/** Whether the classifier is sure (act) that a store key is a business: a shop, a service or a bill payee, not a person or an own account. */
export async function isBusinessPayee(db: Db, key: string): Promise<boolean> {
  const [r] = await db.select({ v: settings.value }).from(settings).where(and(
    eq(settings.key, `${PAYEE_TYPE_PREFIX}${key}`),
    sql`json_extract(${settings.value}, '$.type') in ('shop', 'service', 'bill')`,
    sql`json_extract(${settings.value}, '$.confidence') >= ${bandsFor(PAYEE_TYPE_TASK).act}`,
  ));
  return !!r;
}
