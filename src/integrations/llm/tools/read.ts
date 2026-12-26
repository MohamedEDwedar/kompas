import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { z } from 'zod';
import { planOfThing } from '@/engine/wishlist';
import { affordAnswer, affordView, yourShare, type Shortage } from '@/engine/afford';
import { parseWhen } from '@/engine/affordText';
import { cycleQuantities, paceStatus } from '@/engine/budget';
import { plannedSavedCents } from '@/engine/savings';
import { compare, dataStart, movers, patterns, ranked, receiptCoverage, spendTree, totalsBy, type AnalyticsInput, type Ranked, type TreeNode } from '@/engine/itemAnalytics';
import { occurrencesBetween } from '@/engine/occurrence';
import { proposePlan, simulatePlan } from '@/engine/plan';
import { loadAffordFacts } from '@/data/repos/afford';
import { loadAnalyticsInput } from '@/data/repos/analytics';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { listCommitmentDetails, listEndingCommitments } from '@/data/repos/commitments';
import { loadCycleInputs, loadPlanInputs } from '@/data/repos/engineInputs';
import { listGoals } from '@/data/repos/goals';
import { listHealth } from '@/data/repos/health';
import { cycleLeaks } from '@/data/repos/leaks';
import { listLiabilities } from '@/data/repos/liabilities';
import { loadDue } from '@/data/repos/payments';
import { listCalendarEvents } from '@/data/repos/provisions';
import { itemKindTotals, listReceiptItems, receiptShops } from '@/data/repos/receipts';
import { listCategories, listTransactions, paymentNames } from '@/data/repos/transactions';
import { addDays, amsterdamYearMonth, monthlyOn } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { findStore, linkKeyFor } from '@/services/stores/find';
import { personsPayment } from '@/services/people';
import { personNamedKeys } from '@/services/stores/identity';
import { storePurchases } from '@/services/stores/purchases';
import { payLaterProviders } from '@/lib/paylater';
import { pathParam } from '@/navigation/pathParam';
import { namesWith, PersonName } from '../people';
import { cycleAt, defineTool, envelope, type ToolCtx } from '../tools';

// Phase 8 Task 2 (phone spec §13.3, build spec §21/§26.5/§27.7): the read-only tools. Each one maps
// repo → engine → snake_case `_cents` fields → envelope; a repo row never passes through unchanged, so no raw
// bank field can reach the model.
const offset = z.number().int().min(-12).max(0).default(0);
const day = z.iso.date();
const KINDS = ['staple', 'fresh', 'snack', 'drink', 'alcohol', 'ready_meal', 'household', 'personal_care', 'nonfood', 'other'] as const;
const LEVELS = ['category', 'subcategory', 'product'] as const;

async function categoryId(ctx: ToolCtx, key: string): Promise<number> {
  const c = (await listCategories(ctx.db)).find((x) => x.key === key);
  if (!c) throw new Error(`unknown category ${key}; use a category key such as boodschappen`);
  return c.id;
}
/** The 13-cycle analytics window around the current cycle; offset -n is index `current - n`. */
async function analytics(ctx: ToolCtx): Promise<AnalyticsInput> {
  return loadAnalyticsInput(ctx.db, cycleAt(ctx, 0));
}
/** The name of a payment: marked when it may be a person's, so that a code goes in its place. */
const payee = (key: string, name: string, people: ReadonlySet<string>): string | PersonName => (personsPayment(key, name, people) ? new PersonName(name) : name);
const planInputs = (ctx: ToolCtx) => loadPlanInputs(ctx.db, cycleAt(ctx, 0), cycleAt(ctx, -1));
const rankedOut = (r: Ranked) => ({ key: r.key, label: r.label, category: r.categoryKey, total_cents: r.totalCents, count: r.count, avg_unit_price_cents: r.avgUnitPriceCents, unit: r.unit, prev_total_cents: r.prevTotalCents, median6_cents: r.median6Cents, delta_prev_cents: r.deltaPrevCents, trend: r.trend });
const treeOut = (n: TreeNode, depth: number): object => ({
  key: n.key, label: n.label, total_cents: n.totalCents, share_of_parent: Math.round(n.shareOfParent * 1000) / 1000, count: n.count,
  ...(n.noReceipt && { no_receipt: true }), ...(depth > 1 && n.children && { children: n.children.map((c) => treeOut(c, depth - 1)) }),
});

