import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import type { Cycle } from '@/engine/cycle';
import { dueDate, type CommitmentRow } from '@/engine/budget';
import { shareOf, type SplitMode } from '@/engine/split';

// Household sharing S2 (rulings 9 and 10): a shared fixed cost counts as this member's share wherever the engine reads fixed costs.
// The owner's own commitment keeps its identity and its amount becomes the share; a member without that commitment gets a synthetic
// line with a negative id. Pure, no db, except loadSplitLines.

export interface SplitLine {
  shareId: string; payerId: string; label: string; amountCents: number; since: string; mode: SplitMode; percents?: Record<string, number>;
  cadence: string; dueDay: number | null; dueMonth: number | null; categoryKey: string; attachedId: number | null;
}
export interface SplitMember { id: string; splitIncomeCents: number | null }
export interface Settle { fromId: string; toId: string; amountCents: number; day: string }
export interface Labelled { shareId: string; commitmentId: number; yourShareCents: number; fullCents: number; fellBack: boolean; shares: Record<string, number> }

/** What settled from `me` to each payer inside the cycle (a settle's day is its own, so a cycle counts the ones dated in it). */
export function settledToPayer(settles: readonly Settle[], me: string, cycle: Pick<Cycle, 'start' | 'end'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of settles) if (s.fromId === me && s.day >= cycle.start && s.day <= cycle.end) out[s.toId] = (out[s.toId] ?? 0) + s.amountCents;
  return out;
}

/**
 * `cycle` null (a list, no cycle): every line applies. With a cycle a line applies only to an occurrence due on or after `since`,
 * so a closed cycle before it keeps its figures. A synthetic id is minus the line's position (1-based) among the lines.
 */
export function applyShares(
  commitments: CommitmentRow[], lines: readonly SplitLine[], members: readonly SplitMember[], me: string, cycle: Cycle | null,
  settlesToPayerCents: Readonly<Record<string, number>>,
): { commitments: CommitmentRow[]; paidSyntheticIds: number[]; labelled: Labelled[] } {
  const ids = members.map((m) => m.id);
  const incomes = Object.fromEntries(members.map((m) => [m.id, m.splitIncomeCents]));
  const byId = new Map(commitments.map((c) => [c.id, c]));
  const pool = { ...settlesToPayerCents };
  const out = new Map<number, CommitmentRow>();
  const labelled: Labelled[] = [];
  const synthetic: { row: CommitmentRow; due: string; payerId: string }[] = [];

  lines.forEach((line, i) => {
    const source = line.attachedId != null ? byId.get(line.attachedId) : undefined;
    if (line.attachedId != null && !source) return; // the commitment is inactive or gone
    const row: CommitmentRow = source ?? { id: -(i + 1), label: line.label, amountCents: line.amountCents, cadence: line.cadence as CommitmentRow['cadence'], dueDay: line.dueDay, dueMonth: line.dueMonth, categoryKey: line.categoryKey };
    const due = cycle ? dueDate(row, cycle) : '';
    if (cycle && (due == null || due < line.since)) return;
    let r;
    try { r = shareOf(line.amountCents, { mode: line.mode, percents: line.percents }, ids, incomes, line.payerId); } catch { return; } // a payer who left, a bad custom split
    const mine = r.shares.get(me) ?? 0;
    labelled.push({ shareId: line.shareId, commitmentId: row.id, yourShareCents: mine, fullCents: line.amountCents, fellBack: r.fellBack, shares: Object.fromEntries(r.shares) });
    if (source) out.set(source.id, { ...source, amountCents: mine });
    else synthetic.push({ row: { ...row, amountCents: mine }, due: due ?? '', payerId: line.payerId });
  });

  const paidSyntheticIds: number[] = [];
  for (const s of synthetic.sort((a, b) => a.due.localeCompare(b.due))) {
    const left = pool[s.payerId] ?? 0;
    if (s.payerId === me) paidSyntheticIds.push(s.row.id);
    else if (left >= s.row.amountCents) { paidSyntheticIds.push(s.row.id); pool[s.payerId] = left - s.row.amountCents; }
  }
  return { commitments: [...commitments.map((c) => out.get(c.id) ?? c), ...synthetic.map((s) => s.row)], paidSyntheticIds, labelled };
}

