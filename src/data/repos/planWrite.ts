import { and, desc, eq, gt, inArray, isNull, like, lt, or, sql } from 'drizzle-orm';
import { amsterdamDay } from '@/lib/dateMath';
import type { Db } from '../db';
import { budgets, categories, commitments, goals, incomeSources, settings, transactions } from '../schema';
import { closeOldNotices, closeOpenInvoiceQuestions, closeOpenPriceRises, dropAlertByKey, dropPendingAlerts, endCommitmentAlerts, raiseAlert } from './alerts';
import { atomic } from '../atomic';
import { getSetting, setSetting, deleteSetting, invoiceNewestKey } from './settings';
import { categoryIdByKey } from './categories';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { ensureBufferGoal } from './buffer';
import { isSeedAmount, seedCalendar, yearlyCostsFromCalendar } from './calendar';
import { getClock } from '@/lib/clock';
import { plainName } from '@/lib/slug';
import { recordLocalChange } from '@/sharing/record';
import { goesByAccount, isSalary, kindsOf, linkByAccount, MAIN_ASIDE } from './jointPlan';
import { ANY_JOINT, JOINT_COUNTS, onJointNow } from './jointRows';
import { syncCommitmentSplit } from './split';
import { candidateId, type Candidate } from '@/engine/recurring';
import { band } from '@/engine/bands';
import { RECURRING_TASK } from '@/engine/classifierTasks';
import { reserveOf } from '@/engine/budget';
import { paidWindowDays } from '@/engine/paidWindow';
import { ESTIMATE_KEY, notesOf, suggestContract, type ContractGuess, type FixedType } from '@/engine/fixedContract';

// Auto-record (owner, 4 Oct 2026): what the detector finds is recorded in the plan at once (`confirmed = 1`), there is no
// confirm queue. The owner edits, adds and deletes every row; a deleted detected row is remembered as settings
// `recurring.dismissed.<kind>:<merchantKey>` so detection never records it again (`recurring.dismissed.joint.<kind>:…` for one of a joint account).
export type CandidateKind = 'commitment' | 'income';
const DISMISSED = 'recurring.dismissed.';
const SURE = 0.8;

// detectedJson keeps the shape the Plan screens already read ({ seen: count, lastSeen, sure }) plus the
// detector's own facts. H1 (Jev everywhere): with the classifier's kind answer, "sure" also needs the kind at the
// recurringKind act band (config/classifier.json),
// and the answer is kept with the row; without one the JSON is as before.
export function detectedJsonOf(c: Candidate): string {
  const sure = c.confidence >= SURE && (!c.jev || band(RECURRING_TASK, c.jev.kindConfidence) === 'act');
  const jev = c.jev && { kind: c.jev.kind, kindConfidence: c.jev.kindConfidence, contract: c.jev.contract, contractConfidence: c.jev.contractConfidence };
  return JSON.stringify({ seen: c.occurrences, lastSeen: c.lastSeen, sure, confidence: c.confidence, dates: c.seen, medianAmountCents: c.medianAmountCents, role: c.role, ...jev });
}


export async function listDismissedKeys(db: Db): Promise<Set<string>> {
  const rows = await db.select({ key: settings.key }).from(settings).where(like(settings.key, `${DISMISSED}%`));
  return new Set(rows.map((r) => r.key.slice(DISMISSED.length)));
}

/** The candidateId of every row the owner made or edited: detection does not ask the classifier about them again. */
export async function listConfirmedKeys(db: Db): Promise<Set<string>> {
  const mine = (j: string | null) => { try { const d = JSON.parse(j ?? 'null') as { edited?: boolean; manual?: boolean } | null; return !d || !!d.edited || !!d.manual; } catch { return true; } };
  const fixed = await db.select({ key: commitments.merchantKey, j: commitments.detectedJson, onJoint: commitments.onJoint }).from(commitments).where(eq(commitments.confirmed, 1));
  const income = await db.select({ key: incomeSources.merchantKey, j: incomeSources.detectedJson, onJoint: incomeSources.onJoint }).from(incomeSources).where(eq(incomeSources.confirmed, 1));
  const ids = (kind: CandidateKind, rows: typeof fixed) => rows.flatMap((r) => (r.key && mine(r.j) ? [candidateId({ kind, merchantKey: r.key, joint: r.onJoint ? 'aside' : undefined })] : []));
  return new Set([...ids('commitment', fixed), ...ids('income', income)]);
}

const sameName = (a: string, b: string) => {
  const [x, y] = [plainName(a), plainName(b)];
  return x.length > 0 && (x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x))));
};
const PER_MONTH = { monthly: 1, quarterly: 3, yearly: 12 } as const;
const within2 = (cents: number, of: number) => Math.abs(cents - of) * 50 <= of; // at most 2 percent apart
/**
 * The same bill, counted in the plan in another frequency than at the bank (ruling T5-h), of `named` (exactly the detected cost's name): the same amount
 * a time, so only the frequency was wrong; else the same amount a year; else an amount that is still the calendar's. Any other is another cost.
 */