defineTool({
  name: 'get_cycle_summary',
  description: 'Budget summary of one pay cycle (cycle_offset 0 = current, -1 = previous). All amounts integer cents. safe_cents is what is left to spend this cycle, per_day_cents that divided by days_left. fixed_due_cents is every fixed cost due this cycle in full; safe_cents takes off fixed_monthly_due_cents (the monthly ones, and of a quarterly or yearly one what is not reserved) and set_aside_cents (the part of quarterly and yearly costs reserved each cycle) instead. pace lists each budgeted category with spent vs limit and status fine|tight|over.',
  input: z.object({ cycle_offset: offset }).strip(),
  run: async ({ cycle_offset }, ctx) => {
    const c = cycleAt(ctx, cycle_offset);
    const q = cycleQuantities(await loadCycleInputs(ctx.db, c));
    const budgets = await listBudgetsWithSpend(ctx.db, c.start, c.end);
    return envelope(ctx, cycle_offset, {
      income_expected_cents: q.incomeExpectedCents, income_received_cents: q.incomeReceivedCents, fixed_due_cents: q.fixedDueCents, fixed_monthly_due_cents: q.fixedForLeftCents, instalments_due_cents: q.instalmentsDueCents, fixed_paid_cents: q.fixedPaidCents,
      fixed_remaining_cents: q.fixedRemainingCents, set_aside_cents: q.setAsideCents, savings_target_cents: q.savingsTargetCents, variable_spent_cents: q.variableSpentCents,
      liabilities_cents: q.liabilitiesCents, safe_cents: q.safeCents, per_day_cents: q.perDayCents, days_left: q.daysLeft,
      pace: budgets.map((b) => ({ category: b.key, spent_cents: b.spentCents, limit_cents: b.limitCents, status: paceStatus(b.spentCents, b.limitCents, c) })),
    });
  },
});

defineTool({
  name: 'query_transactions',
  description: 'Bank transactions in a date range (from/to yyyy-MM-dd, inclusive), newest first, optionally one category key or a merchant name. amount_cents is integer cents, negative = spent. min_cents/max_cents filter on the size of the amount. Max 50 rows; narrow the range or category for more detail. loose_match true: no name holds the merchant name you gave as a word of its own and these hold it inside another word, so they can be somebody else; say so.',
  input: z.object({ from: day, to: day, category: z.string().optional(), merchant: z.string().max(60).optional(), min_cents: z.number().int().min(0).optional(), max_cents: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(50).default(50) }).strip(),
  run: async (a, ctx) => {
    const found = a.merchant ? namesWith(await paymentNames(ctx.db, a), a.merchant) : null;
    const rows = await listTransactions(ctx.db, { cycleStart: a.from, cycleEnd: a.to, categoryId: a.category ? await categoryId(ctx, a.category) : undefined, names: found?.names, minAbsCents: a.min_cents, maxAbsCents: a.max_cents, limit: a.limit });
    const people = await personNamedKeys(ctx.db, [...new Set(rows.map((r) => r.merchantKey))]);
    // A row that has no name yet shows the bank's whole text on the screens: that is no name to give.
    const merchant = (r: (typeof rows)[number]) => (r.displayName === r.descriptionRaw ? null : payee(r.merchantKey, r.displayName, people));
    return envelope(ctx, 0, { rows: rows.map((r) => ({ date: r.bookingDate, merchant: merchant(r), category: r.categoryKey, amount_cents: r.amountCents, has_receipt: r.receiptId != null, needs_review: r.needsReview })), ...(found?.loose && { loose_match: true }) });
  },
});

defineTool({
  name: 'get_category_history',
  description: 'Spend in one category key per pay cycle, oldest first, for the last `cycles` cycles (1–12, the current one included). Integer cents, positive = spent.',
  input: z.object({ category: z.string(), cycles: z.number().int().min(1).max(12).default(6) }).strip(),
  run: async ({ category, cycles }, ctx) => {
    await categoryId(ctx, category);
    const i = await analytics(ctx);
    const idxs = i.cycles.filter((c) => c.idx > i.current - cycles);
    return envelope(ctx, 0, { category, series: idxs.map((c) => ({ cycle_start: c.start, total_cents: totalsBy(i, 'category', null, c.idx)[category] ?? 0 })) });
  },
});

