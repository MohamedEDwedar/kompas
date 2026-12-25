// Shared household costs: pure split and settle-up maths. Money is integer cents; shares always sum exactly.

export type SplitMode = 'equal' | 'income' | 'custom';
/** custom: member id -> whole or fractional percent, must sum to 100 */
export interface Split { mode: SplitMode; percents?: Readonly<Record<string, number>> }
/** fellBack: income mode used equal because an income was missing or zero */
export interface ShareResult { shares: Map<string, number>; fellBack: boolean }
export interface Entry { payerId: string; amountCents: number; shares: ReadonlyMap<string, number> }
/** fromId paid toId */
export interface Settlement { fromId: string; toId: string; amountCents: number }

/** The one rule for "an occurrence is behind us": it counts in the balance (and is history that is never rewritten) the day after it falls due. */
export const behind = (due: string, today: string): boolean => due < today;

const PCT_SCALE = 1_000_000; // percents become integer weights, so rounding is exact
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Largest remainder: floor each exact share, hand the leftover cents to the biggest remainders (payer first, then id). */
function apportion(amount: number, ids: readonly string[], weights: readonly number[], payerId: string): Map<string, number> {
  const total = weights.reduce((a, b) => a + b, 0);
  const amt = BigInt(amount);
  const rows = ids.map((id, i) => {
    const num = amt * BigInt(weights[i]);
    return { id, floor: num / BigInt(total), rem: num % BigInt(total) };
  });
  let left = amount - rows.reduce((a, r) => a + Number(r.floor), 0);
  const order = [...rows].sort((x, y) =>
    x.rem === y.rem ? (x.id === payerId ? -1 : y.id === payerId ? 1 : cmp(x.id, y.id)) : x.rem > y.rem ? -1 : 1);
  const out = new Map(rows.map((r) => [r.id, Number(r.floor)]));
  for (const r of order) {
    if (left-- <= 0) break;
    out.set(r.id, out.get(r.id)! + 1);
  }
  return out;
}

export function shareOf(
  amountCents: number,
  split: Split,
  memberIds: readonly string[],
  incomes: Readonly<Record<string, number | null>>,
  payerId: string,
): ShareResult {
  if (!memberIds.includes(payerId)) throw new Error(`shareOf: payer ${payerId} is not a member`);
  const equal = () => memberIds.map(() => 1);
  let weights = equal();
  let fellBack = false;
  if (split.mode === 'income') {
    const inc = memberIds.map((id) => incomes[id]);
    if (inc.every((v) => typeof v === 'number' && v > 0)) weights = inc as number[];
    else fellBack = true;
  } else if (split.mode === 'custom') {
    if (validateSplit(split, memberIds) !== 'ok') throw new Error('shareOf: invalid custom split');
    weights = memberIds.map((id) => Math.round((split.percents![id] ?? 0) * PCT_SCALE));
  }
  return { shares: apportion(amountCents, memberIds, weights, payerId), fellBack };
}

export function validateSplit(split: Split, memberIds: readonly string[]): 'ok' | 'percents-not-100' | 'percents-invalid' | 'unknown-member' | 'no-members' {
  if (memberIds.length === 0) return 'no-members';
  if (split.mode !== 'custom') return 'ok';
  const p = split.percents ?? {};
  if (Object.keys(p).some((id) => !memberIds.includes(id))) return 'unknown-member';
  if (Object.values(p).some((x) => !Number.isFinite(x) || x < 0)) return 'percents-invalid';
  const total = Object.values(p).reduce((a, b) => a + Math.round(b * PCT_SCALE), 0);
  return total === 100 * PCT_SCALE ? 'ok' : 'percents-not-100';
}

