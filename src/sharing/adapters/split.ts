import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { countedOn } from '@/data/repos/countedOn';
import { purchases, shareMembers, shareSplits } from '@/data/schema';
import { validateSplit } from '@/engine/split';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { getClock } from '@/lib/clock';
import { bindLink, localIdOf } from '../repo';
import { onlyShareable } from '../shareable';
import type { Adapter } from './index';

type Row = typeof shareSplits.$inferSelect;
// A correction is a change to a shared purchase that was made later (money back, another division, no longer shared): an entry of its own on the day it was made, so
// that a period that is closed stays as both saw it (D-0). It names its purchase by purchaseShareId; its amount and parts are what changed, so they may be below zero.
// A phone on an older version does not know the kind: it refuses the record and takes the rest of the file (sharing/incoming.ts), and has it from the next file once updated.
const KINDS = ['commitment', 'purchase', 'correction'] as const;
const MODES = ['equal', 'income', 'custom'] as const;
const CADENCES = ['monthly', 'quarterly', 'yearly'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SHARE_ID = /^[0-9a-f]{32}$/;
export const MAX_AMOUNT = 100_000_000; // 1 000 000.00, the cap on every split and settle amount
const MAX_LABEL = 200;
export const NEUTRAL_LABEL = 'Payment';
// A label is shown to the whole household: a counterparty IBAN (an `iban:` merchant key, or one typed into the label) must never be one.
const IBANISH = /^iban:|[A-Za-z]{2}\d{2}[A-Za-z0-9]{10,30}/;
/** The label a split may carry: `label`, or a neutral one when it is, or carries, an IBAN. */
export const safeLabel = (label: string): string => (IBANISH.test(label) ? NEUTRAL_LABEL : label.slice(0, MAX_LABEL));
/** The label for a bank row's payee: its display name, else its merchant key without the `name:` prefix, never an `iban:` key. */
export const payeeLabel = (displayName: string | null, merchantKey: string): string => safeLabel(displayName ?? merchantKey.replace(/^name:/, ''));

/** A split or settle names a member this phone has no row for yet: the record waits for the roster (like a child waits for its parent) instead of being lost. */
export class MissingMemberError extends Error { constructor() { super('share: unknown member'); this.name = 'MissingMemberError'; } }
const needKnown = (refs: unknown[], ids: readonly string[]): void => {
  if (refs.some((r) => typeof r === 'string' && !ids.includes(r))) throw new MissingMemberError();
};
export const DAY_MIN = '2000-01-01';
/** A real calendar day, from 2000-01-01 to a year after `today`: a peer cannot make the balance spin over a crafted one (SEC3). */
export function validDay(v: unknown, today: string): v is string {
  if (typeof v !== 'string' || !DAY.test(v) || v < DAY_MIN || v > addDays(today, 366)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  const [y, m, d] = v.split('-').map(Number);
  const at = new Date(t);
  return Number.isFinite(t) && at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d; // a real calendar day (no 31 Feb)
}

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
export function validatedSplit(m: Record<string, unknown>, ids: readonly string[], today: string = amsterdamDay(getClock()())) {
  const bad = (why: string): never => { throw new Error(`split: ${why}`); };
  needKnown([m.payerId, ...(isMap(m.percents) ? Object.keys(m.percents) : []), ...(isMap(m.shares) ? Object.keys(m.shares) : [])], ids);
  if (!KINDS.includes(m.kind as never)) bad('kind');
  if (!MODES.includes(m.mode as never)) bad('mode');
  const lowest = m.kind === 'correction' ? -MAX_AMOUNT : 0;
  if (!inRange(m.amountCents, m.kind === 'correction' ? lowest : 1, MAX_AMOUNT)) bad('amount');
  if (typeof m.payerId !== 'string' || !ids.includes(m.payerId)) bad('payer');
  if (typeof m.label !== 'string') bad('label');
  let percents: Record<string, number> | null = null;
  if (m.mode === 'custom') {
    if (!isMap(m.percents) || validateSplit({ mode: 'custom', percents: m.percents as Record<string, number> }, ids) !== 'ok') bad('percents');
    percents = m.percents as Record<string, number>;
  }
  const out = {
    kind: m.kind as Row['kind'], mode: m.mode as Row['mode'], amountCents: m.amountCents as number, payerId: m.payerId as string, label: safeLabel(m.label as string), percents,
    shares: null as Record<string, number> | null, purchaseShareId: null as string | null, since: null as string | null, until: null as string | null, cadence: null as Row['cadence'],
    dueDay: null as number | null, dueMonth: null as number | null, categoryKey: null as string | null,
  };
  // Of a fixed cost and, since C8, of a purchase: the budget of the member who did not pay counts it. A phone on an older version ignores it.
  if (!nullOr(m.categoryKey, (x) => typeof x === 'string' && x.length <= 64)) bad('category');
  if (m.kind === 'commitment') {
    if (!validDay(m.since, today)) bad('since');
    if (!nullOr(m.until, (x) => validDay(x, today) && x >= (m.since as string))) bad('until');
    if (!CADENCES.includes(m.cadence as never)) bad('cadence');
    if (!nullOr(m.dueDay, (x) => inRange(x, 1, 31)) || !nullOr(m.dueMonth, (x) => inRange(x, 1, 12))) bad('due');
    Object.assign(out, { since: m.since, until: m.until ?? null, cadence: m.cadence, dueDay: m.dueDay ?? null, dueMonth: m.dueMonth ?? null, categoryKey: m.categoryKey ?? null });
  } else {
    if (typeof m.purchaseShareId !== 'string' || !SHARE_ID.test(m.purchaseShareId)) bad('purchase');
    const shares = m.shares;
    if (!isMap(shares)) return bad('shares');
    const parts = Object.entries(shares);
    if (!parts.length || parts.some(([id, c]) => !ids.includes(id) || !inRange(c, lowest, MAX_AMOUNT)) || parts.reduce((a, [, c]) => a + (c as number), 0) !== m.amountCents) bad('shares');
    if (m.kind === 'correction' && parts.every(([, c]) => c === 0)) bad('shares'); // it corrects nothing
    // The day of the purchase (optional): the balance shows it, and the member who did not pay counts their share on it.
    if (m.kind === 'correction' ? !validDay(m.since, today) : !nullOr(m.since, (x) => validDay(x, today))) bad('since');
    Object.assign(out, { shares, purchaseShareId: m.purchaseShareId, since: m.since ?? null, categoryKey: m.categoryKey ?? null });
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
    if (r.k === 'commitment' || r.a == null) return false;
    return ((await db.select({ p: purchases.private }).from(purchases).where(eq(purchases.id, r.a)))[0]?.p ?? 0) === 1;
  },
  async apply(db: Db, shareId, f, ctx) {
    let localId = await localIdOf(db, 'split', shareId);
    const have = localId != null ? (await db.select().from(shareSplits).where(eq(shareSplits.id, localId)))[0] : undefined;
    const v = validatedSplit({ ...(have ? viewOf(have) : {}), ...onlyShareable('split', f) }, await knownMemberIds(db), amsterdamDay(ctx.now));
    // Only the payer writes a split (the owner marks it shared, edits it, stops it): a new one is made by its payer, an edit comes from the payer and never changes it.
    const by = ctx.changedBy;
    if (have ? v.payerId !== have.payerId || !!by?.some((m) => m !== have.payerId) : ctx.createdBy !== v.payerId || !!by?.some((m) => m !== v.payerId)) throw new Error('split: author');
    const set = {
      kind: v.kind, label: v.label, amountCents: v.amountCents, payerId: v.payerId, mode: v.mode, percentsJson: v.percents ? JSON.stringify(v.percents) : null,
      sharesJson: v.shares ? JSON.stringify(v.shares) : null, purchaseShareId: v.purchaseShareId, since: v.since, until: v.until, cadence: v.cadence, dueDay: v.dueDay, dueMonth: v.dueMonth,
      categoryKey: v.categoryKey, updatedAt: ctx.now.toISOString(),
    };
    if (have) await db.update(shareSplits).set(set).where(eq(shareSplits.id, have.id));
    else {
      const counted = await countedOn(db, v.since ?? amsterdamDay(ctx.now), ctx.now); // arrived after its period closed: it counts today, of a fixed cost the bills of closed periods (sharing/yourShare.ts)
      localId = (await db.insert(shareSplits).values({ ...set, shareId, attachedId: null, countedOn: counted }).returning({ id: shareSplits.id }))[0].id;
      await bindLink(db, 'split', localId, shareId); // a tombstone of an earlier delete gives way
    }
    return { localId: have?.id ?? localId!, area: 'plan' };
  },
  async remove(db, localId, ctx) {
    const row = (await db.select({ payerId: shareSplits.payerId }).from(shareSplits).where(eq(shareSplits.id, localId)))[0];
    if (row && ctx.changedBy?.some((m) => m !== row.payerId)) throw new Error('split: author');
    await db.delete(shareSplits).where(eq(shareSplits.id, localId));
    return { area: 'plan' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: shareSplits.id }).from(shareSplits).where(eq(shareSplits.private, 0))) yield r.id;
  },
};