defineTool({
  name: 'get_receipt_items',
  description: 'Lines on receipts in a date range (yyyy-MM-dd, inclusive), newest first, optionally one shop name or item kind (staple, fresh, snack, drink, alcohol, ready_meal, household, personal_care, nonfood, other). price_cents is the line total in integer cents. Max 100 rows. loose_match true: no shop holds the name you gave as a word of its own and these hold it inside another word, so they can be another shop; say so.',
  input: z.object({ from: day, to: day, merchant: z.string().max(60).optional(), item_kind: z.enum(KINDS).optional(), limit: z.number().int().min(1).max(100).default(100) }).strip(),
  run: async (a, ctx) => {
    const found = a.merchant ? namesWith(await receiptShops(ctx.db, a), a.merchant) : null;
    const items = await listReceiptItems(ctx.db, { from: a.from, to: a.to, merchants: found?.names, kind: a.item_kind, limit: a.limit });
    return envelope(ctx, 0, { items: items.map((x) => ({ date: x.date, merchant: x.merchant, name: x.name, kind: x.kind, price_cents: x.priceCents })), ...(found?.loose && { loose_match: true }) });
  },
});

defineTool({
  name: 'get_grocery_breakdown',
  description: 'Receipt totals by item kind (staple, fresh, snack, drink, alcohol, ready_meal, household, …) per pay cycle, newest first, for the last `cycles` cycles (1–6). Integer cents. with_receipt_pct is the share of grocery spend that has a receipt, 0–100.',
  input: z.object({ cycles: z.number().int().min(1).max(6).default(3) }).strip(),
  run: async ({ cycles }, ctx) => {
    const i = await analytics(ctx);
    const out = [];
    for (let n = 0; n < cycles; n++) {
      const c = cycleAt(ctx, -n);
      const cov = receiptCoverage(i, i.current - n, CATEGORY_KEY.groceries);
      out.push({ cycle_start: c.start, by_kind: (await itemKindTotals(ctx.db, c.start, c.end)).map((k) => ({ kind: k.kind, total_cents: k.totalCents })), with_receipt_pct: Math.round(cov.share * 100) });
    }
    return envelope(ctx, 0, { cycles: out });
  },
});

defineTool({
  name: 'get_commitments',
  description: 'The fixed costs in the plan: label, amount (integer cents), frequency monthly|quarterly|yearly, due day of the month, category key.',
  input: z.object({}).strip(),
  run: async (_a, ctx) => {
    const rows = (await listCommitmentDetails(ctx.db)).filter((c) => c.confirmed);
    return envelope(ctx, 0, { commitments: rows.map((c) => ({ label: c.label, amount_cents: c.amountCents, frequency: c.cadence, due_day: c.dueDay, category: c.categoryKey })) });
  },
});

defineTool({
  name: 'get_upcoming',
  description: 'What is still due from today for the next `days` days (1–60), soonest first: unpaid fixed costs (yearly and quarterly bills among them) and pay-later or debt instalments. amount_cents is integer cents to pay; a payment whose amount is not known and a contract notice date are left out. balance_after_cents is the current balance minus all of them and minus any bill or instalment that has passed, and any wish marked bought, that is not booked yet (null without a known balance).',
  input: z.object({ days: z.number().int().min(1).max(60).default(14) }).strip(),
  run: async ({ days }, ctx) => {
    // Plan, Due's own list (loadDue), so the answer shows what the screen shows.
    const due = await loadDue(ctx.db, ctx.now, days);
    const items = due.items.flatMap((d) => (d.amountCents == null ? [] : [{ date: d.day, label: d.label, amount_cents: d.amountCents, kind: d.source === 'outstanding' ? 'instalment' as const : 'commitment' as const }]));
    const total = items.reduce((s, x) => s + x.amount_cents, 0);
    return envelope(ctx, 0, { items, balance_after_cents: due.balanceNowCents == null ? null : due.balanceNowCents - due.openCents - total });
  },
});

defineTool({
  name: 'get_goals',
  description: 'Savings goals: label, target, saved so far and monthly contribution (integer cents), and whether it is the Buffer (the emergency fund, always first).',
  input: z.object({}).strip(),
  run: async (_a, ctx) => envelope(ctx, 0, { goals: (await listGoals(ctx.db)).map((g) => ({ label: g.label, target_cents: g.targetCents, saved_cents: g.plan ? plannedSavedCents(g.plan, cycleAt(ctx, 0).end) : g.savedCents, monthly_cents: g.monthlyContributionCents, deadline: g.deadline, is_buffer: g.isBuffer })) }),
});

