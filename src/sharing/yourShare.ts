import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cycleForDay, type Cycle } from '@/engine/cycle';
import { dueDate, type CommitmentRow } from '@/engine/budget';
import { behind, renormalise, shareOf, type SplitMode } from '@/engine/split';
import { amsterdamDay } from '@/lib/dateMath';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';

// Household sharing S2 (rulings 9 and 10): a shared fixed cost counts as this member's share wherever the engine reads fixed costs.
// The owner's own commitment keeps its identity and its amount becomes the share; a member without that commitment gets a synthetic
// line with a negative id. Pure and clock-free (a list reads `today`, passed in or taken from the clock), no db except loadSplitLines.

export interface SplitLine {
  shareId: string; payerId: string; label: string; amountCents: number; since: string; until?: string | null; mode: SplitMode; percents?: Record<string, number>;
  cadence: string; dueDay: number | null; dueMonth: number | null; categoryKey: string; attachedId: number | null;
  reserveSince?: string; // the day from which your share of it is set aside (parseSplitData)
  late?: LateBills; // of what another member pays (parseSplitData)
}
/**
 * The bills of a shared cost that fell due in periods which were closed when this phone heard of it (repos/countedOn.ts): those due from `from` on and before `before` count on the
 * day `on` in what counts for me, so that a closed period stays as it was seen and no bill is lost (I-2). The balance has every bill on its own day.
 */
export interface LateBills { on: string; from: string; before: string }
const isLate = (l: SplitLine, due: string): boolean => !!l.late && due >= l.late.from && due < l.late.before;
/** The day a bill counts for me. */
export const countsOn = (l: SplitLine, due: string): string => (isLate(l, due) ? l.late!.on : due);
/** The late bills of `line`, each with everybody's part. */
export const lateBills = (line: SplitLine, members: readonly SplitMember[], me: string): Occurrence[] => (line.late
  ? occurrencesOf([{ ...line, late: undefined }], members, me, line.late.before, { start: line.since > line.late.from ? line.since : line.late.from, end: line.late.before }).filter((o) => isLate(line, o.due)).map((o) => ({ ...o, line })) : []);
/** removedAt: when the member left the household (an ISO instant); a split they pay ends that day. */
/** joinedAt: when the member joined (an ISO instant, the same on every phone); omitted: always a member. */
export interface SplitMember { id: string; splitIncomeCents: number | null; removedAt?: string | null; joinedAt?: string | null }
/** The commitment row a line stands for when the reader has no commitment of its own (the one place this mapping is written). */
export const standIn = (l: SplitLine, id: number = l.attachedId ?? 0): CommitmentRow =>
  ({ id, label: l.label, amountCents: l.amountCents, cadence: l.cadence as CommitmentRow['cadence'], dueDay: l.dueDay, dueMonth: l.dueMonth, categoryKey: l.categoryKey, ...(l.reserveSince && { reserveSince: l.reserveSince }) });
/** "52 / 48": each member's whole percent of `total`, in `order`. */
export const ratioOf = (shares: Readonly<Record<string, number>>, order: readonly string[], total: number): string =>
  order.map((id) => Math.round((100 * (shares[id] ?? 0)) / (total || 1))).join(' / ');
export interface Settle { fromId: string; toId: string; amountCents: number; day: string }
/** due: the occurrence's day inside the cycle (null with no cycle). */
export interface Labelled { shareId: string; commitmentId: number; yourShareCents: number; fullCents: number; fellBack: boolean; shares: Record<string, number>; due: string | null }

/** What settled from `me` to each payer inside the cycle (a settle's day is its own, so a cycle counts the ones dated in it). */
export function settledToPayer(settles: readonly Settle[], me: string, cycle: Pick<Cycle, 'start' | 'end'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of settles) if (s.fromId === me && s.day >= cycle.start && s.day <= cycle.end) out[s.toId] = (out[s.toId] ?? 0) + s.amountCents;
  return out;
}