export interface SplitData {
  lines: SplitLine[]; members: (SplitMember & { name: string; color: string })[]; me: string; settles: Settle[];
}

/**
 * The commitment splits and what they need as one JSON value (null when there is none): a scalar column that rides on a statement a reader
 * already runs (ruling 12), so a phone with no split runs exactly its old statements and one with splits runs none more.
 */
export const SPLIT_JSON = sql`(select case when exists (select 1 from share_splits where kind = 'commitment') then json_object(
    'me', (select my_member_id from share_household limit 1),
    'lines', (select json_group_array(json_object('shareId', share_id, 'payerId', payer_id, 'label', label, 'amountCents', amount_cents, 'since', since, 'mode', mode, 'percents', percents_json,
      'cadence', cadence, 'dueDay', due_day, 'dueMonth', due_month, 'categoryKey', category_key, 'attachedId', attached_id)) from (select * from share_splits where kind = 'commitment' order by id)),
    'members', (select json_group_array(json_object('id', id, 'name', name, 'color', color, 'splitIncomeCents', split_income_cents)) from share_members where removed_at is null),
    'settles', (select coalesce(json_group_array(json_object('fromId', from_id, 'toId', to_id, 'amountCents', amount_cents, 'day', day)), json('[]')) from share_settlements)) end)`;

export function parseSplitData(json: unknown): SplitData | null {
  if (typeof json !== 'string') return null;
  type Raw = Omit<SplitLine, 'percents'> & { percents: string | null };
  const d = JSON.parse(json) as { me: string | null; lines: Raw[] | string; members: SplitData['members'] | string; settles: Settle[] | string };
  if (!d.me) return null;
  // An older SQLite drops the JSON subtype through a subquery, so a nested array can arrive as its text.
  const arr = <T,>(v: T[] | string): T[] => (typeof v === 'string' ? (JSON.parse(v) as T[]) : v);
  const lines = arr(d.lines).flatMap((l): SplitLine[] => l.shareId && l.since && l.cadence && l.categoryKey
    ? [{ ...l, percents: l.percents ? (JSON.parse(l.percents) as Record<string, number>) : undefined }] : []);
  return lines.length ? { lines, members: arr(d.members), me: d.me, settles: arr(d.settles) } : null;
}

/** The same, read on its own: one statement. */
export async function loadSplitLines(db: Db): Promise<SplitData | null> {
  return parseSplitData(((await db.values(sql`select ${SPLIT_JSON}`)) as unknown as unknown[][])[0]?.[0]);
}

export interface ShareInfo { shareId: string; yourShareCents: number; fullCents: number; fellBack: boolean; payerId: string; mode: SplitMode; since: string; percents?: Record<string, number>; others: { id: string; name: string; color: string }[]; ratio: string }

/** What a row shows about its share: the others, the ratio ("52 / 48": me first, then the others in roster order). Keyed by the row's commitment id (negative for a member's synthetic line). */
export function shareInfos(data: SplitData): Map<number, ShareInfo> {
  // Stand-ins for the owner's own commitments, so every line is labelled whatever the reader's rows are.
  const stand: CommitmentRow[] = data.lines.flatMap((l) => l.attachedId == null ? [] : [{ id: l.attachedId, label: l.label, amountCents: l.amountCents, cadence: l.cadence as CommitmentRow['cadence'], dueDay: l.dueDay, dueMonth: l.dueMonth, categoryKey: l.categoryKey }]);
  const a = applyShares(stand, data.lines, data.members, data.me, null, {});
  const out = new Map<number, ShareInfo>();
  const order = [data.me, ...data.members.map((m) => m.id).filter((id) => id !== data.me)];
  for (const l of a.labelled) {
    const line = data.lines.find((x) => x.shareId === l.shareId)!;
    const total = l.fullCents || 1;
    out.set(l.commitmentId, {
      shareId: l.shareId, yourShareCents: l.yourShareCents, fullCents: l.fullCents, fellBack: l.fellBack, payerId: line.payerId, mode: line.mode, since: line.since, ...(line.percents && { percents: line.percents }),
      others: data.members.filter((m) => m.id !== data.me), ratio: order.map((id) => Math.round((100 * (l.shares[id] ?? 0)) / total)).join(' / '),
    });
  }
  return out;
}