const shortOut = (s: Shortage | null) => s && { day: s.day, cents: s.cents, most_cents: s.mostCents, most_day: s.mostDay, not_on_due_cents: s.beyondDueCents };
const OLDER_WORD = { yes: 'fits', notYet: 'tight', no: 'notNow' } as const;

defineTool({
  name: 'check_purchase',
  description: 'Can the owner afford one single payment of amount_cents (integer cents, the whole price; for several things together their total)? Read-only. It cannot answer for something that comes back every week, month or year, such as a lease or a subscription: say that. on is the day of buying in the owner\'s own words (next Saturday, in maart, 12 dec 2026); leave it out for today and never work a date out yourself. day in the result is the day that was read: name it. shared is equal or income when the household shares it: the budget takes the owner\'s part, the account pays all of it; an own amount for the owner\'s part cannot be given here: say so. answer (yes|notYet|no) holds for the budget and the account together; repeat it as it is. reason: fits; tight (less than half of the usual amount per day would stay); below_zero; short (the accounts would go below zero, first on short.day, and by short.most_cents on short.most_day); income_not_in (the income of this period has not arrived); buffer_low. sum is Left to spend of that period before and after, due_cents is still to pay before payday and already taken off. later_short: it fits, but a later period ends short with or without it: say so with its most_cents and most_day. fits_on is the payday on which a notYet fits; null means no date can be given. plan is a saving plan for a no. balance_known false means that only the budget was looked at: say so. balance_as_of is the day of the balance: name it when it is older than yesterday; null means that the day is not known. counted_since: the bank is known up to day, and cents is counted as spent after it: say so. amounts_not_known are bills whose amount or month nobody knows: name them. saving_plan_in_the_way: without a saving plan for something else, which takes cents_a_period of that period, it would fit: say so. short.put_aside_by_saving_plans_cents is on the accounts and kept for such plans, so it is not there for this. label is what the owner calls the thing: give it when they name one, for a thing with a saving plan of its own is found by it; put_aside_for_this_cents is what that plan has put aside by then, and this_cents is what is still to be paid from Left to spend. share_note income_missing_counted_half means that an income is not known and half was taken, no_household that there is nobody to share with in the app and the whole price was counted: say so. ready false means no answer; missing is income (a payday and an income are needed first), balance (the bank is known only up to balance_as_of, too long ago for an answer: connection says what is needed first: none, the newest bank statement; live, that the app reads the bank again; ended, that the bank is connected again; accounts_old of accounts_total accounts are that old, their names are in the app), date (the day was not understood, has passed or is further than a year; today is given: ask which day) or amount (the owner\'s part is nothing). With a category key also that category\'s spend after buying against its limit. word is the same answer in older words. For what if I cancel or cut something use simulate_plan.',
  input: z.object({ amount_cents: z.number().int().positive(), on: z.string().max(40).optional(), shared: z.enum(['equal', 'income']).optional(), category: z.string().optional(), label: z.string().max(80).optional() }).strip(),
  run: async (a, ctx) => {
    // The sheet's own facts and function, so the Assistant and the app cannot give two answers. The facts take the payday and the salary dates from the same rows as ctx.
    // The day is read here from the owner's own words, as the sheet reads it: the model does not know what day it is, so a day it works out can be in another
    // year. One that has passed is a mistake then, where on the sheet the owner sees it and it means today (C-16).
    const today = amsterdamDay(ctx.now), when = parseWhen(a.on ?? '', today);
    if (!when.understood || (when.on != null && when.on < today)) return envelope(ctx, 0, { ready: false, missing: 'date', today });
    const facts = await loadAffordFacts(ctx.db, ctx.now);
    const v = affordView(facts, when.on);
    if (!v.ready) return envelope(ctx, 0, { ready: false, missing: v.missing, ...(v.missing === 'balance' && { balance_as_of: v.balanceAsOf, accounts_old: v.old, accounts_total: v.total, connection: v.bank }) });
    const mine = yourShare(a.amount_cents, a.shared ? { mode: a.shared } : null, facts.split);
    const r = affordAnswer(v, { yourCents: mine.cents, fullCents: a.amount_cents, saving: planOfThing(v.plans, a.label ?? '', mine.cents) });
    if (!r) return envelope(ctx, 0, { ready: false, missing: 'amount' }); // your part of a cent or two can be nothing
    // The budget of the category is this period's, and until a shared purchase can be split it shows the whole amount.
    const c = cycleAt(ctx, 0);
    const b = a.category && !r.period.isLater ? (await listBudgetsWithSpend(ctx.db, c.start, c.end)).find((x) => x.key === a.category) : undefined;
    if (a.category && !b) await categoryId(ctx, a.category);
    return envelope(ctx, 0, {
      ready: true, day: v.day, answer: r.answer, word: OLDER_WORD[r.answer], reason: r.reason, amount_cents: a.amount_cents, your_share_cents: mine.cents,
      share_note: a.shared && !facts.split ? 'no_household' : mine.fellBack ? 'income_missing_counted_half' : null,
      sum: {
        left_cents: r.sum.leftCents, this_cents: r.sum.thisCents, remaining_cents: r.sum.remainingCents, days: r.sum.days, per_day_after_cents: r.sum.perDayAfterCents,
        usual_per_day_cents: r.sum.usualPerDayCents, due_cents: r.takenOff.reduce((sum, x) => sum + x.amountCents, 0),
      },
      period: { start: r.period.start, end: r.period.end },
      // A saving plan of something else that is the reason, as the sheet says it (C-50), but without its name: that is what the owner is saving for.
      short: r.short && { ...shortOut(r.short), put_aside_by_saving_plans_cents: r.heldBack.reduce((sum, x) => (x.kind === 'plan' ? sum + x.cents : sum), 0) }, saving_plan_in_the_way: r.blockedBy && { cents_a_period: r.blockedBy.cents }, put_aside_for_this_cents: r.savedCents,
      later_short: shortOut(r.laterShort), fits_on: r.fitsOn,
      plan: r.plan && { per_period_cents: r.plan.perPeriodCents, periods: r.plan.periods, last_cents: r.plan.lastCents, starts_on: r.plan.startsOn, ready_on: r.plan.readyOn },
      balance_known: r.balance === 'known', balance_as_of: r.balanceAsOf, counted_since: r.since && { day: r.since.day, cents: r.since.cents }, amounts_not_known: r.unknown,
      ...(b && { category: b.key, category_after_cents: b.spentCents + a.amount_cents, category_limit_cents: b.limitCents }),
    });
  },
});