/** The day a split stops applying: sharing stopped (`until`) or its payer was removed, whichever is first; null while it runs. */
export function splitEnd(payerRemovedAt: string | null | undefined, until: string | null | undefined): string | null {
  const left = payerRemovedAt ? amsterdamDay(new Date(payerRemovedAt)) : null;
  return left && until ? (left < until ? left : until) : left ?? until ?? null;
}

const fnv = (s: string): number => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return h >>> 0; };

/**
 * The id of a member's synthetic line: minus a 31-bit hash of the split's share_id, so it survives other splits coming and going (React keys,
 * /plan/fixed/<id>). On a clash the next free negative is taken, in the lines' order (local id order), so every phone-run agrees.
 */
export function syntheticIds(shareIds: readonly string[], hash: (s: string) => number = fnv): Map<string, number> {
  const used = new Set<number>();
  const out = new Map<string, number>();
  for (const sid of shareIds) {
    let id = -((hash(sid) & 0x7fffffff) || 1);
    while (used.has(id)) id = id <= -0x7fffffff ? -1 : id - 1;
    used.add(id);
    out.set(sid, id);
  }
  return out;
}

/**
 * `cycle` null (a list, no cycle): the live lines apply. With a cycle a line applies only to an occurrence inside its window [since, until),
 * so a closed cycle keeps its figures; a cost may have several windows (one row each) and each occurrence takes the one that covers it. A synthetic id comes from the line's share_id (syntheticIds).
 * A quarterly or yearly line also applies in a cycle without its due date, so your share of its reserve is set aside in every period: the window in force
 * on the cycle's last day, so two windows of one cost never both do. It is not an occurrence: not in `labelled` (the balance), not paid by a settle-up.
 * A split whose payer has left ends the day they were removed: later occurrences (and a list) no longer have it. A line that cannot be applied
 * (an unknown payer, an invalid custom split) is skipped and logged, never its contents.
 * What another member pays and this phone heard of late (LateBills) has its bills of closed periods in the cycle of the day it was heard of: beside the bill of that cycle, as something
 * that was paid (`othersCents`), so nothing of it is still to come.
 */
