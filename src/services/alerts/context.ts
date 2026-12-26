import { and, eq, gt, gte, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { commitments, goals, transactions } from '@/data/schema';
import { listLiabilities } from '@/data/repos/liabilities';
import { listSourceRows } from '@/data/repos/receiptSources';
import { sourceById } from '@/integrations/receipts/registry';
import { getSettings } from '@/data/repos/today';
import { listSalaryDates, loadCycleInputs, savingsMoved } from '@/data/repos/engineInputs';
import { loadReceived } from '@/data/repos/payments';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { listConnections, oldestBankSync } from '@/data/repos/bankConnections';
import { listClosedCycles } from '@/data/repos/cycles';
import { listWishlist } from '@/data/repos/wishlist';
import { cycleLeaks, RECEIPT_KINDS_LEAK } from '@/data/repos/leaks';
import { cycleFor, cycleForDay } from '@/engine/cycle';
import { commitmentRisks, cycleQuantities, projection, type CommitmentRow } from '@/engine/budget';
import { EARLY_DAYS, lateIncomeCents, savingDays } from '@/engine/incomeDay';
import { occurrenceFrom } from '@/engine/occurrence';
import { debitPays, nextInstalmentDay, paidWindowDays } from '@/engine/paidWindow';
import { addDays, consentDay, daysBetween } from '@/lib/dateMath';
import { DEFAULT_NOTICE_DAYS, healthInsuranceEnd, notesOf } from '@/engine/fixedContract';
import { amsterdamDay } from '@/lib/dates';
import { splitEnd } from '@/sharing/yourShare';
import { chunks } from '@/lib/chunk';
import type { AlertContext } from './types';
import { median } from '@/lib/stats';
import { MAX_TIMES, riseWindow, type LinkedDebit, type RecordedCost } from './priceRise';

export const MISSING_AFTER_DAYS = 5; // a fixed cost not seen five days after its due day is "missing" (C10 spec §9)
const medianOrNull = (xs: number[]) => (xs.length ? median(xs) : null);
const RISE_MAX_AGE_DAYS = 31; // a first import carries months of history: only a recent debit says the price rose
/** A linked debit booked on or after this day, however late, shows the cost is alive for the occurrence due on `due`. */
export const aliveSince = (due: string, cadence: CommitmentRow['cadence']) => addDays(due, -paidWindowDays(cadence));
/** From a fixed cost's detected_json: the last day of the period in which the bank's debit joined it, up to which nothing is asked about it; '' when it never was. */
type QuietUntil = (detectedJson: string | null) => string;

/**
 * The overdue occurrences the app can know are unpaid, in one statement. Only a cost the bank linker can recognise (its
 * own row with a bank's merchant key: not a hand-entered, converted or seeded one, nor a member's share line), from its start date to its end date,
 * that no other member pays on this phone (live as in yourShare.ts, on the due day), once bank data reaches past the
 * grace days: the newest booking, not the last sync, which can run while the bank fails; and not about the period in which the
 * bank's debit joined a cost that was in the plan without one (quietUntil). The amount is the full one.
 */
async function askable(db: Db, overdue: { id: number; label: string; expectedDate: string }[], quietUntil: QuietUntil): Promise<AlertContext['missingCommitments']> {
  if (!overdue.length) return [];
  const rows = await db.values<[number, number, string | null, string | null, string | null, string, string | null]>(sql`
    select c.id, c.amount_cents, c.start_date, c.end_date,
      (select booking_date from transactions where source <> 'manual' order by booking_date desc limit 1),
      (select json_group_array(json_object('since', s.since, 'until', s.until, 'removedAt', p.removed_at))
        from share_splits s join share_members p on p.id = s.payer_id
        where s.kind = 'commitment' and s.attached_id = c.id and s.payer_id <> (select my_member_id from share_household limit 1)
          and s.share_id is not null and s.since is not null and s.cadence is not null and s.category_key is not null), c.detected_json
    from commitments c
    where c.id in (${sql.join(overdue.map((o) => sql`${o.id}`), sql`, `)}) and c.merchant_key is not null and c.merchant_key not like 'provision:%' and c.merchant_key not like 'calendar:%'`);
  const known = new Map(rows.map(([id, amountCents, start, end, newest, others, detected]) => [id, { amountCents, start, end, newest, quiet: quietUntil(detected), others: JSON.parse(others) as { since: string; until: string | null; removedAt: string | null }[] }]));
  return overdue.flatMap((o) => {
    const c = known.get(o.id);
    const due = o.expectedDate;
    if (!c || !c.newest || c.newest < addDays(due, MISSING_AFTER_DAYS) || due <= c.quiet || (c.start && due < c.start) || (c.end && due > c.end)) return [];
    const paidByOther = c.others.some((s) => { const stop = splitEnd(s.removedAt, s.until); return s.since <= due && !(stop && due >= stop); });
    return paidByOther ? [] : [{ id: o.id, label: o.label, amountCents: c.amountCents, expectedDate: due }];
  });
}

/**
 * This sync's price rises, judged on the full recorded amount (never the owner's share): per fixed cost the newest of
 * the new, recent debits that can say so (riseWindow). One statement; a cost whose open invoice question asks about the same amount is left to that question.
 * That statement also gives the full amounts of every cost in `linkedIds`, for large_transaction.
 */
async function judgeNewDebits(db: Db, today: string, newTx: (typeof transactions.$inferSelect)[], debits: (LinkedDebit & { commitmentId: number })[], quietUntil: QuietUntil): Promise<{ priceRises: AlertContext['priceRises']; beyondCost: Set<number> }> {
  const fresh = new Set(newTx.map((t) => t.id));
  const linkedDebits = newTx.filter((t) => t.commitmentId != null && t.amountCents < 0);
  const recent = debits.filter((x) => fresh.has(x.id) && daysBetween(x.d, today) <= RISE_MAX_AGE_DAYS)
    .sort((a, b) => b.d.localeCompare(a.d) || b.id - a.id); // newest first
  const ids = [...new Set(linkedDebits.map((t) => t.commitmentId!))];
  if (!ids.length) return { priceRises: [], beyondCost: new Set() };
  const rows = await db.values<[number, string, number, RecordedCost['cadence'], number | null, number | null, string, string | null]>(sql`
    select c.id, c.label, c.amount_cents, c.cadence, c.due_day, c.due_month,
      (select json_group_array(json_extract(a.payload_json, '$.toCents')) from alerts a
        where a.acknowledged_at is null and a.kind = 'invoice_match_question' and json_extract(a.payload_json, '$.commitmentId') = c.id), c.detected_json
    from commitments c where c.active = 1 and c.id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
  const recorded = new Map(rows.map((r) => [r[0], r[2]]));
  const beyondCost = new Set(linkedDebits.filter((t) => { const full = recorded.get(t.commitmentId!) ?? 0; return full > 0 && -t.amountCents > full * MAX_TIMES; }).map((t) => t.id));
  const priceRises = rows.flatMap(([id, label, amountCents, cadence, dueDay, dueMonth, asked, detected]) => {
    const linked = debits.filter((x) => x.commitmentId === id);
    const quiet = notesOf(detected).guessed ? quietUntil(detected) : ''; // an amount the owner typed can have been passed by the price
    for (const debit of recent.filter((x) => x.commitmentId === id && x.d > quiet)) {
      const span = riseWindow({ id, label, amountCents, cadence, dueDay, dueMonth }, debit, linked);
      if (!span) continue;
      if ((JSON.parse(asked) as number[]).includes(debit.cents)) return [];
      return [{ commitmentId: id, label, fromCents: amountCents, toCents: debit.cents, transactionId: debit.id, ...span }];
    }
    return [];
  });
  return { priceRises, beyondCost };
}

/**
 * Everything the alert rules read (Phase 6a Task 1), computed once per sync from the repos and the Phase 3
 * engine. `newTransactionIds` are this sync's new rows (unusual / large transaction), `silentWishes` those that fit on no day that is known (services/wishes/reminders.ts). Sources no phase has
 * built yet stay empty: receipt sources (Phase 7).
 */
export async function buildAlertContext(db: Db, now: Date, extras: { newTransactionIds: number[]; silentWishes?: ReadonlySet<number> }): Promise<AlertContext> {
  const today = amsterdamDay(now);
  const settings = await getSettings(db, ['payday', 'lastSyncAt']);
  const payday = (settings.get('payday') as number | undefined) ?? null;
  const salaryDates = await listSalaryDates(db);
  const cycle = cycleFor(payday, now, salaryDates);
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  const balance = inputs.balanceNowCents;
  // With a salary that is late: the warnings come when it has not come after some days, as in Due (M-1).
  const counted = balance == null ? null : balance + lateIncomeCents(inputs.incomes, await loadReceived(db, today), today);
  const risk = new Map(counted == null ? [] : commitmentRisks(q, counted).reverse().map((r) => [r.id, r.shortCents])); // of two bills in one period the first
  // For alerts a fixed cost's date is its next occurrence on or after today, and it counts as paid when a linked
  // debit lies within the cost's window (paidWindow.ts) of an occurrence — not the cycle's own boundaries: the rent due on payday is often
  // debited the day before, in the previous cycle (DECISIONS ruling C).
  // Performance A: only the debits a rule can look at — near an occurrence from 31 days back on (the
  // missing check) — not every fixed-cost debit ever (a full scan of the table on every sync).
  // The price-rise check reads the same rows: of the oldest debit it judges, both ends of the longest window (60 days back).
  const debits = (await db.select({ id: transactions.id, commitmentId: transactions.commitmentId, d: transactions.bookingDate, amount: transactions.amountCents }).from(transactions)
    .where(and(gte(transactions.bookingDate, addDays(today, -(RISE_MAX_AGE_DAYS + 2 * paidWindowDays('yearly') + 1))), isNotNull(transactions.commitmentId), lt(transactions.amountCents, 0))))
    .map((x) => ({ id: x.id, commitmentId: x.commitmentId!, d: x.d, cents: -x.amount }));
  const paidNear = (c: CommitmentRow, d: string) => debits.some((x) => x.commitmentId === c.id && debitPays(x.d, d, c.cadence));
  // An estimate (a converted provision or a seeded yearly cost, until the bank shows it) is set aside for, never a bill to pay (Clarity C6, P-1).
  const bills = inputs.commitments.filter((c) => !c.estimate);
  const commitmentRows = bills.flatMap((c) => {
    const next = occurrenceFrom(c, today, 1);
    return next ? [{ id: c.id, label: c.label, amountCents: c.amountCents, dueDate: next, paidThisCycle: paidNear(c, next), riskShortCents: risk.get(c.id) ?? null }] : [];
  });
  const overdue = bills.flatMap((c) => {
    const last = occurrenceFrom(c, addDays(today, -1), -1);
    return last && daysBetween(last, today) >= MISSING_AFTER_DAYS && daysBetween(last, today) <= 31 && !debits.some((x) => x.commitmentId === c.id && x.d >= aliveSince(last, c.cadence)) ? [{ id: c.id, label: c.label, expectedDate: last }] : [];
  });
  const quietUntil: QuietUntil = (detected) => { const { joined } = notesOf(detected); return joined ? cycleForDay(payday, joined, salaryDates).end : ''; };
  const missingCommitments = await askable(db, overdue, quietUntil);

  const primary = inputs.incomes.find((i) => i.isPrimary) ?? null;
  // The main income's newest credit: the salary dates are its credits of the last 14 months, newest first (an older
  // one cannot be of this cycle). It may have come up to EARLY_DAYS before the cycle, as Due has it: before Christmas it comes early (C-13).
  const primaryCredit = primary && salaryDates.length ? { d: salaryDates[0] } : undefined;
  const salaryDate = primaryCredit && primaryCredit.d >= addDays(cycle.start, -EARLY_DAYS) && primaryCredit.d <= cycle.end ? primaryCredit.d : null;
  // Less than half of it is the salary too when it comes on payday or later: hours change, and a job starts or ends (K-12).
  const [less] = primary && payday != null && !salaryDate ? await db.select({ d: sql<string | null>`max(${transactions.bookingDate})` }).from(transactions)
    .where(and(eq(transactions.incomeSourceId, primary.id), gt(transactions.amountCents, 0), gte(transactions.bookingDate, cycle.start), lte(transactions.bookingDate, today))) : [];
  const receivedDate = salaryDate ?? less?.d ?? null;

  const [buffer] = await db.select().from(goals).where(and(eq(goals.isBuffer, 1), eq(goals.active, 1))).limit(1);

  const budgets = await listBudgetsWithSpend(db, cycle.start, cycle.end);
  const leakRows = await cycleLeaks(db, cycle);

  const txIds = extras.newTransactionIds;
  const newTx: (typeof transactions.$inferSelect)[] = [];
  for (const part of chunks(txIds)) newTx.push(...(await db.select().from(transactions).where(inArray(transactions.id, part))));
  // The merchant median feeds only `unusual_transaction`, which needs a debit past €50: read the history of those
  // merchants once (not one query per new row), and leave the median null for the rest.
  const BIG = -5000;
  const histKeys = [...new Set(newTx.filter((t) => t.merchantKey && t.amountCents < BIG).map((t) => t.merchantKey))];
  const history = new Map<string, { id: number; a: number }[]>();
  for (const part of chunks(histKeys)) {
    for (const h of await db.select({ id: transactions.id, k: transactions.merchantKey, a: transactions.amountCents }).from(transactions).where(and(inArray(transactions.merchantKey, part), lt(transactions.amountCents, 0)))) {
      (history.get(h.k) ?? history.set(h.k, []).get(h.k)!).push({ id: h.id, a: h.a });
    }
  }
  const { priceRises, beyondCost } = await judgeNewDebits(db, today, newTx, debits, quietUntil);
  const newTransactions = newTx.map((t) => ({
    id: t.id,
    label: t.displayName ?? t.counterpartyName ?? t.descriptionRaw,
    amountCents: t.amountCents,
    merchantMedianCents: t.amountCents < BIG ? medianOrNull((history.get(t.merchantKey) ?? []).filter((h) => h.id !== t.id).map((h) => -h.a)) : null,
    commitmentId: t.commitmentId,
    beyondCost: beyondCost.has(t.id),
  }));

  const wishes = (await listWishlist(db)).filter((w) => w.status === 'parked' && !extras.silentWishes?.has(w.id)).map((w) => ({ id: w.id, label: w.label, amountCents: w.amountCents, decideAfter: w.decideAfter }));

  const contractRows = await db.select().from(commitments).where(and(eq(commitments.active, 1), or(isNotNull(commitments.endDate), eq(commitments.type, 'health_insurance'))));

  // A liability's next instalment is its due day this or next month; "short" when the cycle's projection
  // (§11.4) ends below zero.
  const projectedShort = counted != null && projection(q, counted).endBalanceCents < 0;
  // Phase 6c: an instalment table (a BNPL e-mail) gives the exact next date and amount.
  const liabilityRows = (await listLiabilities(db, now)).map((l) => {
    if (l.nextDue) return { id: l.id, label: l.label, nextInstalment: { date: l.nextDue.date, amountCents: l.nextDue.cents }, projectedShort };
    if (l.dueDay == null || !l.instalmentCents) return { id: l.id, label: l.label, nextInstalment: null, projectedShort };
    return { id: l.id, label: l.label, nextInstalment: { date: nextInstalmentDay(l.dueDay, l.lastPayment?.date, today), amountCents: l.instalmentCents }, projectedShort };
  });

  // Clarity C6: a yearly fixed cost is announced 30 days ahead, unless a debit paid it already or its amount is not known. A quarterly one has its three-day notice.
  const calendar = inputs.commitments.filter((c) => c.cadence === 'yearly' && c.amountCents > 0).flatMap((c) => {
    const date = occurrenceFrom(c, today, 1);
    return date && daysBetween(today, date) <= 30 && !paidNear(c, date) ? [{ id: c.id, label: c.label, date, amountCents: c.amountCents }] : [];
  });

  const banks = await listConnections(db, now); // never a revoked one
  const bankSessions = banks.map((c) => ({ id: c.id, provider: c.aspspName, validUntil: consentDay(c.validUntil), expired: c.status === 'expired' }));

  // The cycle that closed just before this one (rollover writes its summary): one cycle_summary per cycle.
  const [closed] = await listClosedCycles(db, 1);
  const closedCycle = closed?.summary && closed.end === addDays(cycle.start, -1)
    ? { start: closed.start, end: closed.end, incomeCents: closed.summary.income.receivedCents, spentCents: closed.summary.variable.spentCents + closed.summary.fixed.paidCents, savedCents: closed.summary.savings.movedCents }
    : null;



  return {
    now,
    today,
    payday,
    cycle,
    balanceCents: balance,
    safeCents: q.safeCents,
    perDayCents: q.perDayCents,
    perDayEuros: Math.floor(q.perDayCents / 100),
    daysLeft: q.daysLeft,
    fixedRemainingCents: q.fixedRemainingCents,
    fixedCoveredToday: balance != null && balance >= q.fixedRemainingCents, // not with the salary that is late: a reassurance does not wait for it (M-10)
    commitments: commitmentRows,
    primaryIncome: primary ? { expectedDay: primary.dayOfMonth ?? payday ?? 1, expectedCents: primary.amountCents, receivedThisCycle: receivedDate != null, receivedDate } : null,
    goal: buffer ? { label: buffer.label, monthlyCents: buffer.monthlyContributionCents, accountId: buffer.savingsAccountId, transferredSincePaydayCents: await savingsMoved(db, savingDays(cycle, payday == null ? [] : salaryDates)) } : null,
    pace: budgets.map((b) => ({ categoryKey: b.key, label: b.label, spentCents: b.spentCents, limitCents: b.limitCents })),
    leaks: leakRows.map((l) => ({ label: l.kind === 'receipt-kinds' ? RECEIPT_KINDS_LEAK : l.label, totalCents: l.totalCents, count: 'count' in l.meta ? l.meta.count : l.meta.receipts, medianCents: 'medianCents' in l.meta ? l.meta.medianCents : Math.round(l.totalCents / Math.max(1, l.meta.receipts)) })),
    missingCommitments,
    priceRises,
    newTransactions,
    wishes,
    // Health insurance without an end date runs to 31 December (§15.10).
    contracts: contractRows.map((c) => ({ id: c.id, label: c.label, endDate: c.endDate ?? (c.type === 'health_insurance' ? healthInsuranceEnd(now) : null), noticeDays: c.noticeDays ?? DEFAULT_NOTICE_DAYS, type: c.type })),
    liabilities: liabilityRows,
    calendar,
    bankSessions,
    failingSources: (await listSourceRows(db)).filter((r) => r.consecutiveFailures > 0).map((r) => ({ source: sourceById(r.sourceId)?.displayName ?? r.sourceId, consecutiveFailures: r.consecutiveFailures, since: r.lastSync ?? 'never' })),
    // The bank that is furthest behind; without a bank, the last run that went through.
    lastBankSyncAt: banks.length ? oldestBankSync(banks) : (settings.get('lastSyncAt') as string | undefined) ?? null,
    closedCycle,
  };
}