defineTool({
  name: 'get_reference_budgets',
  description: 'Per budgeted category: the Nibud reference for the household (a benchmark, not advice), the owner\'s limit, the six-cycle median and this cycle\'s spend. Integer cents; reference/median null when unknown.',
  input: z.object({}).strip(),
  run: async (_a, ctx) => {
    const c = cycleAt(ctx, 0);
    return envelope(ctx, 0, { rows: (await listBudgetsWithSpend(ctx.db, c.start, c.end)).map((b) => ({ category: b.key, reference_cents: b.referenceCents, limit_cents: b.limitCents, median_cents: b.medianCents, spent_cents: b.spentCents })) });
  },
});

defineTool({
  name: 'get_leaks',
  description: 'The biggest small, frequent spends of a pay cycle (cycle_offset 0 = current): frequent small merchants, habit categories, and snacks & drinks on receipts. Top 5 by total, integer cents.',
  input: z.object({ cycle_offset: offset }).strip(),
  run: async ({ cycle_offset }, ctx) => {
    const leaks = await cycleLeaks(ctx.db, cycleAt(ctx, cycle_offset));
    const people = await personNamedKeys(ctx.db, leaks.map((l) => l.id));
    return envelope(ctx, cycle_offset, { leaks: leaks.map((l) => ({ label: payee(l.id, l.label, people), kind: l.kind, total_cents: l.totalCents, ...('count' in l.meta ? { count: l.meta.count, median_cents: l.meta.medianCents } : { receipts: l.meta.receipts, share_of_groceries_pct: l.meta.shareOfGroceriesBps / 100 }) })) });
  },
});

defineTool({
  name: 'get_liabilities',
  description: `Debts such as ${payLaterProviders().filter((p) => p.extractionMethod).map((p) => p.name).join(', ')} or a loan: what is still owed, the instalment and the next due date. Integer cents; dates yyyy-MM-dd.`,
  input: z.object({}).strip(),
  run: async (_a, ctx) => envelope(ctx, 0, { liabilities: (await listLiabilities(ctx.db, ctx.now)).map((l) => ({ label: l.label, owed_cents: l.currentBalanceCents, opening_cents: l.openingBalanceCents, instalment_cents: l.instalmentCents, due_day: l.dueDay, next_due: l.nextDue && { date: l.nextDue.date, amount_cents: l.nextDue.cents } })) }),
});