export function applyShares(
  commitments: CommitmentRow[], lines: readonly SplitLine[], members: readonly SplitMember[], me: string, cycle: Cycle | null,
  settlesToPayerCents: Readonly<Record<string, number>>,
  today: string = amsterdamDay(getClock()()),
): { commitments: CommitmentRow[]; paidSyntheticIds: number[]; labelled: Labelled[] } {
  const active = members.filter((m) => !m.removedAt);
  const span = new Map(members.map((m) => [m.id, { from: m.joinedAt ? amsterdamDay(new Date(m.joinedAt)) : '', to: m.removedAt ? amsterdamDay(new Date(m.removedAt)) : '9999-12-31' }]));
  const presentOn = (m: SplitMember, day: string) => { const w = span.get(m.id)!; return w.from <= day && day < w.to; };
  const sid = syntheticIds(lines.map((l) => l.shareId));
  const incomes = Object.fromEntries(members.map((m) => [m.id, m.splitIncomeCents]));
  const byId = new Map(commitments.map((c) => [c.id, c]));
  const pool = { ...settlesToPayerCents };
  const out = new Map<number, CommitmentRow>();
  const labelled: Labelled[] = [];
  const synthetic: { row: CommitmentRow; due: string; payerId: string }[] = [];
  const spreadRows: CommitmentRow[] = [];

  for (const line of lines) {
    const source = line.attachedId != null ? byId.get(line.attachedId) : undefined;
    if (line.attachedId != null && !source) continue; // the commitment is inactive or gone
    const row: CommitmentRow = source ?? standIn(line, sid.get(line.shareId)!);
    const payer = members.find((m) => m.id === line.payerId);
    if (!payer) { log.warn('share: split skipped', { reason: 'unknown payer' }); continue; }
    // Sharing ends on `until` (stopped) or the day the payer was removed, whichever is first: the same rule, occurrence by occurrence.
    const end = splitEnd(payer.removedAt, line.until);
    if (end && !cycle && end <= today) continue; // a list shows the cost as it is now: whole once sharing has ended
    // The occurrence is the window's own (its cadence and due day), so a commitment edited later does not move an older window's dates.
    // The contract dates stay out of it: a cost past its contract that is still debited is still shared.
    const due = cycle ? dueDate({ ...row, cadence: line.cadence as CommitmentRow['cadence'], dueDay: line.dueDay, dueMonth: line.dueMonth, startDate: null, endDate: null }, cycle) : '';
    const unheard = !!cycle && !!line.late && cycle.start >= line.late.from && cycle.end < line.late.on; // a closed cycle that did not know of it
    const spread = !!cycle && due == null && line.cadence !== 'monthly' && line.since <= cycle.end && (end == null || end > cycle.end) && !unheard;
    if (cycle && !spread && (due == null || due < line.since || (end != null && due >= end) || isLate(line, due))) continue;
    let r;
    // Each occurrence is shared by the members who were in the household on its due day (a spread one: on the cycle's last day; a list: those in it now); the payer always is one.
    const ids = (cycle ? members.filter((m) => presentOn(m, due ?? cycle.end) || m.id === line.payerId) : active).map((m) => m.id);
    try { r = shareOf(line.amountCents, { mode: line.mode, percents: line.percents && renormalise(line.percents, ids) }, ids, incomes, line.payerId); } catch { log.warn('share: split skipped', { reason: 'invalid split' }); continue; }
    const mine = r.shares.get(me) ?? 0;
    if (!spread) labelled.push({ shareId: line.shareId, commitmentId: row.id, yourShareCents: mine, fullCents: line.amountCents, fellBack: r.fellBack, shares: Object.fromEntries(r.shares), due: due || null });
    // The window's amount is per its own frequency, so a window from before a change of frequency keeps that and its date. Only then: a split's month can be
    // empty where the cost has one. The owner's own reserve is what the whole cost sets aside each period: your part of it is your part of the amount.
    const { cadence, dueDay, dueMonth } = standIn(line);
    if (source) out.set(source.id, { ...source, amountCents: mine, ...(cadence !== source.cadence && { cadence, dueDay, dueMonth }), ...(source.reserveCents != null && line.amountCents > 0 && { reserveCents: Math.round((source.reserveCents * mine) / line.amountCents) }) });
    else if (spread) spreadRows.push({ ...row, amountCents: mine });
    else synthetic.push({ row: { ...row, amountCents: mine }, due: due ?? '', payerId: line.payerId });
  }

  const paidSyntheticIds: number[] = [];
  for (const s of synthetic.sort((a, b) => a.due.localeCompare(b.due))) {
    const left = pool[s.payerId] ?? 0;
    if (s.payerId === me) paidSyntheticIds.push(s.row.id);
    else if (left >= s.row.amountCents) { paidSyntheticIds.push(s.row.id); pool[s.payerId] = left - s.row.amountCents; }
  }
  const theirs = [...synthetic.map((s) => s.row), ...spreadRows];
  for (const line of cycle ? lines.filter((l) => l.late && l.attachedId == null && l.late.on >= cycle.start && l.late.on <= cycle.end) : []) {
    const cents = lateBills(line, members, me).reduce((a, o) => a + (o.shares[me] ?? 0), 0);
    if (!cents) continue;
    const id = sid.get(line.shareId)!, row = theirs.find((r) => r.id === id);
    // Without a bill of its own in this cycle a line that never falls due: only what was paid counts.
    if (row) row.othersCents = -cents;
    else theirs.push({ id, label: line.label, amountCents: 0, cadence: 'monthly', dueDay: null, dueMonth: null, categoryKey: line.categoryKey, endDate: '2000-01-01', othersCents: -cents });
  }
  return { commitments: [...commitments.map((c) => out.get(c.id) ?? c), ...theirs], paidSyntheticIds, labelled };
}

const MAX_MONTHS = 120; // ten years back: a longer history is not read (and a peer cannot make the read spin, SEC3)
/** A bill of a shared cost that is behind us: the window it fell in, its whole amount and each member's part. */
export interface Occurrence { line: SplitLine; due: string; amountCents: number; shares: Record<string, number> }