function recounted<T extends { merchantKey: string | null; amountCents: number; cadence: Candidate['cadence'] }>(named: T[], c: Candidate): T | undefined {
  const others = named.filter((m) => m.cadence !== c.cadence);
  return others.find((m) => within2(m.amountCents, c.medianAmountCents))
    ?? others.find((m) => within2(m.amountCents * PER_MONTH[c.cadence], c.medianAmountCents * PER_MONTH[m.cadence]))
    ?? others.find((m) => isSeedAmount(m.merchantKey, m.amountCents));
}
// Days between two days of the month, also across its end: the 31st and the 2nd are 2 apart.
const daysOff = (a: number, b: number) => Math.min(Math.abs(a - b), 31 - Math.abs(a - b));
/**
 * The fixed cost already in the plan that a detected one is. Of the same frequency: one of exactly that name (case, accents and punctuation aside), typed
 * by hand or an estimate (a converted provision, a seeded yearly cost), of several the nearest in amount; else one typed by hand whose name begins the
 * same. Else the same bill in another frequency (`recounted`). Never one with a bank's key: that one has been paid already, so a second debit of its
 * name is another cost.
 * It takes the merchant's key, so its debits are linked to it and it can be asked about. Therefore it also takes the bank's frequency, day and month: the
 * first of a month, or a month left as the sheet opened, would ask about a bill that is on time. Only a monthly cost typed by hand and debited monthly
 * keeps its day, when it is the bank's within the days a debit may be off. What the owner typed stays, but for an amount that is still the calendar's (a
 * guess) or that agreed a year and not a time: the bank's amount a time replaces it. A cost typed by hand is noted as the owner's (`edited`): it was
 * certain, and the bank only confirms it. It is of the kind of account that pays it (C8), whatever was typed; of two of one name that one goes first.
 */
async function adoptPlanned(db: Db, c: Candidate) {
  const rows = (await db.select().from(commitments).where(and(eq(commitments.confirmed, 1), eq(commitments.active, 1)))).filter((m) => m.merchantKey == null || ESTIMATE_KEY.test(m.merchantKey));
  const name = plainName(c.displayName);
  const named = rows.filter((m) => name !== '' && plainName(m.label) === name);
  const off = (m: { amountCents: number }) => Math.abs(m.amountCents - c.medianAmountCents);
  const onJoint = c.joint ? 1 : 0, account = (m: { onJoint: number }) => Math.abs(m.onJoint - onJoint);
  const [exact] = named.filter((m) => m.cadence === c.cadence).sort((a, b) => account(a) - account(b) || off(a) - off(b) || a.id - b.id);
  const hit = exact ?? rows.find((m) => m.cadence === c.cadence && m.merchantKey == null && sameName(m.label, c.displayName)) ?? recounted(named, c);
  if (!hit) return undefined;
  const now = getClock()();
  const guessed = isSeedAmount(hit.merchantKey, hit.amountCents);
  const other = hit.cadence !== c.cadence;
  const dated = other || hit.merchantKey != null || c.cadence !== 'monthly' || hit.dueDay == null || daysOff(hit.dueDay, c.typicalDay) > paidWindowDays('monthly');
  const amount = (guessed || (other && !within2(hit.amountCents, c.medianAmountCents))) && { amountCents: c.medianAmountCents };
  const bank = {
    merchantKey: c.merchantKey,
    cadence: c.cadence,
    detectedJson: JSON.stringify({ ...notesOf(hit.detectedJson), ...(hit.merchantKey == null && { edited: true }), joined: amsterdamDay(now), ...(guessed && { guessed }) }),
    ...(dated && { dueDay: c.typicalDay, dueMonth: c.typicalMonth }),
    ...(hit.onJoint !== onJoint && { onJoint }),
    ...amount,
    ...reserveStart(now, { cadence: c.cadence, amountCents: hit.amountCents, reserveCents: hit.reserveCents, ...amount }, hit),
  };
  await atomic(db, async () => {
    await tombstone(db, 'commitment', hit.merchantKey); // a seeded cost lives on under the bank's key: seeding does not make it again
    await db.update(commitments).set(bank).where(eq(commitments.id, hit.id));
    if (dated && (other || hit.dueDay !== c.typicalDay || hit.dueMonth !== c.typicalMonth)) await closeOldNotices(db, hit.id, now);
  });
  if (dated) await syncCommitmentSplit(db, hit.id, now); // a shared one: the others get the new frequency, day and amount, as after a save
  return { ...hit, ...bank };
}

type Reserve = Parameters<typeof reserveOf>[0];
/** Set aside from today on: a cost that is new in the plan, or that set nothing aside before (a monthly one, or its owner had typed 0). Else nothing changes. */
const reserveStart = (now: Date, after: Reserve, before?: Reserve) => (!before || (reserveOf(before) === 0 && reserveOf(after) > 0) ? { reserveSince: amsterdamDay(now) } : {});