defineTool({
  name: 'get_fixed_with_end_date',
  description: 'Fixed costs that have an end date (a contract: energy, health insurance, phone, internet, insurance), nearest notice deadline first: type, provider, monthly amount in integer cents (0 when unknown), end date and notice period in days.',
  input: z.object({}).strip(),
  run: async (_a, ctx) => envelope(ctx, 0, { fixed_costs: (await listEndingCommitments(ctx.db, ctx.now)).map((c) => ({ label: c.label, type: c.type, provider: c.provider, amount_cents: c.amountCents, end_date: c.endDate, notice_days: c.noticeDays })) }),
});

defineTool({
  name: 'get_calendar',
  description: 'The financial calendar for the next `months` months (1–12): yearly bills, taxes and extra incomes like vakantiegeld, with typical amounts in integer cents (null when unknown). kind is cost|income|admin.',
  input: z.object({ months: z.number().int().min(1).max(12).default(3) }).strip(),
  run: async ({ months }, ctx) => {
    const [y, m0] = amsterdamYearMonth(ctx.now);
    const ahead = Array.from({ length: months }, (_, n) => ((m0 - 1 + n) % 12) + 1);
    const events = (await listCalendarEvents(ctx.db)).filter((e) => ahead.includes(e.month)).map((e) => ({ label: e.label, month: e.month, day: e.day, kind: e.kind, amount_cents: e.typicalAmountCents }));
    // Clarity C6: the yearly and quarterly bills are fixed costs, each on every date it falls due in these months.
    const [from, to] = [monthlyOn(y, m0, 1), addDays(monthlyOn(y, m0 + months, 1), -1)];
    const costs = (await listCommitmentDetails(ctx.db)).filter((c) => c.confirmed && c.cadence !== 'monthly').flatMap((c) => occurrencesBetween({ ...c, dueMonth: c.dueMonth ?? null }, from, to)
      .map((d) => ({ label: c.label, month: Number(d.slice(5, 7)), day: Number(d.slice(8)), kind: 'cost' as const, amount_cents: c.amountUnknown ? null : c.amountCents })));
    return envelope(ctx, 0, { events: [...costs, ...events].sort((a, b) => ahead.indexOf(a.month) - ahead.indexOf(b.month) || (a.day ?? 0) - (b.day ?? 0)) });
  },
});

defineTool({
  name: 'get_spend_tree',
  description: 'Where the money went in a pay cycle (cycle_offset 0 = current): category → subcategory → product, with totals in integer cents and share_of_parent 0–1. depth 1–3 limits the levels. Categories sum to the bank total; "zonder bon" is spend without a receipt.',
  input: z.object({ cycle_offset: offset, depth: z.number().int().min(1).max(3).default(2) }).strip(),
  run: async ({ cycle_offset, depth }, ctx) => {
    const i = await analytics(ctx);
    return envelope(ctx, cycle_offset, { tree: spendTree(i, i.current + cycle_offset).map((n) => treeOut(n, depth)) });
  },
});

defineTool({
  name: 'get_ranked',
  description: 'The biggest spends at one level (category, subcategory or product; parent narrows to one category or subcategory key) in a pay cycle, largest first, with the previous cycle, six-cycle median and trend. Integer cents. Max 50 rows.',
  input: z.object({ level: z.enum(LEVELS).default('category'), parent: z.string().optional(), cycle_offset: offset, limit: z.number().int().min(1).max(50).default(10) }).strip(),
  run: async (a, ctx) => {
    const i = await analytics(ctx);
    return envelope(ctx, a.cycle_offset, { rows: ranked(i, a.level, a.parent ?? null, i.current + a.cycle_offset, a.limit).map(rankedOut) });
  },
});

defineTool({
  name: 'compare_cycles',
  description: 'Spend per key in two pay cycles side by side (offset_a, offset_b; 0 = current, -1 = previous) at one level (category, subcategory or product; parent narrows it). delta_cents = a − b, integer cents.',
  input: z.object({ offset_a: offset, offset_b: z.number().int().min(-12).max(0).default(-1), level: z.enum(LEVELS).default('category'), parent: z.string().optional() }).strip(),
  run: async (a, ctx) => {
    const i = await analytics(ctx);
    const a0 = cycleAt(ctx, a.offset_a);
    const b0 = cycleAt(ctx, a.offset_b);
    return envelope(ctx, a.offset_a, {
      a: { start: a0.start, end: a0.end }, b: { start: b0.start, end: b0.end },
      rows: compare(i, i.current + a.offset_a, i.current + a.offset_b, a.level, a.parent ?? null).filter((r) => r.aCents || r.bCents).map((r) => ({ key: r.key, label: r.label, category: r.categoryKey, a_cents: r.aCents, b_cents: r.bCents, delta_cents: r.deltaCents })),
    });
  },
});

