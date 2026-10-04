import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { purchases, shareMembers, shareSplits } from '@/data/schema';
import { validateSplit } from '@/engine/split';
import { bindLink, localIdOf } from '../repo';
import { onlyShareable } from '../shareable';
import type { Adapter } from './index';

type Row = typeof shareSplits.$inferSelect;
const KINDS = ['commitment', 'purchase'] as const;
const MODES = ['equal', 'income', 'custom'] as const;
const CADENCES = ['monthly', 'quarterly', 'yearly'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SHARE_ID = /^[0-9a-f]{32}$/;
export const MAX_AMOUNT = 100_000_000; // 1 000 000.00, the cap on every split and settle amount
const MAX_LABEL = 200;

const json = (s: string | null): Record<string, number> | null => {
  try { return s ? (JSON.parse(s) as Record<string, number>) : null; } catch { return null; }
};
/** The shareable view of a split row (SHAREABLE_FIELDS.split): never attachedId. */
export const viewOf = (r: Row) => ({
  kind: r.kind, label: r.label, amountCents: r.amountCents, payerId: r.payerId, mode: r.mode, percents: json(r.percentsJson), shares: json(r.sharesJson),
  purchaseShareId: r.purchaseShareId, since: r.since, until: r.until, cadence: r.cadence, dueDay: r.dueDay, dueMonth: r.dueMonth, categoryKey: r.categoryKey,
});

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const inRange = (v: unknown, lo: number, hi: number): boolean => typeof v === 'number' && Number.isSafeInteger(v) && v >= lo && v <= hi;
const nullOr = (v: unknown, ok: (x: unknown) => boolean): boolean => v === null || v === undefined || ok(v);

/** The whole record, checked (a partial edit is checked merged over the stored row). Throws on anything wrong: nothing is written. */
export function validatedSplit(m: Record<string, unknown>, ids: readonly string[]) {
  const bad = (why: string): never => { throw new Error(`split: ${why}`); };
  if (!KINDS.includes(m.kind as never)) bad('kind');
  if (!MODES.includes(m.mode as never)) bad('mode');
  if (!inRange(m.amountCents, 1, MAX_AMOUNT)) bad('amount');
  if (typeof m.payerId !== 'string' || !ids.includes(m.payerId)) bad('payer');
  if (typeof m.label !== 'string') bad('label');
  let percents: Record<string, number> | null = null;
  if (m.mode === 'custom') {
    if (!isMap(m.percents) || validateSplit({ mode: 'custom', percents: m.percents as Record<string, number> }, ids) !== 'ok') bad('percents');
    percents = m.percents as Record<string, number>;
  }
  const out = {
    kind: m.kind as Row['kind'], mode: m.mode as Row['mode'], amountCents: m.amountCents as number, payerId: m.payerId as string, label: (m.label as string).slice(0, MAX_LABEL), percents,
    shares: null as Record<string, number> | null, purchaseShareId: null as string | null, since: null as string | null, until: null as string | null, cadence: null as Row['cadence'],
    dueDay: null as number | null, dueMonth: null as number | null, categoryKey: null as string | null,
  };
  if (m.kind === 'commitment') {
    if (typeof m.since !== 'string' || !DAY.test(m.since)) bad('since');
    if (!nullOr(m.until, (x) => typeof x === 'string' && DAY.test(x) && x >= (m.since as string))) bad('until');
    if (!CADENCES.includes(m.cadence as never)) bad('cadence');
    if (!nullOr(m.dueDay, (x) => inRange(x, 1, 31)) || !nullOr(m.dueMonth, (x) => inRange(x, 1, 12))) bad('due');
    if (!nullOr(m.categoryKey, (x) => typeof x === 'string' && x.length <= 64)) bad('category');
    Object.assign(out, { since: m.since, until: m.until ?? null, cadence: m.cadence, dueDay: m.dueDay ?? null, dueMonth: m.dueMonth ?? null, categoryKey: m.categoryKey ?? null });
  } else {
    if (typeof m.purchaseShareId !== 'string' || !SHARE_ID.test(m.purchaseShareId)) bad('purchase');
    const shares = m.shares;
    if (!isMap(shares)) return bad('shares');
    const parts = Object.entries(shares);
    if (!parts.length || parts.some(([id, c]) => !ids.includes(id) || !inRange(c, 0, MAX_AMOUNT)) || parts.reduce((a, [, c]) => a + (c as number), 0) !== m.amountCents) bad('shares');
    // The day of the purchase (optional, shown on the balance screen); nothing else reads it.
    if (!nullOr(m.since, (x) => typeof x === 'string' && DAY.test(x))) bad('since');
    Object.assign(out, { shares, purchaseShareId: m.purchaseShareId, since: m.since ?? null });
  }
  return out;
}

/** Every member id this phone has a row for, removed ones too: an old split or settle still names them. */
export const knownMemberIds = async (db: Db): Promise<string[]> => (await db.select({ id: shareMembers.id }).from(shareMembers)).map((r) => r.id);

/** A shared fixed cost or purchase with its split. Always on; a received one has no attachedId (it is not linked to anything local). */
export const splitAdapter: Adapter = {
  type: 'split',
  async read(db, id) {
    const r = (await db.select().from(shareSplits).where(eq(shareSplits.id, id)))[0];
    return r ? onlyShareable('split', viewOf(r)) : null;
  },
  // Private itself, or a split of a Private purchase: never recorded (and a purchase made Private later stops further edits, nothing is retracted).
  isPrivate: async (db, id) => {
    const r = (await db.select({ p: shareSplits.private, k: shareSplits.kind, a: shareSplits.attachedId }).from(shareSplits).where(eq(shareSplits.id, id)))[0];
    if (!r) return false;
    if (r.p === 1) return true;
    if (r.k !== 'purchase' || r.a == null) return false;
    return ((await db.select({ p: purchases.private }).from(purchases).where(eq(purchases.id, r.a)))[0]?.p ?? 0) === 1;
  },
  async apply(db: Db, shareId, f, ctx) {
    let localId = await localIdOf(db, 'split', shareId);
    const have = localId != null ? (await db.select().from(shareSplits).where(eq(shareSplits.id, localId)))[0] : undefined;
    const v = validatedSplit({ ...(have ? viewOf(have) : {}), ...onlyShareable('split', f) }, await knownMemberIds(db));
    const set = {
      kind: v.kind, label: v.label, amountCents: v.amountCents, payerId: v.payerId, mode: v.mode, percentsJson: v.percents ? JSON.stringify(v.percents) : null,
      sharesJson: v.shares ? JSON.stringify(v.shares) : null, purchaseShareId: v.purchaseShareId, since: v.since, until: v.until, cadence: v.cadence, dueDay: v.dueDay, dueMonth: v.dueMonth,
      categoryKey: v.categoryKey, updatedAt: ctx.now.toISOString(),
    };
    if (have) await db.update(shareSplits).set(set).where(eq(shareSplits.id, have.id));
    else {
      localId = (await db.insert(shareSplits).values({ ...set, shareId, attachedId: null }).returning({ id: shareSplits.id }))[0].id;
      await bindLink(db, 'split', localId, shareId); // a tombstone of an earlier delete gives way
    }
    return { localId: have?.id ?? localId!, area: 'plan' };
  },
  async remove(db, localId) {
    await db.delete(shareSplits).where(eq(shareSplits.id, localId));
    return { area: 'plan' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: shareSplits.id }).from(shareSplits).where(eq(shareSplits.private, 0))) yield r.id;
  },
};