/** Positive: the others owe this member. Always sums to 0. */
export function balances(entries: readonly Entry[], settlements: readonly Settlement[]): Map<string, number> {
  const out = new Map<string, number>();
  const add = (id: string, c: number) => out.set(id, (out.get(id) ?? 0) + c);
  for (const e of entries) {
    add(e.payerId, e.amountCents);
    for (const [id, s] of e.shares) add(id, -s);
  }
  for (const s of settlements) {
    add(s.fromId, s.amountCents);
    add(s.toId, -s.amountCents);
  }
  return out;
}

/** Pairwise from my side by greedy netting of the group balances: positive = they owe me. */
export function owes(bal: ReadonlyMap<string, number>, me: string): { memberId: string; cents: number }[] {
  const by = (sign: 1 | -1) =>
    [...bal].filter(([, v]) => v * sign > 0).map(([id, v]) => ({ id, left: v * sign }))
      .sort((a, b) => b.left - a.left || cmp(a.id, b.id));
  const creditors = by(1);
  const debtors = by(-1);
  const out: { memberId: string; cents: number }[] = [];
  let i = 0, j = 0;
  while (i < creditors.length && j < debtors.length) {
    const c = creditors[i], d = debtors[j];
    const t = Math.min(c.left, d.left);
    if (c.id === me) out.push({ memberId: d.id, cents: t });
    else if (d.id === me) out.push({ memberId: c.id, cents: -t });
    c.left -= t; d.left -= t;
    if (c.left === 0) i++;
    if (d.left === 0) j++;
  }
  return out;
}

/**
 * A custom split over the members who are still there: the percents of those who are gone drop out and the rest scale up to 100 by largest
 * remainder (in 1e-6 percent units, so it stays exact). Nobody left with a percent: equal among `ids`. Unchanged when every holder is in `ids`.
 */
export function renormalise(percents: Readonly<Record<string, number>>, ids: readonly string[]): Record<string, number> {
  if (Object.keys(percents).every((id) => ids.includes(id))) return { ...percents };
  const w = ids.map((id) => Math.round((percents[id] ?? 0) * PCT_SCALE));
  const total = w.reduce((a, b) => a + b, 0);
  const target = 100 * PCT_SCALE;
  if (!total) { const eq = apportion(target, ids, ids.map(() => 1), ids[0]); return Object.fromEntries(ids.map((id) => [id, eq.get(id)! / PCT_SCALE])); }
  const units = apportion(target, ids, w, ids[0]);
  return Object.fromEntries(ids.map((id) => [id, units.get(id)! / PCT_SCALE]));
}

/** A purchase's split as it stands: what was shared and each member's part of it (they add up). */
export interface SplitSum { amountCents: number; shares: Record<string, number> }

/** The split and the corrections made to it since, added up. */
export function sumSplits(rows: readonly SplitSum[]): SplitSum {
  const shares: Record<string, number> = {};
  for (const r of rows) for (const [id, c] of Object.entries(r.shares)) shares[id] = (shares[id] ?? 0) + c;
  return { amountCents: rows.reduce((a, r) => a + r.amountCents, 0), shares };
}

/** `amountCents` over the members in the ratio of what each has in `shares` now, to the cent. All of it: exactly those shares. */
export const inRatio = (amountCents: number, shares: Readonly<Record<string, number>>, payerId: string): Record<string, number> => {
  const ids = Object.keys(shares).filter((id) => shares[id] > 0);
  return Object.fromEntries(apportion(amountCents, ids, ids.map((id) => shares[id]), payerId));
};

/** The parts as they count: what was given to a member who had left before that day falls back to the payer. */
export function sharesOfPresent(shares: Readonly<Record<string, number>>, payerId: string, gone: (id: string) => boolean): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, c] of Object.entries(shares)) {
    const to = id !== payerId && gone(id) ? payerId : id;
    out[to] = (out[to] ?? 0) + c;
  }
  return out;
}

/** What the others have of it: at zero nobody shares it with the payer. */
export const othersPart = (shares: Readonly<Record<string, number>>, payerId: string): number => Object.entries(shares).reduce((a, [id, c]) => (id === payerId ? a : a + c), 0);