/**
 * Every occurrence of the shared fixed costs that is behind us (due before `today`), month by month through applyShares (its windows, cadences, payer-left rule and
 * shares): what the balance is made of, and what Money takes off the debits. Each on its own day, also one that this phone heard of late (countsOn). `span`: only the months these
 * days fall in.
 */
export function occurrencesOf(lines: readonly SplitLine[], members: readonly SplitMember[], me: string, today: string, span?: { start: string; end: string }): Occurrence[] {
  if (!lines.length) return [];
  const onTime = lines.some((l) => l.late) ? lines.map((l) => ({ ...l, late: undefined })) : lines;
  const stand = lines.flatMap((l) => (l.attachedId == null ? [] : [standIn(l)]));
  const byId = new Map(lines.map((l) => [l.shareId, l]));
  const month = (day: string): number => { const [y, m] = day.split('-').map(Number); return y * 12 + m - 1; };
  const first = month(lines.reduce((a, l) => (l.since < a ? l.since : a), lines[0].since)), last = month(today);
  const out: Occurrence[] = [];
  for (let k = Math.max(first, last - (MAX_MONTHS - 1), span ? month(span.start) : 0); k <= Math.min(last, span ? month(span.end) : last); k++) {
    const y = Math.floor(k / 12), m = (k % 12) + 1, start = `${y}-${String(m).padStart(2, '0')}-01`;
    const end = `${start.slice(0, 8)}${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
    const cycle = { start, end: end < today ? end : today } as Cycle; // an occurrence counts once it is due, today included
    for (const l of applyShares(stand, onTime, members, me, cycle, {}, today).labelled) if (behind(l.due!, today)) out.push({ line: byId.get(l.shareId)!, due: l.due!, amountCents: l.fullCents, shares: l.shares });
  }
  return out;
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
    'reserveSince', (select json_extract(value, '$') from settings where key = 'reserve.since'), 'payday', (select json_extract(value, '$') from settings where key = 'payday'),
    'lines', (select json_group_array(json_object('shareId', share_id, 'payerId', payer_id, 'label', label, 'amountCents', amount_cents, 'since', since, 'until', until, 'mode', mode, 'percents', percents_json,
      'cadence', cadence, 'dueDay', due_day, 'dueMonth', due_month, 'categoryKey', category_key, 'attachedId', attached_id, 'countedOn', counted_on, 'updatedAt', updated_at)) from (select * from share_splits where kind = 'commitment' order by id)),
    'members', (select json_group_array(json_object('id', id, 'name', name, 'color', color, 'splitIncomeCents', split_income_cents, 'removedAt', removed_at, 'joinedAt', joined_at)) from share_members),
    'settles', (select coalesce(json_group_array(json_object('fromId', from_id, 'toId', to_id, 'amountCents', amount_cents, 'day', day)), json('[]')) from share_settlements)) end)`;

export function parseSplitData(json: unknown): SplitData | null {
  if (typeof json !== 'string') return null;
  type Raw = Omit<SplitLine, 'percents'> & { percents: string | null; countedOn: string | null; updatedAt: string | null };
  const d = JSON.parse(json) as { me: string | null; reserveSince: string | null; payday: number | null; lines: Raw[] | string; members: SplitData['members'] | string; settles: Settle[] | string };
  if (!d.me) return null;
  // An older SQLite drops the JSON subtype through a subquery, so a nested array can arrive as its text.
  const arr = <T,>(v: T[] | string): T[] => (typeof v === 'string' ? (JSON.parse(v) as T[]) : v);
  const raw = arr(d.lines).filter((l) => l.shareId && l.since && l.cadence && l.categoryKey);
  if (!raw.length) return null;
  const late = lateOf(raw, d.payday);
  const lines = raw.map(({ countedOn: _c, updatedAt: _u, ...l }): SplitLine => ({ ...l, percents: l.percents ? (JSON.parse(l.percents) as Record<string, number>) : undefined, ...(late.has(l.shareId) && { late: late.get(l.shareId) }) }));
  const members = arr(d.members);
  // Set aside from the last of three days on: shared, or heard of (an edit ends one line and starts the next that day, and the reserve goes on), you joined, the app began to set aside.
  const first = (l: SplitLine): string => {
    if (l.late) return l.late.on;
    const before = lines.find((x) => x.shareId !== l.shareId && x.until === l.since && x.since < l.since && x.label === l.label && x.payerId === l.payerId);
    return before ? first(before) : l.since;
  };
  const joinedAt = members.find((m) => m.id === d.me)?.joinedAt;
  const from = [d.reserveSince ?? '', joinedAt ? amsterdamDay(new Date(joinedAt)) : ''];
  return { lines: lines.map((l) => (l.cadence === 'monthly' ? l : { ...l, reserveSince: [first(l), ...from].sort().at(-1) })), members, me: d.me, settles: arr(d.settles) };
}

/**
 * Which bills of the lines were heard of late (`countedOn`), by share id. The same cost can have been shared here before: she changed its amount, or it ended and is shared again. Then this
 * phone counted its bills until the period in which it heard of that end, and only the later ones are late. A change that comes in one file with the end it follows makes none late.
 */
export function lateOf(lines: readonly { shareId: string; payerId: string; label: string; since: string; until?: string | null; countedOn: string | null; updatedAt: string | null }[], payday: number | null): Map<string, LateBills> {
  type Line = (typeof lines)[number];
  const startOf = (day: string) => cycleForDay(payday, day).start;
  const from = (l: Line): string => {
    const before = lines.filter((x) => x.payerId === l.payerId && x.label === l.label && x.since < l.since && x.until && x.until <= l.since).sort((a, b) => b.since.localeCompare(a.since))[0];
    if (!before?.updatedAt) return '';
    const heard = startOf(amsterdamDay(new Date(before.updatedAt)));
    return before.countedOn && startOf(before.countedOn) === heard ? from(before) : heard; // its own bills were late in that same period
  };
  return new Map(lines.flatMap((l): [string, LateBills][] => {
    if (!l.countedOn) return [];
    const late = { on: l.countedOn, from: from(l), before: startOf(l.countedOn) };
    return late.from < late.before ? [[l.shareId, late]] : [];
  }));
}

/** The same, read on its own: one statement. */
export async function loadSplitLines(db: Db): Promise<SplitData | null> {
  return parseSplitData(((await db.values(sql`select ${SPLIT_JSON}`)) as unknown as unknown[][])[0]?.[0]);
}

export interface ShareInfo { shareId: string; yourShareCents: number; fullCents: number; fellBack: boolean; payerId: string; mode: SplitMode; since: string; percents?: Record<string, number>; others: { id: string; name: string; color: string }[]; ratio: string }

/** What a row shows about its share: the others, the ratio ("52 / 48": me first, then the others in roster order). Keyed by the row's commitment id (negative for a member's synthetic line). */
export function shareInfos(data: SplitData): Map<number, ShareInfo> {
  // Stand-ins for the owner's own commitments, so every line is labelled whatever the reader's rows are.
  const stand = data.lines.flatMap((l) => (l.attachedId == null ? [] : [standIn(l)]));
  const a = applyShares(stand, data.lines, data.members, data.me, null, {});
  const out = new Map<number, ShareInfo>();
  const here = data.members.filter((m) => !m.removedAt);
  const order = [data.me, ...here.map((m) => m.id).filter((id) => id !== data.me)];
  for (const l of a.labelled) {
    const line = data.lines.find((x) => x.shareId === l.shareId)!;
    out.set(l.commitmentId, {
      shareId: l.shareId, yourShareCents: l.yourShareCents, fullCents: l.fullCents, fellBack: l.fellBack, payerId: line.payerId, mode: line.mode, since: line.since, ...(line.percents && { percents: line.percents }),
      others: here.filter((m) => m.id !== data.me), ratio: ratioOf(l.shares, order, l.fullCents),
    });
  }
  return out;
}