const keepNotes = (fresh: string, old: string | null): string => {
  const notes = notesOf(old);
  return Object.keys(notes).length ? JSON.stringify({ ...JSON.parse(fresh), ...notes }) : fresh;
};

// A new key is recorded at once (confirmed, active) and raises one quiet Inbox line ("Added to your plan"); dismissed keys are
// skipped. A recorded row keeps the owner's values: it only learns the detector's facts (detected_json, last seen).
export async function upsertCandidates(db: Db, cs: Candidate[], dismissed: Set<string>): Promise<{ inserted: number; updated: number }> {
  let updated = 0, joined = false;
  const added: { kind: CandidateKind; id: number; c: Candidate }[] = [];
  const overig = await categoryIdByKey(db, CATEGORY_KEY.other);
  const keyOf = new Map((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((r) => [r.id, r.key]));
  for (const c of cs) {
    if (dismissed.has(candidateId(c))) continue;
    const detectedJson = detectedJsonOf(c), onJoint = c.joint ? 1 : 0;
    if (c.kind === 'commitment') {
      let row: typeof commitments.$inferSelect | undefined = (await db.select().from(commitments).where(and(eq(commitments.merchantKey, c.merchantKey), eq(commitments.onJoint, onJoint))))[0];
      // A fixed cost the owner entered by hand has no merchant key, an estimate one of its own; one with the same name takes this
      // merchant's key instead of the merchant being recorded next to it.
      if (!row) { row = await adoptPlanned(db, c); joined ||= !!row; }
      if (!row) {
        const categoryId = c.suggestedCategoryId ?? overig;
        if (categoryId == null) continue;
        const jev = c.jev;
        const sure = !!jev && jev.contractConfidence != null && band(RECURRING_TASK, jev.contractConfidence) === 'act';
        const s = suggestContract({ label: c.displayName, categoryKey: keyOf.get(categoryId) ?? '', guess: (jev?.contract ?? null) as ContractGuess | null, guessIsSure: sure });
        const [{ id }] = await db.insert(commitments).values({ type: s.type, provider: s.provider, label: c.displayName, amountCents: c.medianAmountCents, cadence: c.cadence, dueDay: c.typicalDay, dueMonth: c.typicalMonth, categoryId, confirmed: 1, active: 1, detectedJson, merchantKey: c.merchantKey, lastSeen: c.lastSeen, reserveSince: amsterdamDay(getClock()()), onJoint }).returning({ id: commitments.id });
        added.push({ kind: 'commitment', id, c });
      } else if (row.lastSeen !== c.lastSeen || row.detectedJson !== keepNotes(detectedJson, row.detectedJson)) {
        await db.update(commitments).set({ detectedJson: keepNotes(detectedJson, row.detectedJson), lastSeen: c.lastSeen }).where(eq(commitments.id, row.id));
        updated++;
      }
    } else {
      const cadence = c.cadence === 'quarterly' ? null : c.cadence; // income has no quarterly cadence
      if (!cadence) continue;
      const [row] = await db.select().from(incomeSources).where(and(eq(incomeSources.merchantKey, c.merchantKey), eq(incomeSources.onJoint, onJoint)));
      if (!row) {
        const [{ id }] = await db.insert(incomeSources).values({ label: c.displayName, amountCents: c.medianAmountCents, cadence, dayOfMonth: c.typicalDay, month: c.typicalMonth, isPrimary: 0, confirmed: 1, active: 1, detectedJson, merchantKey: c.merchantKey, lastSeen: c.lastSeen, onJoint }).returning({ id: incomeSources.id });
        added.push({ kind: 'income', id, c });
        // The first main income found sets the payday, unless the owner has set one (or a main income) already.
        const [primary] = await db.select({ id: incomeSources.id, aside: sql<number>`${incomeSources.onJoint} = 1 and not ${JOINT_COUNTS}` }).from(incomeSources).where(and(eq(incomeSources.isPrimary, 1), eq(incomeSources.active, 1))).limit(1);
        if (c.role === 'primary-income' && !primary && (await getSetting(db, 'payday')) == null) await setPrimaryIncome(db, id, 'detected');
        // One that comes in on a joint account that stands aside kept its place because no salary of my own was known (jointMain.ts): this is one.
        else if (c.role === 'primary-income' && primary?.aside && isSalary(c.jev?.kind, c.displayName) && (await getSetting(db, 'payday.source')) === 'detected') {
          await setSetting(db, MAIN_ASIDE, primary.id);
          await setPrimaryIncome(db, id, 'detected');
        }
      } else if (row.lastSeen !== c.lastSeen || row.detectedJson !== detectedJson) {
        await db.update(incomeSources).set({ detectedJson, lastSeen: c.lastSeen }).where(eq(incomeSources.id, row.id));
        // A payday the detection chose follows the salary it keeps finding; one the owner chose is never touched.
        if (row.isPrimary && c.role === 'primary-income' && c.typicalDay !== row.dayOfMonth && (await getSetting(db, 'payday.source')) === 'detected') {
          await db.update(incomeSources).set({ dayOfMonth: c.typicalDay, amountCents: c.medianAmountCents }).where(eq(incomeSources.id, row.id));
          await setPrimaryIncome(db, row.id, 'detected');
        }
        updated++;
      }
    }
  }
  if (added.length || joined) {
    await ensureBufferGoal(db); // a Buffer still at target 0 takes its target from the fixed costs
    await linkRecurringTransactions(db);
    const now = getClock()();
    for (const a of added) {
      const perMonth = Math.round(a.c.medianAmountCents / (a.c.cadence === 'quarterly' || a.c.cadence === 'yearly' ? PER_MONTH[a.c.cadence] : 1));
      await raiseAlert(db, { kind: 'new_recurring', dedupeKey: `new_recurring:${a.kind}:${a.id}`, severity: 'info', payload: { label: a.c.displayName, amountCents: perMonth, seen: a.c.occurrences, lastDate: a.c.lastSeen }, scheduleAt: null, route: a.kind === 'income' ? '/plan/income' : `/plan/fixed/${a.id}` }, now);
    }
  }
  return { inserted: added.length, updated };
}

// The owner deletes a recorded row (the dialogs "Delete this fixed cost / income?"). A detected one (it has a merchant key) is
// remembered, so detection never records it again; earlier transactions stay and only lose the link. A hand-made row leaves no trace.
const tombstone = async (db: Db, kind: CandidateKind, merchantKey: string | null, joint: readonly boolean[] = [false]) => {
  if (merchantKey) for (const j of joint) await setSetting(db, DISMISSED + candidateId({ kind, merchantKey, joint: j ? 'aside' : undefined }), true);
};

export async function deleteCommitment(db: Db, id: number, o: { remember?: boolean } = {}): Promise<void> {
  const [row] = await db.select({ merchantKey: commitments.merchantKey, onJoint: commitments.onJoint, any: sql<number>`${ANY_JOINT}` }).from(commitments).where(eq(commitments.id, id));
  if (!row) return;
  const now = getClock()(), joint = row.onJoint || row.any ? await kindsOf(db, 'commitment', id, row.onJoint) : undefined;
  // One transaction: a crash never leaves a tombstoned row in the plan, or a row whose transactions were unlinked.
  await atomic(db, async () => {
    if (o.remember !== false) await tombstone(db, 'commitment', row.merchantKey, joint);
    await db.update(transactions).set({ commitmentId: null }).where(eq(transactions.commitmentId, id));
    await db.delete(commitments).where(eq(commitments.id, id));
    await deleteSetting(db, invoiceNewestKey(id));
    await endCommitmentAlerts(db, id, now);
    await dropAlertByKey(db, `new_recurring:commitment:${id}`);
  });
  await syncCommitmentSplit(db, id, now); // a shared cost's split ends as it does for "no longer active" (history stays)
}

/**
 * H1: a recorded payment that Jev (act band) says is no fixed cost (a transfer to a person, own savings, regular shopping) goes again,
 * unless the owner edited it (Save marks the row) or made it, or it was in the plan before the bank showed it (`joined`). Nothing is remembered: if
 * detection ever sees it differently it is recorded.
 */
export async function withdrawCandidates(db: Db, cs: Pick<Candidate, 'merchantKey' | 'joint'>[]): Promise<number> {
  const keys = [...new Set(cs.map((c) => c.merchantKey))];
  if (!keys.length) return 0;
  const rows = await db.select({ id: commitments.id, key: commitments.merchantKey, onJoint: commitments.onJoint, detectedJson: commitments.detectedJson }).from(commitments).where(inArray(commitments.merchantKey, keys));
  const untouched = rows.filter((r) => cs.some((c) => c.merchantKey === r.key && !!c.joint === !!r.onJoint)).filter((r) => { try { const d = JSON.parse(r.detectedJson ?? '{}') as { edited?: boolean; manual?: boolean; joined?: string }; return !d.edited && !d.manual && !d.joined; } catch { return false; } });
  for (const r of untouched) await deleteCommitment(db, r.id, { remember: false });
  return untouched.length;
}

export async function deleteIncomeSource(db: Db, id: number): Promise<void> {
  const [row] = await db.select({ merchantKey: incomeSources.merchantKey, onJoint: incomeSources.onJoint, any: sql<number>`${ANY_JOINT}` }).from(incomeSources).where(eq(incomeSources.id, id));
  if (!row) return;
  const joint = row.onJoint || row.any ? await kindsOf(db, 'income', id, row.onJoint) : undefined;
  // The payday setting (and its source) stays: the owner keeps their period when the main income row goes.
  await atomic(db, async () => {
    await tombstone(db, 'income', row.merchantKey, joint);
    await db.update(transactions).set({ incomeSourceId: null }).where(eq(transactions.incomeSourceId, id));
    await db.delete(incomeSources).where(eq(incomeSources.id, id));
    await dropAlertByKey(db, `new_recurring:income:${id}`);
  });
}

// ---- Income --------------------------------------------------------------------------------------
export interface IncomeInput {
  id?: number;
  label: string;
  amountCents: number;
  cadence: 'monthly' | 'fourweekly' | 'yearly' | 'once';
  // Every 4 weeks: a known payment date (any); without one the row's own, its latest credit, or the day in this month.
  anchorDate?: string | null;
  dayOfMonth: number | null;
  month: number | null;
  makePrimary?: boolean;
  onJoint?: boolean; // C8: it comes in on a joint account; omitted = leave as is
}

// The main income sets the payday (phone spec §15.2); only one source is primary. The Buffer goal (F21)
// and the Dutch calendar with its yearly costs (F22) follow as soon as there is a main income.
// `source` says who chose the payday: 'detected' (the salary found by detection, Today says so and may follow a later detection) or
// 'manual' (the owner, who is never overruled by detection).
export async function setPrimaryIncome(db: Db, id: number, source: 'detected' | 'manual' = 'manual'): Promise<void> {
  await db.update(incomeSources).set({ isPrimary: 0 });
  await db.update(incomeSources).set({ isPrimary: 1, confirmed: 1 }).where(eq(incomeSources.id, id));
  const [row] = await db.select({ day: incomeSources.dayOfMonth }).from(incomeSources).where(eq(incomeSources.id, id));
  if (row?.day != null) {
    await setSetting(db, 'payday', row.day);
    await setSetting(db, 'payday.source', source);
  }
  await ensureBufferGoal(db);
  // F22: with a payday the Dutch calendar and its yearly costs follow (both idempotent).
  await seedCalendar(db);
  await yearlyCostsFromCalendar(db);
}

// The payment date a 4-weekly income counts 28 days from (U3).
async function anchorFor(db: Db, input: IncomeInput): Promise<string | null> {
  if (input.cadence !== 'fourweekly') return null;
  if (input.anchorDate) return input.anchorDate;
  if (input.id != null) {
    const [own] = await db.select({ a: incomeSources.anchorDate }).from(incomeSources).where(eq(incomeSources.id, input.id));
    if (own?.a) return own.a;
    const [last] = await db.select({ d: transactions.bookingDate }).from(transactions).where(eq(transactions.incomeSourceId, input.id)).orderBy(desc(transactions.bookingDate)).limit(1);
    if (last) return last.d;
  }
  if (input.dayOfMonth == null) return null;
  const [y, m] = amsterdamDay(getClock()()).split('-').map(Number);
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(input.dayOfMonth, new Date(y, m, 0).getDate())).padStart(2, '0')}`;
}

export async function saveIncome(db: Db, input: IncomeInput): Promise<number> {
  const values = { label: input.label, amountCents: input.amountCents, cadence: input.cadence, anchorDate: await anchorFor(db, input), dayOfMonth: input.dayOfMonth, month: input.month, confirmed: 1, ...(input.onJoint !== undefined && { onJoint: input.onJoint ? 1 : 0 }) };
  let id = input.id;
  if (id != null) await db.update(incomeSources).set(values).where(eq(incomeSources.id, id));
  else id = (await db.insert(incomeSources).values({ ...values, isPrimary: 0, active: 1 }).returning({ id: incomeSources.id }))[0].id;
  if (input.makePrimary) await setPrimaryIncome(db, id);
  return id;
}

// ---- Commitments ---------------------------------------------------------------------------------
export interface CommitmentInput {
  id?: number;
  label: string;
  amountCents: number;
  cadence: 'monthly' | 'quarterly' | 'yearly';
  dueDay: number | null;
  dueMonth: number | null;
  categoryId: number;
  type?: FixedType | null; provider?: string | null; startDate?: string | null; endDate?: string | null; noticeDays?: number | null; notes?: string | null; reserveCents?: number | null; // omitted = leave as is; null = clear
  onJoint?: boolean; // C8: "Paid from the joint account"; omitted = leave as is
}
// The owner changed a detected row: detection never withdraws it afterwards (detected_json.edited).
async function markEdited(db: Db, id: number): Promise<void> {
  const [r] = await db.select({ j: commitments.detectedJson }).from(commitments).where(eq(commitments.id, id));
  if (!r?.j) return;
  try { await db.update(commitments).set({ detectedJson: JSON.stringify({ ...JSON.parse(r.j), edited: true }) }).where(eq(commitments.id, id)); } catch { /* not JSON: nothing to mark */ }
}
/**
 * The owner gave a fixed cost another amount: an invoice that arrived before now no longer changes it (match.ts reads the time),
 * and the open rows that ask about the amount it had are out of date.
 */
async function ownerSetAmount(db: Db, id: number, now: Date): Promise<void> {
  await setSetting(db, invoiceNewestKey(id), now.toISOString());
  await closeOpenPriceRises(db, id, now);
  await closeOpenInvoiceQuestions(db, id, now);
}
export async function saveCommitment(db: Db, input: CommitmentInput): Promise<number> {
  const facts = {
    ...(input.type !== undefined && { type: input.type }), ...(input.provider !== undefined && { provider: input.provider }),
    ...(input.startDate !== undefined && { startDate: input.startDate }), ...(input.endDate !== undefined && { endDate: input.endDate }),
    ...(input.noticeDays !== undefined && { noticeDays: input.noticeDays }), ...(input.notes !== undefined && { notes: input.notes }), ...(input.reserveCents !== undefined && { reserveCents: input.reserveCents }),
    ...(input.onJoint !== undefined && { onJoint: input.onJoint ? 1 : 0 }),
  };
  const values = { label: input.label, amountCents: input.amountCents, cadence: input.cadence, dueDay: input.dueDay, dueMonth: input.dueMonth, categoryId: input.categoryId, confirmed: 1, ...(input.amountCents > 0 && { amountUnknown: 0 }), ...facts };
  let id = input.id;
  if (id != null) {
    const [old] = await db.select({ amountCents: commitments.amountCents, cadence: commitments.cadence, dueDay: commitments.dueDay, dueMonth: commitments.dueMonth, reserveCents: commitments.reserveCents }).from(commitments).where(eq(commitments.id, id));
    await db.update(commitments).set({ ...values, ...(old && reserveStart(getClock()(), { ...old, ...values }, old)) }).where(eq(commitments.id, id));
    await markEdited(db, id);
    if (old && old.amountCents !== input.amountCents) await ownerSetAmount(db, id, getClock()());
    // The same for its day: what was said about the old one, or about a day after its end, is out of date.
    const moved = !!old && (old.cadence !== input.cadence || old.dueDay !== input.dueDay || old.dueMonth !== input.dueMonth);
    if (moved || input.endDate) await closeOldNotices(db, id, getClock()(), moved ? '' : input.endDate!);
    // A moved end date or notice period moves the reminders: the ones not shown yet go; the next evaluation writes the new dates.
    if ('endDate' in facts || 'noticeDays' in facts) await dropPendingAlerts(db, `contract_expiring:${id}:`, getClock()());
  } else id = (await db.insert(commitments).values({ ...values, active: 1, ...reserveStart(getClock()(), values) }).returning({ id: commitments.id }))[0].id;
  await ensureBufferGoal(db);
  await syncCommitmentSplit(db, id, getClock()());
  return id;
}
// "Niet meer actief": out of the plan; earlier transactions keep their link.
export async function deactivateCommitment(db: Db, id: number): Promise<void> {
  const now = getClock()();
  await db.update(commitments).set({ active: 0 }).where(eq(commitments.id, id));
  await endCommitmentAlerts(db, id, now);
  await syncCommitmentSplit(db, id, now); // out of the plan: the shared cost's split is tombstoned
}

// ---- Goals, budgets ------------------------------------------------------------------------------
export interface GoalInput { id?: number; label: string; targetCents: number; monthlyContributionCents: number; deadline: string | null; manualBalanceCents: number | null; savingsAccountId?: number | null }
export async function saveGoal(db: Db, input: GoalInput): Promise<number> {
  const shared = { label: input.label, targetCents: input.targetCents, monthlyContributionCents: input.monthlyContributionCents, deadline: input.deadline, manualBalanceCents: input.manualBalanceCents };
  const now = getClock()();
  const values = { ...shared, updatedAt: now.toISOString(), ...(input.savingsAccountId !== undefined && { savingsAccountId: input.savingsAccountId }) };
  if (input.id != null) {
    await db.update(goals).set(values).where(eq(goals.id, input.id));
    await recordLocalChange(db, 'goal', input.id, shared, now); // never the account link or the buffer flag
    return input.id;
  }
  const id = (await db.insert(goals).values({ ...values, isBuffer: 0, active: 1 }).returning({ id: goals.id }))[0].id;
  await recordLocalChange(db, 'goal', id, 'created', now);
  return id;
}

export async function setBudgetLimit(db: Db, categoryId: number, limitCents: number): Promise<void> {
  const [row] = await db.select({ id: budgets.id }).from(budgets).where(eq(budgets.categoryId, categoryId));
  if (row) await db.update(budgets).set({ limitCents }).where(eq(budgets.id, row.id));
  else await db.insert(budgets).values({ categoryId, limitCents, createdAt: new Date().toISOString() });
}

/**
 * Phase 8 (Wat als… "Maak dit mijn plan"): the goals' monthly total becomes `cents`, through the Buffer (goals
 * other than the Buffer keep theirs; the Buffer never goes below 0). Without a Buffer nothing changes.
 */
export async function setMonthlySavings(db: Db, cents: number): Promise<void> {
  const active = await db.select().from(goals).where(eq(goals.active, 1));
  const buffer = active.find((g) => g.isBuffer);
  if (!buffer) return;
  const others = active.filter((g) => g.id !== buffer.id).reduce((a, g) => a + g.monthlyContributionCents, 0);
  await db.update(goals).set({ monthlyContributionCents: Math.max(0, cents - others) }).where(eq(goals.id, buffer.id));
}

/** Phase 8 (Plan → Voorstel "Toepassen"): the accepted proposal's limits, by category key. */
export async function applyBudgetLimits(db: Db, changes: { key: string; limitCents: number }[]): Promise<void> {
  const cats = await db.select({ id: categories.id, key: categories.key }).from(categories);
  for (const c of changes) {
    const cat = cats.find((x) => x.key === c.key);
    if (!cat) throw new Error(`unknown category ${c.key}`);
    await setBudgetLimit(db, cat.id, c.limitCents);
  }
}

/**
 * U2, "Mark as fixed cost" / "Mark as income" on a transaction: recorded in the plan at once, made from the row. A merchant
 * already in the plan returns its row (once, not twice); an earlier delete of the merchant is lifted, the owner is asking for it now. What a joint account paid is another cost than what my own pays there.
 */
export async function candidateFromTransaction(db: Db, txId: number, kind: CandidateKind): Promise<number | null> {
  const [found] = await db.select({ t: transactions, joint: sql<number>`${onJointNow('transactions')}` }).from(transactions).where(eq(transactions.id, txId));
  if (!found) return null;
  const { t } = found, onJoint = found.joint ? 1 : 0;
  const table = kind === 'commitment' ? commitments : incomeSources;
  const key = t.merchantKey || null;
  if (key) {
    const [row] = await db.select({ id: table.id }).from(table).where(and(eq(table.merchantKey, key), eq(table.onJoint, onJoint))).limit(1);
    if (row) return row.id;
    await db.delete(settings).where(eq(settings.key, DISMISSED + candidateId({ kind, merchantKey: key, joint: onJoint ? 'aside' : undefined })));
  }
  const label = t.displayName || t.counterpartyName || t.descriptionRaw.slice(0, 40);
  const day = Number(t.bookingDate.slice(8, 10));
  const detectedJson = JSON.stringify({ seen: 1, lastSeen: t.bookingDate, sure: false, manual: true });
  if (kind === 'income') {
    const id = (await db.insert(incomeSources).values({ label, amountCents: Math.abs(t.amountCents), cadence: 'monthly', dayOfMonth: day, isPrimary: 0, confirmed: 1, active: 1, detectedJson, merchantKey: key, lastSeen: t.bookingDate, onJoint }).returning({ id: incomeSources.id }))[0].id;
    await linkRecurringTransactions(db);
    return id;
  }
  const categoryId = t.categoryId ?? (await categoryIdByKey(db, CATEGORY_KEY.other));
  if (categoryId == null) return null;
  const id = (await db.insert(commitments).values({ label, amountCents: Math.abs(t.amountCents), cadence: 'monthly', dueDay: day, categoryId, confirmed: 1, active: 1, detectedJson, merchantKey: key, lastSeen: t.bookingDate, onJoint }).returning({ id: commitments.id }))[0].id;
  await ensureBufferGoal(db);
  await linkRecurringTransactions(db);
  return id;
}

/** U2, the "part of fixed cost X" switch turned off: this row leaves the fixed cost and the sync does not link it again. */
export async function unlinkFromCommitment(db: Db, txId: number): Promise<void> {
  await db.update(transactions).set({ commitmentId: null, commitmentUnlinked: 1 }).where(eq(transactions.id, txId));
  await db.update(transactions).set({ categorySource: null }).where(and(eq(transactions.id, txId), eq(transactions.categorySource, 'commitment')));
}

// The confirmed fixed cost a debit belongs to by the linker's own rule: same merchant key, of its own kind of account when there is one (C8), the nearest amount.
async function commitmentFor(db: Db, t: { merchantKey: string; amountCents: number; joint: number }) {
  if (!t.merchantKey || t.amountCents >= 0) return null;
  const all = await db.select({ id: commitments.id, label: commitments.label, amountCents: commitments.amountCents, onJoint: commitments.onJoint }).from(commitments)
    .where(and(eq(commitments.merchantKey, t.merchantKey), eq(commitments.confirmed, 1), eq(commitments.active, 1)));
  const same = all.filter((c) => !!c.onJoint === !!t.joint), cs = same.length ? same : all;
  return cs.length ? cs.reduce((a, b) => (Math.abs(-t.amountCents - b.amountCents) < Math.abs(-t.amountCents - a.amountCents) ? b : a)) : null;
}

/** The fixed cost a row the owner unlinked would go back to (the switch on its detail), or null when it was not unlinked. */
export async function unlinkedCommitment(db: Db, txId: number): Promise<{ id: number; label: string } | null> {
  const [t] = await db.select({ merchantKey: transactions.merchantKey, amountCents: transactions.amountCents, joint: sql<number>`${onJointNow('transactions')}`, unlinked: transactions.commitmentUnlinked, commitmentId: transactions.commitmentId }).from(transactions).where(eq(transactions.id, txId));
  if (!t || !t.unlinked || t.commitmentId != null) return null;
  return commitmentFor(db, t);
}

/** The switch turned back on: the row is the fixed cost's again (the match the linker would set), and syncs link it as before. */
export async function relinkToCommitment(db: Db, txId: number): Promise<void> {
  const [t] = await db.select({ merchantKey: transactions.merchantKey, amountCents: transactions.amountCents, joint: sql<number>`${onJointNow('transactions')}` }).from(transactions).where(eq(transactions.id, txId));
  if (!t) return;
  const c = await commitmentFor(db, t);
  await db.update(transactions).set({ commitmentUnlinked: 0, ...(c && { commitmentId: c.id }) }).where(eq(transactions.id, txId));
}

/** The fixed cost's new price (an owner tap on "Update amount"); a shared cost's split follows it. */
export async function setCommitmentAmount(db: Db, id: number, cents: number, now: Date): Promise<void> {
  await db.update(commitments).set({ amountCents: cents }).where(eq(commitments.id, id));
  await markEdited(db, id);
  await syncCommitmentSplit(db, id, now);
  await ownerSetAmount(db, id, now);
}

// Phase 3: imported rows of a confirmed fixed cost or income point at it (commitment_id / income_source_id),
// matched on the detector's merchant key — debits to fixed costs, credits to incomes. That is what "paid"
// and "received" count. Rows the owner already linked are left alone. Returns the number of rows linked. With a joint account
// (C8) a row goes to the cost or income of its own kind of account (jointPlan.ts linkByAccount).
export async function linkRecurringTransactions(db: Db): Promise<number> {
  let n = 0;
  const any = sql<number>`${ANY_JOINT}`;
  const fixed = await db.select({ id: commitments.id, key: commitments.merchantKey, amountCents: commitments.amountCents, cadence: commitments.cadence, onJoint: commitments.onJoint, any }).from(commitments).where(and(eq(commitments.confirmed, 1), eq(commitments.active, 1)));
  const incomes = await db.select({ id: incomeSources.id, key: incomeSources.merchantKey, amountCents: incomeSources.amountCents, cadence: incomeSources.cadence, onJoint: incomeSources.onJoint, any }).from(incomeSources).where(and(eq(incomeSources.confirmed, 1), eq(incomeSources.active, 1)));
  // Performance A: every sync runs this. One probe finds the merchants that still have rows to link (by the
  // merchant-key index); only those are written (it was an UPDATE per fixed cost and income, every sync).
  const keys = [...new Set([...fixed, ...incomes].map((x) => x.key).filter((k): k is string => !!k))];
  if (!keys.length) return 0;
  const waiting = new Set((await db.selectDistinct({ key: transactions.merchantKey }).from(transactions).where(and(inArray(transactions.merchantKey, keys),
    or(and(lt(transactions.amountCents, 0), isNull(transactions.commitmentId), eq(transactions.commitmentUnlinked, 0)), and(gt(transactions.amountCents, 0), isNull(transactions.incomeSourceId)))))).map((r) => r.key));
  if (!waiting.size) return 0;
  const plan = { commitment: fixed, income: incomes };
  if (goesByAccount([...fixed, ...incomes].some((x) => !!x.any), plan)) return linkByAccount(db, plan, [...waiting]);
  const byKey = new Map<string, typeof fixed>();
  for (const c of fixed) if (c.key && waiting.has(c.key)) byKey.set(c.key, [...(byKey.get(c.key) ?? []), c]);
  for (const [key, cs] of byKey) {
    const open = and(eq(transactions.merchantKey, key), lt(transactions.amountCents, 0), isNull(transactions.commitmentId), eq(transactions.commitmentUnlinked, 0));
    if (cs.length === 1) {
      n += (await db.update(transactions).set({ commitmentId: cs[0].id }).where(open).returning({ id: transactions.id })).length;
      continue;
    }
    // Several fixed costs at one merchant (two policies at one insurer): each debit goes to the nearest amount.
    for (const t of await db.select({ id: transactions.id, amountCents: transactions.amountCents }).from(transactions).where(open)) {
      const best = cs.reduce((a, b) => (Math.abs(-t.amountCents - b.amountCents) < Math.abs(-t.amountCents - a.amountCents) ? b : a));
      await db.update(transactions).set({ commitmentId: best.id }).where(eq(transactions.id, t.id));
      n++;
    }
  }
  for (const s of incomes) {
    if (!s.key || !waiting.has(s.key)) continue;
    const rows = await db.update(transactions).set({ incomeSourceId: s.id }).where(and(eq(transactions.merchantKey, s.key), gt(transactions.amountCents, 0), isNull(transactions.incomeSourceId))).returning({ id: transactions.id });
    n += rows.length;
  }
  return n;
}