defineTool({
  name: 'get_movers',
  description: 'Subcategories and products whose spend rose or fell most against the previous pay cycle (cycle_offset 0 = current), ten each way. Integer cents.',
  input: z.object({ cycle_offset: offset }).strip(),
  run: async ({ cycle_offset }, ctx) => {
    const i = await analytics(ctx);
    const m = movers(i, i.current + cycle_offset);
    return envelope(ctx, cycle_offset, { up: m.up.map(rankedOut), down: m.down.map(rankedOut) });
  },
});

defineTool({
  name: 'get_patterns',
  description: 'How one product or subcategory (key from get_ranked) is bought over the last six pay cycles: buys per cycle, typical weekday (0 = Sunday), median per buy, unit price now and six cycles ago (integer cents), and the split per shop.',
  input: z.object({ level: z.enum(['product', 'subcategory']).default('subcategory'), key: z.string() }).strip(),
  run: async ({ level, key }, ctx) => {
    const i = await analytics(ctx);
    const p = patterns(i, level, key, i.current);
    return envelope(ctx, 0, {
      key, buys_per_cycle: p.buysPerCycle, typical_weekday: p.typicalWeekday ?? null, per_buy: { quantity: p.perBuy.quantity, unit: p.perBuy.unit, cents: p.perBuy.cents },
      unit_price_now_cents: p.unitPriceNowCents, unit_price_6_ago_cents: p.unitPrice6AgoCents, price_drift_pct: p.priceDriftPct,
      store_split: p.storeSplit.map((s) => ({ store: s.store, total_cents: s.totalCents, unit_price_cents: s.unitPriceCents })), same_month_last_year_cents: p.sameMonthLastYearCents,
    });
  },
});

defineTool({
  name: 'get_receipt_coverage',
  description: 'How much of a pay cycle\'s spend per category (cycle_offset 0 = current) has a receipt: covered and total in integer cents, share 0–1. Item-level answers are only as complete as this coverage.',
  input: z.object({ cycle_offset: offset }).strip(),
  run: async ({ cycle_offset }, ctx) => {
    const i = await analytics(ctx);
    const idx = i.current + cycle_offset;
    const keys = Object.keys(totalsBy(i, 'category', null, idx)).sort();
    return envelope(ctx, cycle_offset, {
      from_cycle: i.cycles[dataStart(i)]?.start ?? null,
      rows: keys.map((k) => { const r = receiptCoverage(i, idx, k); return { category: k, covered_cents: r.coveredCents, total_cents: r.totalCents, share: Math.round(r.share * 1000) / 1000 }; }),
    });
  },
});

defineTool({
  name: 'simulate_plan',
  description: 'What-if for the current pay cycle, without saving anything: change budget limits by delta_cents per category key (negative = spend less), drop fixed costs by label, optionally another monthly savings amount. Returns free money and per day before and after, in integer cents; gap_cents > 0 means the plan does not fit the income.',
  input: z.object({
    changes: z.array(z.object({ category: z.string(), delta_cents: z.number().int() }).strip()).max(20).default([]),
    commitment_removals: z.array(z.string()).max(20).default([]),
    savings_cents: z.number().int().min(0).optional(),
  }).strip(),
  run: async (a, ctx) => {
    const i = await planInputs(ctx);
    for (const ch of a.changes) if (!i.categories.some((c) => c.key === ch.category)) throw new Error(`unknown budget category ${ch.category}; use a key from get_reference_budgets`);
    const ids = a.commitment_removals.map((label) => {
      const c = i.commitments.find((x) => x.label.toLowerCase() === label.trim().toLowerCase());
      if (!c) throw new Error(`unknown fixed cost ${label}; use a label from get_commitments that counts in this cycle`);
      return c.id;
    });
    const before = simulatePlan(i, [], []);
    const after = simulatePlan(i, a.changes.map((c) => ({ key: c.category, deltaCents: c.delta_cents })), ids, a.savings_cents);
    return envelope(ctx, 0, {
      free_cents: after.freeCents, per_day_cents: after.perDayCents, savings_cents: after.savingsCents, gap_cents: after.gapCents,
      before: { free_cents: before.freeCents, per_day_cents: before.perDayCents },
      limits: after.rows.map((r) => ({ category: r.key, limit_cents: r.limitCents })),
    });
  },
});

defineTool({
  name: 'get_plan_proposal',
  description: 'The plan generator\'s budget proposal for the current pay cycle: per category the current limit and the proposed one (integer cents) with the reason (baseline = six-cycle median, discretionary_cut, grocery_cut, floor = Nibud floor reached, protected). gap_cents is how far the medians overshoot the income after fixed costs, provisions and savings. Nothing is applied.',
  input: z.object({}).strip(),
  run: async (_a, ctx) => {
    const p = proposePlan(await planInputs(ctx));
    return envelope(ctx, 0, {
      gap_cents: p.gapCents, remaining_gap_cents: p.explanation.remainingGapCents, buffer_on_track: p.explanation.bufferOnTrack,
      rows: p.rows.map((r) => ({ category: r.key, current_cents: r.currentCents, proposed_cents: r.proposedCents, delta_cents: r.deltaCents, reason: r.reason })),
      totals: { current_cents: p.totals.currentCents, proposed_cents: p.totals.proposedCents, delta_cents: p.totals.deltaCents },
    });
  },
});

defineTool({
  name: 'get_health_score',
  description: 'Financial health per closed pay cycle, oldest first, for the last `cycles` cycles (1–12): savings rate (% of income moved to savings), buffer (months of fixed costs plus median variable spend the Buffer covers), fixed-cost share and discretionary share of income (%). Four separate numbers, no overall score.',
  input: z.object({ cycles: z.number().int().min(1).max(12).default(6) }).strip(),
  run: async ({ cycles }, ctx) => envelope(ctx, 0, {
    rows: (await listHealth(ctx.db, cycles)).map((r) => ({ cycle_start: r.cycleStart, savings_rate_pct: r.savingsRateBps / 100, buffer_months: r.bufferMonthsX100 == null ? null : r.bufferMonthsX100 / 100, fixed_ratio_pct: r.fixedRatioBps / 100, discretionary_ratio_pct: r.discretionaryRatioBps / 100 })),
  }),
});

// Winkels (stores spec §2.5.4): the spend at one store the owner names ("hoeveel bij de AH deze maand?"), resolved
// through the store identity (name, spellings, fuzzy name) and summed as the store screen sums it: each purchase
// once across bank, receipts, orders and pay-later, refunds subtracted. Read-only; no IBAN or possibly private
// name (a transfer payee's without a legal form) in the name, key or link.
defineTool({
  name: 'store_spend',
  description: 'Spend at one shop or service, named as the owner says it (e.g. "ah", "bol.com", "Kruidvat"), between from and to (yyyy-MM-dd, inclusive; default the current pay cycle). total_cents is integer cents spent there with refunds subtracted, each purchase counted once across the bank, receipts, order e-mails and pay-later; count is the number of purchases. link opens the store in the app (null when there is none). An unknown store gives error not_found with up to 3 suggestions. loose_match true: no shop is called so and this one only looks like it; say so.',
  input: z.object({ store: z.string().min(1).max(60), from: day.optional(), to: day.optional() }).strip(),
  run: async (a, ctx) => {
    const c = cycleAt(ctx, 0);
    const found = await findStore(ctx.db, a.store, { cycle: c, today: amsterdamDay(ctx.now) });
    if ('suggestions' in found) return envelope(ctx, 0, { error: 'not_found', suggestions: found.suggestions });
    const range = { from: a.from ?? c.start, to: a.to ?? c.end };
    const ps = await storePurchases(ctx.db, found.store.key, range);
    const people = await personNamedKeys(ctx.db);
    const name = payee(found.store.key, found.store.name, people);
    const key = typeof name === 'string' ? await linkKeyFor(ctx.db, found.store.key, people) : null; // the key of a receipt can hold the name of a person
    return envelope(ctx, 0, {
      store: { key, name }, from: range.from, to: range.to,
      total_cents: ps.reduce((s, p) => s + p.cents, 0), count: ps.filter((p) => p.status !== 'refunded').length, link: key ? `/shopping/shops/${pathParam(key)}` : null,
      ...(found.loose && { loose_match: true }),
    });
  },
});
