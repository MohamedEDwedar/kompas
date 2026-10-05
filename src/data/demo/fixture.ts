import taxonomy from '../seed/taxonomy.json';
import type { InferInsertModel } from 'drizzle-orm';
import { schema } from '../schema';
import * as t from '../schema';

export type Fixture = { [K in keyof typeof schema]?: InferInsertModel<(typeof schema)[K]>[] };

/** Every row is written at this instant; DEMO_NOW is 13 Sep 2026 12:00 +02:00. */
const T = '2026-09-13T12:00:00.000Z';

/*
 * Cycle 24 Aug - 23 Sep 2026 (payday 24th), today 13 Sep, 11 days left.
 * The salary rose to EUR 3.300 with the 24 Aug 2026 payment; the six closed cycles before it keep EUR 2.450.
 * Arithmetic the engine (Task 8) reads back out of these rows:
 *   income_expected      330000   Salaris Werkgever B.V., monthly on the 24th (the only source due in the cycle)
 *   fixed_due            183000   14 active commitments, each storing the amount due in this cycle
 *   fixed_paid            68000   13 in-cycle debits with a commitmentId (everything except Huur)
 *   fixed_remaining      115000   Huur, expected 24 Sep -> Today's "Vaste lasten nog te betalen EUR 1.150,00"
 *   provisions_monthly    16500   Vakantie 10000 + Eigen risico 3200 + APK/onderhoud 3300
 *   savings_target        25000   Buffer goal (the laptop goal contributes 0 until the buffer is full)
 *   variable_spent        64270   debits in categories 1-7 without a commitmentId, 24 Aug - 23 Sep
 *   safe_to_spend         41230   330000 - 183000 - 16500 - 25000 - 64270, the hero's EUR 412,30 over 11 days
 * Per-category variable spend equals the prototype's BUDGETS.spent. The 70 cents by which the agreed total
 * (642,70) exceeds the rounded rulers sits in Overig (2270, rendered "EUR 23 van EUR 80"), per ruling K.
 * The Huur debit is dated 23 Aug (August's rent, previous cycle) so September's rent is still outstanding;
 * the prototype groups it under "24 aug" but then also claims EUR 680 paid / EUR 1.150 left, which only holds here.
 */

// Ids for the three transactions a receipt points back at, so neither side depends on array position.
// albertHeijn > lidl (both > every other 12 Sep id) so `desc(id)` reproduces the prototype's authored
// within-day row order (Albert Heijn, Lidl, Coffee Company) — see ORDER below for the same fix on
// every other multi-row day (task-9-fix-round-3: transactions.ts's listTransactions orders by
// desc(bookingDate), desc(id), and bookingDate carries no time, so ties collapse to id order).
const TX = { albertHeijn: 102, lidl: 101, jumbo: 103 } as const;

// Explicit ids for transactions that share a bookingDate with another transaction shown the same day
// in the prototype's TX array (prototype/parts/7-js.html) — high-to-low within each day reproduces
// that day's authored row order under `desc(id)`. Values are well outside the natural 1-44 / 101-103
// ranges so they can't collide with another row's id; only the relative order within each group
// matters, not the absolute numbers.
// (the prototype's "24 aug" group needs no entry here: Werkgever books 24 Aug and Huur 23 Aug — see
// Huur's own comment below — so bookingDate desc alone already orders them correctly, no id tie to break.)
const ORDER = {
  bakkerij3Sep: 230, auto3Sep: 231, // 3 sep: Autoverzekering, then Bakkerij Van Dijk
  disney11Sep: 201, thuisbezorgd11Sep: 202, bolcom11Sep: 203, // 11 sep: bol.com, Thuisbezorgd, Disney+
  cc10Sep: 210, ziggo10Sep: 211, // 10 sep: Ziggo, then Coffee Company
  ns9Sep: 220, spotify9Sep: 221, // 9 sep: Spotify, then NS
} as const;

let txId = 0;
type Tx = InferInsertModel<typeof t.transactions>;
type Kind = InferInsertModel<typeof t.categories>['kind'];
const tx = (bookingDate: string, amountCents: number, displayName: string, extra: Partial<Tx> = {}): Tx => ({
  id: ++txId,
  accountId: 1,
  bookingDate,
  amountCents,
  descriptionRaw: 'BEA, Betaalpas - ' + displayName.toUpperCase(),
  merchantKey: displayName.toLowerCase(),
  displayName,
  source: 'camt',
  dedupeHash: 'demo-tx-' + txId,
  needsReview: 0,
  createdAt: T,
  ...extra,
});

const rule = (id: number, merchantKey: string, displayName: string, categoryId: number, confidence = 0.98) => ({
  id, merchantKey, displayName, categoryId, confidence, source: 'seed' as const, createdAt: T, updatedAt: T,
});

export const fixture: Fixture = {
  // The taxonomy's first 13 rows (src/data/seed/taxonomy.json), ids 1-13: demo and real databases share them.
  categories: taxonomy.slice(0, 13).map((c, i) => ({ id: i + 1, key: c.key, name: c.name, kind: c.kind as Kind })),

  // 181240 + 24015 = 205255 -> Today "EUR 2.052,55 - 2 rekeningen"; ABN alone is the nopayday "EUR 1.812,40".
  accounts: [
    { id: 1, provider: 'abnamro', externalId: 'demo-abn-1', iban: 'NL00ABNA0000001234', name: 'ABN AMRO betaal', role: 'current', inBudget: 1, balanceCents: 181240, balanceAsOf: '2026-09-12', createdAt: T, connectionId: 1 },
    { id: 2, provider: 'abnamro', externalId: 'demo-abn-2', iban: 'NL00ABNA0000005678', name: 'ABN AMRO spaar', role: 'savings', inBudget: 0, balanceCents: 96000, balanceAsOf: '2026-09-12', createdAt: T, connectionId: 1 },
    { id: 3, provider: 'bunq', externalId: 'demo-bunq-1', iban: 'NL00BUNQ0000009012', name: 'bunq', role: 'current', inBudget: 1, balanceCents: 24015, balanceAsOf: '2026-09-12', createdAt: T, connectionId: 2 },
  ],

  merchantRules: [
    rule(1, 'albert heijn', 'Albert Heijn', 1),
    rule(2, 'lidl', 'Lidl', 1),
    rule(3, 'jumbo', 'Jumbo', 1),
    rule(4, 'coffee company', 'Coffee Company', 4, 0.72),
    rule(5, 'bakkerij van dijk', 'Bakkerij Van Dijk', 4, 0.64),
    rule(6, 'thuisbezorgd', 'Thuisbezorgd', 3),
    rule(7, 'ns', 'NS', 5),
    rule(8, 'ziggo', 'Ziggo', 10),
    rule(9, 'spotify', 'Spotify', 10),
    rule(10, 'netflix', 'Netflix', 10),
    rule(11, 'disney+', 'Disney+', 10, 0.81),
    rule(12, 'odido', 'Odido', 10),
    rule(13, 'sportschool basicfit', 'Sportschool BasicFit', 10),
    rule(14, 'zorgverzekering cz', 'Zorgverzekering · CZ', 12),
    rule(15, 'autoverzekering anwb', 'Autoverzekering · ANWB', 12),
    rule(16, 'inboedelverzekering', 'Inboedelverzekering', 12),
    rule(17, 'eneco', 'Eneco', 11),
    rule(18, 'woningstichting', 'Huur · Woningstichting', 11),
    rule(19, 'gemeente veghel', 'Gemeente Veghel', 11),
    rule(20, 'waterschap aa en maas', 'Waterschap Aa en Maas', 11, 0.7),
    rule(21, 'brabant water', 'Brabant Water', 11),
    rule(22, 'werkgever b.v.', 'Werkgever B.V.', 8),
    rule(23, 'klarna', 'Klarna', 9),
    rule(24, 'bol.com', 'bol.com', 6),
  ],

  // Avatar initials (task-5-fix1.md ruling R4): PlanIncome's static markup shows "WB"/"VG"/"13" — WB is
  // the counterparty's (not the category's) initials, and "13" isn't alphabetic at all, so neither comes
  // from any general split-on-"·" formula. Set explicitly; a source without one falls back to that rule.
  incomeSources: [
    { id: 1, label: 'Salaris · Werkgever B.V.', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, merchantRuleId: 22, isPrimary: 1, confirmed: 1, active: 1, initials: 'WB' },
    { id: 2, label: 'Vakantiegeld', amountCents: 196000, cadence: 'yearly', month: 5, isPrimary: 0, confirmed: 0, active: 1, detectedJson: '{"seen":3,"lastSeen":"2026-05-24"}', initials: 'VG' },
    { id: 3, label: '13e maand', amountCents: 245000, cadence: 'yearly', month: 12, isPrimary: 0, confirmed: 0, active: 1, detectedJson: '{"seen":1,"lastSeen":"2025-12-24"}', initials: '13' },
  ],

  /*
   * 14 rows, EUR 1.830,00 due this cycle. Ten come from Screen/PlanFixed (Wonen: Huur, Energie · Eneco,
   * Gemeente; Verzekeringen: Zorgverzekering, Autoverzekering; Abonnementen: Ziggo, Odido, Sportschool,
   * Netflix, Spotify — exact markup order, task-5-fix1.md ruling R2, kept via `sortOrder`). The four that
   * close the EUR 99,00 gap between those ten (EUR 1.731,00) and the EUR 1.830,00 the plan hub and UI spec
   * 11.2 both state are: Disney+ 8,99 - Waterschap Aa en Maas 17,67 - Inboedel- & aansprakelijkheidsverzekering
   * 43,34 - Brabant Water 29,00 (per kwartaal); Today's totals, alerts and tx-detail-commit/-pending all
   * depend on at least one of these four (Disney+: alert `commitment_detected:11`, the 11 sep tx's
   * commitmentId; the other three: Today's EUR 1.830/680/1.150 totals), so `showInFixed: 0` hides them
   * from PlanFixed rather than removing them. The five unconfirmed rows are exactly the prototype's
   * CANDIDATES list (Screen/PlanConfirm) — a separate, deliberately independent literal in
   * src/data/repos/candidates.ts (see that file's own header comment).
   */
  commitments: [
    { id: 1, label: 'Huur', amountCents: 115000, cadence: 'monthly', dueDay: 24, categoryId: 11, merchantRuleId: 18, confirmed: 1, active: 1, sortOrder: 1, showInFixed: 1, provider: 'Housing association' },
    { id: 2, label: 'Energie · Eneco', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryId: 11, merchantRuleId: 17, confirmed: 1, active: 1, sortOrder: 2, showInFixed: 1, type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate, 12 months' },
    { id: 3, label: 'Odido', amountCents: 2700, cadence: 'monthly', dueDay: 15, categoryId: 10, merchantRuleId: 12, confirmed: 0, active: 1, detectedJson: '{"seen":7,"lastSeen":"2026-08-15","sure":true}', sortOrder: 2, showInFixed: 1, type: 'phone', provider: 'Odido', startDate: '2025-01-15', endDate: '2027-01-15', noticeDays: 30, notes: 'ends 15 Jan, 30 days notice' },
    // Once confirmed, the Fixed row shows the curated name "Gemeente" (3-scan-plan.html:117), not the
    // detected candidate's own "Gemeente Veghel" (7-js.html CANDIDATES / repos/candidates.ts) — task-5-
    // fix2.md fix #1.
    { id: 4, label: 'Gemeente', amountCents: 9500, cadence: 'quarterly', dueDay: 1, categoryId: 11, merchantRuleId: 19, confirmed: 0, active: 1, detectedJson: '{"seen":2,"lastSeen":"2026-07-01","sure":false}', sortOrder: 3, showInFixed: 1 },
    { id: 5, label: 'Autoverzekering', amountCents: 6800, cadence: 'monthly', dueDay: 3, categoryId: 12, merchantRuleId: 15, confirmed: 1, active: 1, sortOrder: 2, showInFixed: 1, type: 'insurance', provider: 'ANWB', startDate: '2025-06-01', endDate: '2027-06-01', noticeDays: 30, notes: 'ends 1 Jun' },
    { id: 6, label: 'Ziggo', amountCents: 5200, cadence: 'monthly', dueDay: 10, categoryId: 10, merchantRuleId: 8, confirmed: 1, active: 1, sortOrder: 1, showInFixed: 1, type: 'internet', provider: 'Ziggo', startDate: '2024-09-10', noticeDays: 30, notes: 'cancel monthly' },
    { id: 7, label: 'Zorgverzekering', amountCents: 14200, cadence: 'monthly', dueDay: 28, categoryId: 12, merchantRuleId: 14, confirmed: 1, active: 1, sortOrder: 1, showInFixed: 1, type: 'health_insurance', provider: 'CZ', startDate: '2026-01-01', endDate: '2026-12-31', noticeDays: 31, notes: 'switch 12 Nov – 31 Dec' },
    { id: 8, label: 'Sportschool', amountCents: 2900, cadence: 'monthly', dueDay: 1, categoryId: 10, merchantRuleId: 13, confirmed: 0, active: 1, detectedJson: '{"seen":6,"lastSeen":"2026-09-01","sure":true}', sortOrder: 3, showInFixed: 1 },
    { id: 9, label: 'Netflix', amountCents: 1200, cadence: 'monthly', dueDay: 6, categoryId: 10, merchantRuleId: 10, confirmed: 1, active: 1, sortOrder: 4, showInFixed: 1 },
    { id: 10, label: 'Spotify', amountCents: 1100, cadence: 'monthly', dueDay: 9, categoryId: 10, merchantRuleId: 9, confirmed: 1, active: 1, sortOrder: 5, showInFixed: 1 },
    { id: 11, label: 'Disney+', amountCents: 899, cadence: 'monthly', dueDay: 11, categoryId: 10, merchantRuleId: 11, confirmed: 0, active: 1, detectedJson: '{"seen":3,"lastSeen":"2026-09-11","sure":true}', sortOrder: 6, showInFixed: 0 },
    { id: 12, label: 'Waterschap Aa en Maas', amountCents: 1767, cadence: 'monthly', dueDay: 8, categoryId: 11, merchantRuleId: 20, confirmed: 0, active: 1, detectedJson: '{"seen":1,"lastSeen":"2026-03-12","sure":false}', sortOrder: 4, showInFixed: 0 },
    { id: 13, label: 'Inboedel- & aansprakelijkheidsverzekering', amountCents: 4334, cadence: 'monthly', dueDay: 5, categoryId: 12, merchantRuleId: 16, confirmed: 1, active: 1, sortOrder: 3, showInFixed: 0 },
    { id: 14, label: 'Brabant Water', amountCents: 2900, cadence: 'quarterly', dueDay: 5, categoryId: 11, merchantRuleId: 21, confirmed: 1, active: 1, sortOrder: 5, showInFixed: 0 },
  ],

  // `covered` (task-5-fix1.md ruling R4): Screen/PlanProvisions shows Vakantie and Eigen risico "gedekt",
  // APK & onderhoud "niet gedekt" — not `monthlySetAsideCents * 12 >= annualAmountCents` (Eigen risico is
  // € 1/year short of that and still "gedekt"), so this is the prototype's own literal per Vakantie ruling
  // 0; no formula reproduces it.
  provisions: [
    { id: 1, label: 'Vakantie', annualAmountCents: 120000, monthlySetAsideCents: 10000, nextDue: '2027-07-01', categoryId: 7, active: 1, covered: 1 },
    { id: 2, label: 'Eigen risico', annualAmountCents: 38500, monthlySetAsideCents: 3200, nextDue: '2027-01-01', categoryId: 12, active: 1, covered: 1 },
    { id: 3, label: 'APK & onderhoud', annualAmountCents: 40000, monthlySetAsideCents: 3300, nextDue: '2027-04-01', categoryId: 5, active: 1, covered: 0 },
  ],

  budgets: [
    { id: 1, categoryId: 1, limitCents: 48000, referenceCents: 42000, medianCents: 54000, createdAt: T },
    { id: 2, categoryId: 2, limitCents: 9000, referenceCents: 6000, medianCents: 11000, createdAt: T },
    { id: 3, categoryId: 3, limitCents: 6000, referenceCents: null, medianCents: 5800, createdAt: T },
    { id: 4, categoryId: 4, limitCents: 4000, referenceCents: null, medianCents: 3800, createdAt: T },
    { id: 5, categoryId: 5, limitCents: 12000, referenceCents: 11000, medianCents: 9500, createdAt: T },
    { id: 6, categoryId: 6, limitCents: 15000, referenceCents: 7000, medianCents: 12000, createdAt: T },
    { id: 7, categoryId: 7, limitCents: 8000, referenceCents: null, medianCents: 4000, createdAt: T },
  ],

  goals: [
    { id: 1, label: 'Buffer', targetCents: 300000, monthlyContributionCents: 25000, savingsAccountId: 2, manualBalanceCents: 96000, isBuffer: 1, active: 1 },
    { id: 2, label: 'Nieuwe laptop', targetCents: 140000, monthlyContributionCents: 0, savingsAccountId: 2, manualBalanceCents: 0, isBuffer: 0, active: 1 },
  ],

  // Six closed cycles feed the health sparklines; cycle 7 is the open one (24 Aug - 23 Sep).
  cycles: [
    { id: 1, startDate: '2026-02-24', endDate: '2026-03-23', expectedIncomeCents: 245000, actualIncomeCents: 245000, closed: 1 },
    { id: 2, startDate: '2026-03-24', endDate: '2026-04-23', expectedIncomeCents: 245000, actualIncomeCents: 245000, closed: 1 },
    { id: 3, startDate: '2026-04-24', endDate: '2026-05-23', expectedIncomeCents: 245000, actualIncomeCents: 441000, closed: 1, note: 'Vakantiegeld' },
    { id: 4, startDate: '2026-05-24', endDate: '2026-06-23', expectedIncomeCents: 245000, actualIncomeCents: 245000, closed: 1 },
    { id: 5, startDate: '2026-06-24', endDate: '2026-07-23', expectedIncomeCents: 245000, actualIncomeCents: 245000, closed: 1 },
    { id: 6, startDate: '2026-07-24', endDate: '2026-08-23', expectedIncomeCents: 245000, actualIncomeCents: 245000, closed: 1 },
    { id: 7, startDate: '2026-08-24', endDate: '2026-09-23', expectedIncomeCents: 330000, actualIncomeCents: 330000, closed: 0 },
  ],

  healthScores: [
    { id: 1, cycleId: 1, savingsRateBps: 500, bufferMonthsX100: 25, fixedRatioBps: 7500, discretionaryRatioBps: 2100, computedAt: T },
    { id: 2, cycleId: 2, savingsRateBps: 600, bufferMonthsX100: 30, fixedRatioBps: 7500, discretionaryRatioBps: 1900, computedAt: T },
    { id: 3, cycleId: 3, savingsRateBps: 500, bufferMonthsX100: 30, fixedRatioBps: 7500, discretionaryRatioBps: 2000, computedAt: T },
    { id: 4, cycleId: 4, savingsRateBps: 600, bufferMonthsX100: 35, fixedRatioBps: 7600, discretionaryRatioBps: 1900, computedAt: T },
    { id: 5, cycleId: 5, savingsRateBps: 600, bufferMonthsX100: 40, fixedRatioBps: 7500, discretionaryRatioBps: 1800, computedAt: T },
    { id: 6, cycleId: 6, savingsRateBps: 600, bufferMonthsX100: 40, fixedRatioBps: 7500, discretionaryRatioBps: 1800, computedAt: T },
  ],

  receipts: [
    { id: 1, source: 'lidl', externalId: 'LIDL-2026-09-12-0512', merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-09-12T17:41:00.000Z', totalCents: 3418, transactionId: TX.lidl, matchConfidence: 0.99, status: 'confirmed', checkNote: '{"reason":"sum_mismatch","diffCents":50}', createdAt: T },
    // purchasedAt is 10 Sep (not the tx's own 12 Sep booking date): the receipt was scanned two days
    // before the card transaction settled (prototype/parts/2-shell.html:161 "10 sep",
    // 3-scan-plan.html:52 "Albert Heijn, Veghel · 10 sep" — both screens agree independently).
    { id: 2, source: 'ah', externalId: 'AH-2026-09-10-1633', merchant: 'Albert Heijn', store: 'Veghel', purchasedAt: '2026-09-10T12:31:00.000Z', totalCents: 6742, transactionId: TX.albertHeijn, matchConfidence: 1, status: 'confirmed', createdAt: T },
    { id: 3, source: 'photo', merchant: 'Jumbo', store: 'Veghel', purchasedAt: '2026-09-08T16:05:00.000Z', totalCents: 2390, transactionId: TX.jumbo, matchConfidence: 0.91, status: 'confirmed', imagePath: 'receipts/demo-jumbo-2026-09-08.jpg', createdAt: T },
    /*
     * Unlinked (no transactionId): Sheet/LinkReceipt's demo list (prototype/parts/5b-extra-sheets.html:16-28).
     * Already-read receipts just missing a matching bank debit.
     */
    { id: 4, source: 'photo', merchant: 'Jumbo', store: 'Veghel', purchasedAt: '2026-08-23T18:20:00.000Z', totalCents: 2390, status: 'confirmed', imagePath: 'receipts/demo-jumbo-2026-08-23.jpg', createdAt: T },
    // Order e-mails (C1, decision 4): a receipt like any other. Id 6 waits for its bank payment; id 7 is the pay-later order
    // (prototype frames receipt-detail-mail and receipt-detail-paylater); its spend row is the manual bol.com transaction below.
    { id: 6, source: 'mail', externalId: 'mail:name:bol com|1027 4331 02|6150|2026-09-11', merchant: 'bol.com', purchasedAt: '2026-09-11', totalCents: 6150, orderId: '1027 4331 02', paymentMethod: 'ideal', status: 'confirmed', createdAt: T },
    { id: 7, source: 'mail', externalId: 'mail:name:bol com|1027 4431 88|10300|2026-09-11', merchant: 'bol.com', purchasedAt: '2026-09-11', totalCents: 10300, orderId: '1027 4431 88', paymentMethod: 'klarna', transactionId: ORDER.bolcom11Sep, matchConfidence: 1, status: 'confirmed', createdAt: T },
    { id: 5, source: 'lidl', externalId: 'LIDL-2026-08-26-0433', merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-08-26T17:05:00.000Z', totalCents: 4112, status: 'confirmed', createdAt: T },
  ],

  // The Lidl receipt, exactly the prototype's RECEIPT constant: 11 lines summing to EUR 34,18.
  receiptItems: [
    { id: 1, receiptId: 1, name: 'Halfvolle melk 2L', qty: 1, lineTotalCents: 229, itemKind: 'staple' },
    { id: 2, receiptId: 1, name: 'Chips paprika', qty: 1, lineTotalCents: 149, itemKind: 'snack' },
    { id: 3, receiptId: 1, name: 'Bananen 1kg', qty: 1, lineTotalCents: 179, itemKind: 'fresh' },
    { id: 4, receiptId: 1, name: 'Kipfilet 600g', qty: 1, lineTotalCents: 699, itemKind: 'fresh' },
    { id: 5, receiptId: 1, name: 'Cola zero 1,5L', qty: 1, lineTotalCents: 189, itemKind: 'drink' },
    { id: 6, receiptId: 1, name: 'Pizza salami', qty: 1, lineTotalCents: 349, itemKind: 'ready_meal' },
    { id: 7, receiptId: 1, name: 'Chocolade reep', qty: 1, lineTotalCents: 129, itemKind: 'snack' },
    { id: 8, receiptId: 1, name: 'Wasmiddel', qty: 1, lineTotalCents: 799, itemKind: 'household' },
    { id: 9, receiptId: 1, name: 'Bonus korting', qty: 1, lineTotalCents: -50, discountCents: 50, itemKind: 'other' },
    { id: 10, receiptId: 1, name: 'Brood volkoren', qty: 1, lineTotalCents: 219, itemKind: 'staple' },
    { id: 11, receiptId: 1, name: 'Kaas jong belegen', qty: 1, lineTotalCents: 527, itemKind: 'staple' },

    /*
     * The Albert Heijn receipt (id 2), exactly prototype/parts/3-scan-plan.html:58-64 (Screen/ReceiptDetail):
     * 5 named items + 1 discount shown, then "... 9 meer" — 14 items total (discount doesn't count as an
     * item), product sum 6862 - 120 discount = 6742 = the receipt's/transaction's own totalCents. This
     * receipt had no items at all before Task 9 (a real data gap against the reference screen); added here
     * rather than in the screen, per the "fix the fixture at its root" ruling.
     */
    { id: 12, receiptId: 2, name: 'Halfvolle melk 1,5L', qty: 2, lineTotalCents: 258, itemKind: 'staple' },
    { id: 13, receiptId: 2, name: 'Komkommer', qty: 1, lineTotalCents: 99, itemKind: 'fresh' },
    { id: 14, receiptId: 2, name: 'AH Kipfilet 500g', canonicalName: 'kipfilet 500g', productId: 7, qty: 1, lineTotalCents: 649, itemKind: 'fresh' },
    { id: 15, receiptId: 2, name: 'Doritos nacho', qty: 1, lineTotalCents: 219, itemKind: 'snack' },
    { id: 16, receiptId: 2, name: 'Cola zero 1,5L', qty: 1, lineTotalCents: 209, itemKind: 'drink' },
    { id: 17, receiptId: 2, name: 'Bonus korting', qty: 1, lineTotalCents: -120, discountCents: 120, itemKind: 'other' },
    { id: 18, receiptId: 2, name: 'Wasmiddel XL', qty: 1, lineTotalCents: 1198, itemKind: 'household' },
    { id: 19, receiptId: 2, name: 'Kaas jong belegen 500g', qty: 1, lineTotalCents: 700, itemKind: 'staple' },
    { id: 20, receiptId: 2, name: 'Kipfilet 1kg', qty: 1, lineTotalCents: 650, itemKind: 'fresh' },
    { id: 21, receiptId: 2, name: 'Zalmfilet', qty: 1, lineTotalCents: 600, itemKind: 'fresh' },
    { id: 22, receiptId: 2, name: 'Wijn rood', qty: 1, lineTotalCents: 550, itemKind: 'alcohol' },
    { id: 23, receiptId: 2, name: 'Croissants 4-pack', qty: 1, lineTotalCents: 500, itemKind: 'staple' },
    { id: 24, receiptId: 2, name: 'Appels 1kg', qty: 1, lineTotalCents: 450, itemKind: 'fresh' },
    { id: 25, receiptId: 2, name: 'Yoghurt naturel', qty: 1, lineTotalCents: 400, itemKind: 'staple' },
    { id: 26, receiptId: 2, name: 'Koffiebonen', qty: 1, lineTotalCents: 380, itemKind: 'staple' },

    // Unlinked Jumbo receipt (id 4): 8 items summing to EUR 23,90 ("Jumbo, 8 artikelen" dict entry).
    { id: 27, receiptId: 4, name: 'Product 1', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 28, receiptId: 4, name: 'Product 2', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 29, receiptId: 4, name: 'Product 3', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 30, receiptId: 4, name: 'Product 4', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 31, receiptId: 4, name: 'Product 5', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 32, receiptId: 4, name: 'Product 6', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 33, receiptId: 4, name: 'Product 7', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 34, receiptId: 4, name: 'Product 8', qty: 1, lineTotalCents: 290, itemKind: 'other' },

    // Unlinked Lidl receipt (id 5): 11 items summing to EUR 41,12 ("Lidl, 11 artikelen" dict entry).
    { id: 35, receiptId: 5, name: 'Product 1', qty: 1, lineTotalCents: 500, itemKind: 'other' },
    { id: 36, receiptId: 5, name: 'Product 2', qty: 1, lineTotalCents: 500, itemKind: 'other' },
    { id: 37, receiptId: 5, name: 'Product 3', qty: 1, lineTotalCents: 500, itemKind: 'other' },
    { id: 38, receiptId: 5, name: 'Product 4', qty: 1, lineTotalCents: 400, itemKind: 'other' },
    { id: 39, receiptId: 5, name: 'Product 5', qty: 1, lineTotalCents: 400, itemKind: 'other' },
    { id: 40, receiptId: 5, name: 'Product 6', qty: 1, lineTotalCents: 400, itemKind: 'other' },
    { id: 41, receiptId: 5, name: 'Product 7', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 42, receiptId: 5, name: 'Product 8', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 43, receiptId: 5, name: 'Product 9', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 44, receiptId: 5, name: 'Product 10', qty: 1, lineTotalCents: 300, itemKind: 'other' },
    { id: 45, receiptId: 5, name: 'Product 11', qty: 1, lineTotalCents: 212, itemKind: 'other' },

    // The two bol.com order e-mails (receipts 6 and 7): lines are not classified.
    { id: 46, receiptId: 6, name: 'Desk lamp', qty: 1, lineTotalCents: 4650 },
    { id: 47, receiptId: 6, name: 'Batteries AA 8-pack', qty: 1, lineTotalCents: 1500 },
    { id: 48, receiptId: 7, name: 'Sneakers size 43', qty: 1, lineTotalCents: 8995 },
    { id: 49, receiptId: 7, name: 'Socks 3-pack', qty: 1, lineTotalCents: 1305 },
  ],

  itemKindCache: [
    { nameNorm: 'halfvolle melk', itemKind: 'staple', canonicalName: 'Halfvolle melk', updatedAt: T },
    { nameNorm: 'chips paprika', itemKind: 'snack', canonicalName: 'Chips paprika', updatedAt: T },
    { nameNorm: 'bananen', itemKind: 'fresh', canonicalName: 'Bananen', updatedAt: T },
    { nameNorm: 'wasmiddel', itemKind: 'household', canonicalName: 'Wasmiddel', updatedAt: T },
  ],

  transactions: [
    // -- income and rent at the cycle boundary (ids 1-2) -----------------------------------------
    tx('2026-08-24', 330000, 'Werkgever B.V.', { categoryId: 8, categorySource: 'rule', incomeSourceId: 1, descriptionRaw: 'SEPA Salarisbetaling · Werkgever B.V. · Salaris augustus' }),
    // descriptionRaw matches prototype/parts/4b-extra-screens.html:107 verbatim ("Huur september": rent
    // is paid a month ahead, so the 24 Aug debit already covers September; the 24 Sep occurrence still
    // outstanding above is October's). bookingDate stays 23 Aug (one day before the 24 Aug cycle start,
    // not the prototype's own "24 aug" label) — moving it into the cycle would count Huur as this
    // cycle's fixed_paid and break fixed_remaining €1.150,00 (see this file's header comment, line 24-25).
    tx('2026-08-23', -115000, 'Huur · Woningstichting', { merchantKey: 'woningstichting', categoryId: 11, categorySource: 'commitment', commitmentId: 1, descriptionRaw: 'SEPA Overboeking · IBAN: NL•• •••• 9876 · Naam: Woningstichting · Omschrijving: Huur september' }),

    // -- fixed costs paid inside the cycle, EUR 680,00 (ids 3-14) ---------------------------------
    tx('2026-08-28', -14200, 'Zorgverzekering · CZ', { merchantKey: 'zorgverzekering cz', categoryId: 12, categorySource: 'commitment', commitmentId: 7 }),
    tx('2026-09-01', -14500, 'Eneco', { categoryId: 11, categorySource: 'commitment', commitmentId: 2 }),
    tx('2026-09-01', -2900, 'Sportschool BasicFit', { categoryId: 10, categorySource: 'commitment', commitmentId: 8 }),
    tx('2026-09-01', -9500, 'Gemeente Veghel', { categoryId: 11, categorySource: 'commitment', commitmentId: 4 }),
    tx('2026-09-03', -6800, 'Autoverzekering · ANWB', { id: ORDER.auto3Sep, merchantKey: 'autoverzekering anwb', categoryId: 12, categorySource: 'commitment', commitmentId: 5 }),
    tx('2026-09-05', -2900, 'Brabant Water', { categoryId: 11, categorySource: 'commitment', commitmentId: 14 }),
    tx('2026-09-05', -4334, 'Inboedelverzekering', { categoryId: 12, categorySource: 'commitment', commitmentId: 13 }),
    tx('2026-09-06', -1200, 'Netflix', { categoryId: 10, categorySource: 'commitment', commitmentId: 9 }),
    tx('2026-09-08', -1767, 'Waterschap Aa en Maas', { categoryId: 11, categorySource: 'commitment', commitmentId: 12 }),
    tx('2026-09-08', -2700, 'Odido', { categoryId: 10, categorySource: 'commitment', commitmentId: 3 }),
    tx('2026-09-09', -1100, 'Spotify', { id: ORDER.spotify9Sep, categoryId: 10, categorySource: 'commitment', commitmentId: 10 }),
    tx('2026-09-10', -5200, 'Ziggo', { id: ORDER.ziggo10Sep, categoryId: 10, categorySource: 'commitment', commitmentId: 6 }),

    // -- Boodschappen EUR 312,00 (ids 15-21) ------------------------------------------------------
    tx('2026-09-12', -6742, 'Albert Heijn', { id: TX.albertHeijn, categoryId: 1, categorySource: 'rule', receiptId: 2, descriptionRaw: 'BEA, Betaalpas · ALBERT HEIJN 1633 VEGHEL,PAS123 · NR:8H2K3L 12.09.26/14:31' }),
    tx('2026-09-12', -3418, 'Lidl', { id: TX.lidl, categoryId: 1, categorySource: 'rule', receiptId: 1, descriptionRaw: 'BEA, Betaalpas · LIDL 512 VEGHEL' }),
    tx('2026-09-08', -2390, 'Jumbo', { id: TX.jumbo, categoryId: 1, categorySource: 'rule', receiptId: 3 }),
    tx('2026-09-04', -4110, 'Lidl', { categoryId: 1, categorySource: 'rule' }),
    tx('2026-09-01', -4530, 'Albert Heijn', { categoryId: 1, categorySource: 'rule' }),
    tx('2026-08-28', -4210, 'Jumbo', { categoryId: 1, categorySource: 'rule' }),
    tx('2026-08-25', -5800, 'Albert Heijn', { categoryId: 1, categorySource: 'rule' }),

    // -- Uit eten EUR 96,00 -----------------------------------------------------------------------
    tx('2026-09-09', -3000, 'Café Zwart', { categoryId: 2, categorySource: 'manual' }),
    tx('2026-09-05', -2750, 'Pizzeria Napoli', { categoryId: 2, categorySource: 'manual' }),
    tx('2026-08-29', -3850, 'Eetcafé De Kei', { categoryId: 2, categorySource: 'manual' }),

    // -- Bezorgd EUR 44,00 ------------------------------------------------------------------------
    tx('2026-09-11', -3095, 'Thuisbezorgd', { id: ORDER.thuisbezorgd11Sep, categoryId: 3, categorySource: 'rule', externalRef: 'mail:88213' }),
    tx('2026-08-27', -1305, 'Thuisbezorgd', { categoryId: 3, categorySource: 'rule' }),

    // -- Koffie & snacks EUR 31,00 ----------------------------------------------------------------
    tx('2026-09-07', -420, 'Bakkerij Van Dijk', { categoryId: 4, categorySource: 'rule' }),
    tx('2026-09-03', -1000, 'Kiosk NS', { categoryId: 4, categorySource: 'manual' }),
    tx('2026-09-02', -420, 'Coffee Company', { categoryId: 4, categorySource: 'rule' }),
    tx('2026-08-31', -420, 'Coffee Company', { categoryId: 4, categorySource: 'rule' }),
    tx('2026-08-26', -420, 'Coffee Company', { categoryId: 4, categorySource: 'rule' }),
    tx('2026-08-24', -420, 'Coffee Company', { categoryId: 4, categorySource: 'rule' }),

    // -- Vervoer EUR 41,00 ------------------------------------------------------------------------
    tx('2026-09-09', -2390, 'NS', { id: ORDER.ns9Sep, categoryId: 5, categorySource: 'rule' }),
    tx('2026-08-28', -1710, 'Q8 Veghel', { categoryId: 5, categorySource: 'manual' }),

    // -- Kleding EUR 96,00 ------------------------------------------------------------------------
    tx('2026-09-06', -3150, 'Zeeman', { categoryId: 6, categorySource: 'manual' }),
    tx('2026-08-30', -6450, 'H&M', { categoryId: 6, categorySource: 'manual' }),

    // -- Overig EUR 22,70 (carries the 70 cents, ruling K) ----------------------------------------
    tx('2026-09-04', -950, 'Action', { categoryId: 7, categorySource: 'manual' }),
    tx('2026-08-27', -1320, 'Kruidvat', { categoryId: 7, categorySource: 'manual' }),

    // -- to review, the "Te controleren · 4" chip --------------------------------------------------
    tx('2026-09-12', -420, 'Coffee Company', { categoryId: null, needsReview: 1 }),
    tx('2026-09-11', -899, 'Disney+', { id: ORDER.disney11Sep, categoryId: null, needsReview: 1, commitmentId: 11 }),
    tx('2026-09-10', -420, 'Coffee Company', { id: ORDER.cc10Sep, categoryId: null, needsReview: 1 }),
    tx('2026-09-03', -420, 'Bakkerij Van Dijk', { id: ORDER.bakkerij3Sep, categoryId: null, needsReview: 1 }),

    // -- instalment and pending purchase -----------------------------------------------------------
    tx('2026-09-05', -10300, 'Klarna', { categoryId: 9, categorySource: 'rule', descriptionRaw: 'SEPA Incasso · Klarna Bank · termijn 1 van 3 · Zalando' }),
    // The bol.com order (EUR 103, 3 x 34,33, next 5 Oct) is receipt 7; this manual row is its spend record (dedupe `receipt:7`).
    // It keeps categoryId null so it stays out of variable_spent and Kleding keeps the prototype's EUR 96 (docs/DECISIONS.md, Phase 9).
    tx('2026-09-11', -10300, 'bol.com', { id: ORDER.bolcom11Sep, categoryId: null, source: 'manual', dedupeHash: 'receipt:7', receiptId: 7, descriptionRaw: 'E-mail · bol.com · bestelnummer 1027 4431 88 · Klarna, 3 x EUR 34,33' }),

    // -- PlanIncome's "Gezien" history (task-5-fix1.md ruling R4: 4 rows) — three prior salary payments
    // (the six closed cycles before the raise all paid € 2.450, fixture.ts's own header comment) plus 24
    // May's Vakantiegeld, appended so every earlier row's carefully-tuned same-day id ordering is untouched.
    tx('2026-07-24', 245000, 'Werkgever B.V.', { categoryId: 8, categorySource: 'rule', incomeSourceId: 1, merchantKey: 'werkgever b.v.', descriptionRaw: 'SEPA Salarisbetaling · Werkgever B.V. · Salaris juli' }),
    tx('2026-06-24', 245000, 'Werkgever B.V.', { categoryId: 8, categorySource: 'rule', incomeSourceId: 1, merchantKey: 'werkgever b.v.', descriptionRaw: 'SEPA Salarisbetaling · Werkgever B.V. · Salaris juni' }),
    tx('2026-05-24', 245000, 'Werkgever B.V.', { categoryId: 8, categorySource: 'rule', incomeSourceId: 1, merchantKey: 'werkgever b.v.', descriptionRaw: 'SEPA Salarisbetaling · Werkgever B.V. · Salaris mei' }),
    tx('2026-05-24', 196000, 'Vakantiegeld', { categoryId: 8, categorySource: 'manual', incomeSourceId: 2, merchantKey: 'vakantiegeld', descriptionRaw: 'SEPA Salarisbetaling · Werkgever B.V. · Vakantiegeld' }),
  ],

  // The pay-later order of receipt 7 on Klarna's pay-in-3 (first part paid on 5 Sep).
  liabilityPurchases: [
    { id: 1, liabilityId: 1, merchant: 'bol.com', amountCents: 10300, plan: 'in_3', firstDue: '2026-09-05', instalments: 3, remainingCents: 6866, source: 'mail', transactionId: ORDER.bolcom11Sep, scheduleJson: JSON.stringify([{ due: '2026-09-05', amountCents: 3434 }, { due: '2026-10-05', amountCents: 3433 }, { due: '2026-11-04', amountCents: 3433 }]), createdAt: '2026-09-11T10:00:00.000Z', receiptId: 7 },
  ],

  liabilities: [
    { id: 1, label: 'Klarna', initials: 'KL', provider: 'klarna', openingBalanceCents: 51500, currentBalanceCents: 41200, instalmentCents: 10300, dueDay: 5, merchantRuleId: 23, active: 1, updatedAt: T },
  ],

  // `notes` carries each row's own second-line suffix verbatim from prototype/parts/4b-extra-screens.html
  // (240-249) — heterogeneous per row (opzegtermijn, an "overstappen" window, a end date, or neither) with
  // no shared formula, so it's stored rather than computed (task-5-fix1.md ruling R4).
  contracts: [
    { id: 1, label: 'Energie · Eneco', kind: 'energie', provider: 'Eneco', commitmentId: 2, startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate, 12 months', active: 1 },
    { id: 2, label: 'Zorgverzekering · CZ', kind: 'zorg', provider: 'CZ', commitmentId: 7, startDate: '2026-01-01', endDate: '2026-12-31', noticeDays: 31, notes: 'switch 12 Nov – 31 Dec', active: 1 },
    // kind is 'telefoon' (not 'mobiel') to match the prototype's own kind vocabulary — the "Soort" filter
    // chips (prototype/parts/5b-extra-sheets.html:98) list Energie/Zorg/Telefoon/Internet/Verzekering/
    // Anders, each with its own dictionary id; 'mobiel' has none (task-5-fix1.md ruling R4).
    { id: 3, label: 'Mobiel · Odido', kind: 'telefoon', provider: 'Odido', commitmentId: 3, startDate: '2025-01-15', endDate: '2027-01-15', noticeDays: 30, notes: 'ends 15 Jan, 30 days notice', active: 1 },
    { id: 4, label: 'Internet · Ziggo', kind: 'internet', provider: 'Ziggo', commitmentId: 6, startDate: '2024-09-10', noticeDays: 30, notes: 'cancel monthly', active: 1 },
    { id: 5, label: 'Autoverzekering · ANWB', kind: 'verzekering', provider: 'ANWB', commitmentId: 5, startDate: '2025-06-01', endDate: '2027-06-01', noticeDays: 30, notes: 'ends 1 Jun', active: 1 },
  ],

  // Shopping lists (spec 5.4): subcategories and products for the items to point at, one open week list (12 items, 3
  // ticked, planned prices on 7), one closed list, and quotes for AH, Lidl and Jumbo.
  subcategories: [
    { id: 1, categoryId: 1, name: 'Zuivel', discretionary: 0 },
    { id: 2, categoryId: 1, name: 'Brood', discretionary: 0 },
    { id: 3, categoryId: 1, name: 'Groente en fruit', discretionary: 0 },
    { id: 4, categoryId: 1, name: 'Vlees', discretionary: 0 },
  ],
  products: [
    { id: 1, subcategoryId: 1, canonicalName: 'Halfvolle melk', unit: 'l', createdAt: T },
    { id: 2, subcategoryId: 2, canonicalName: 'Brood volkoren', unit: 'pc', createdAt: T },
    { id: 3, subcategoryId: 1, canonicalName: 'Kaas jong belegen', unit: 'kg', createdAt: T },
    { id: 4, subcategoryId: 3, canonicalName: 'Bananen', unit: 'kg', createdAt: T },
    { id: 5, subcategoryId: 4, canonicalName: 'Kipfilet', unit: 'kg', createdAt: T },
    { id: 6, subcategoryId: 3, canonicalName: 'Komkommer', unit: 'pc', createdAt: T },
    // The AH receipt's chicken line: prototype Screen/ReceiptDetail shows the product's name with the printed line under it.
    { id: 7, subcategoryId: 4, canonicalName: 'Kipfilet 500g', nameEn: 'Chicken fillet 500g', nameAr: 'صدر دجاج 500 غ', unit: 'kg', createdAt: T },
  ],
  shoppingLists: [
    { id: 1, name: 'This week', rhythm: 'week', startsOn: '2026-09-07', endsOn: '2026-09-13', status: 'open', stores: '["ah","lidl"]', chosenPlan: 'two_stores', shoppingDay: '2026-09-12', createdAt: '2026-09-07T07:00:00.000Z', updatedAt: T },
    { id: 2, name: 'Last week', rhythm: 'week', startsOn: '2026-08-31', endsOn: '2026-09-06', status: 'done', stores: '["ah"]', chosenPlan: 'one_store', shoppingDay: '2026-09-05', createdAt: '2026-08-31T07:00:00.000Z', closedAt: '2026-09-06T18:00:00.000Z', updatedAt: '2026-09-06T18:00:00.000Z' },
  ],
  shoppingItems: [
    { id: 1, listId: 1, text: 'Melk', productId: 1, qty: 2, unit: 'l', checked: 1, checkedAt: '2026-09-12T10:00:00.000Z', origin: 'typed', plannedStore: 'ah', plannedCents: 238, plannedSource: 'ah', sort: 1, updatedAt: T },
    { id: 2, listId: 1, text: 'Brood', productId: 2, always: 1, checked: 1, checkedAt: '2026-09-12T10:01:00.000Z', origin: 'always', plannedStore: 'lidl', plannedCents: 169, plannedSource: 'lidl', sort: 2, updatedAt: T },
    { id: 3, listId: 1, text: 'Bananen', productId: 4, qty: 1, unit: 'kg', checked: 1, checkedAt: '2026-09-12T10:02:00.000Z', origin: 'suggested', plannedStore: 'lidl', plannedCents: 179, plannedSource: 'lidl', sort: 3, updatedAt: T },
    { id: 4, listId: 1, text: 'Kipfilet', productId: 5, qty: 0.6, unit: 'kg', origin: 'typed', plannedStore: 'ah', plannedCents: 649, plannedSource: 'ah', sort: 4, updatedAt: T },
    { id: 5, listId: 1, text: 'Kaas jong belegen', productId: 3, qty: 0.5, unit: 'kg', origin: 'carried', plannedStore: 'ah', plannedCents: 700, plannedSource: 'ah', sort: 5, updatedAt: T },
    { id: 6, listId: 1, text: 'Komkommer', productId: 6, origin: 'typed', plannedStore: 'lidl', plannedCents: 79, plannedSource: 'lidl', sort: 6, updatedAt: T },
    { id: 7, listId: 1, text: 'Koffiebonen', productId: null, origin: 'typed', plannedStore: 'ah', plannedCents: 380, plannedSource: 'ah', sort: 7, updatedAt: T },
    { id: 8, listId: 1, text: 'Wasmiddel', productId: null, origin: 'typed', sort: 8, updatedAt: T },
    { id: 9, listId: 1, text: 'Yoghurt', productId: null, origin: 'suggested', sort: 9, updatedAt: T },
    { id: 10, listId: 1, text: 'Appels', productId: null, qty: 1, unit: 'kg', origin: 'typed', sort: 10, updatedAt: T },
    { id: 11, listId: 1, text: 'Pasta', productId: null, origin: 'typed', sort: 11, updatedAt: T },
    { id: 12, listId: 1, text: 'Wc-papier', productId: null, always: 1, origin: 'always', sort: 12, updatedAt: T },
    { id: 13, listId: 2, text: 'Melk', productId: 1, qty: 2, unit: 'l', checked: 1, checkedAt: '2026-09-05T11:00:00.000Z', origin: 'typed', plannedStore: 'ah', plannedCents: 238, plannedSource: 'ah', paidCents: 258, sort: 1, updatedAt: '2026-09-06T18:00:00.000Z' },
  ],
  shoppingWordLinks: [
    { wordNorm: 'melk', productId: 1, source: 'manual' },
    { wordNorm: 'bananen', productId: 4, source: 'ai', confidence: 0.93 },
    { wordNorm: 'kip', productId: 5, source: 'ai', confidence: 0.88 },
  ],
  priceQuotes: [
    // Melk at AH: app and file agree (confirmed), plus an alternative.
    { id: 1, queryNorm: 'melk', storeKey: 'ah', sourceId: 'ah', kind: 'app', title: 'AH Halfvolle melk 1 l', sizeNorm: 1, unit: 'l', priceCents: 119, unitPriceCents: 119, fetchedAt: T },
    { id: 2, queryNorm: 'melk', storeKey: 'ah', sourceId: 'ah-folder', kind: 'file', title: 'AH Halfvolle melk 1 l', sizeNorm: 1, unit: 'l', priceCents: 119, unitPriceCents: 119, fetchedAt: T },
    { id: 3, queryNorm: 'melk', storeKey: 'ah', sourceId: 'ah', kind: 'app', title: 'AH Biologisch halfvolle melk 1 l', sizeNorm: 1, unit: 'l', priceCents: 149, unitPriceCents: 149, fetchedAt: T },
    // Bananen at Lidl: app and file differ.
    { id: 4, queryNorm: 'bananen', storeKey: 'lidl', sourceId: 'lidl', kind: 'app', title: 'Bananen 1 kg', sizeNorm: 1, unit: 'kg', priceCents: 179, unitPriceCents: 179, fetchedAt: T },
    { id: 5, queryNorm: 'bananen', storeKey: 'lidl', sourceId: 'lidl-folder', kind: 'file', title: 'Bananen 1 kg', sizeNorm: 1, unit: 'kg', priceCents: 169, unitPriceCents: 169, fetchedAt: T },
    // Kipfilet at Jumbo: an offer.
    { id: 6, queryNorm: 'kipfilet', storeKey: 'jumbo', sourceId: 'jumbo', kind: 'app', title: 'Jumbo Kipfilet 600 g', sizeNorm: 0.6, unit: 'kg', priceCents: 599, unitPriceCents: 998, offerJson: '{"label":"2e halve prijs","validTo":"2026-09-14"}', fetchedAt: T },
  ],

  // Sneakers' decideAfter is DEMO_NOW's own date (13 Sep) so Screen/PlanWishlist renders "beslis nu" for
  // it, matching the prototype exactly (task-5-fix1.md ruling R4) — createdAt moved back 14 days to keep
  // it before decideAfter.
  wishlist: [
    { id: 1, label: 'Sneakers', amountCents: 8000, categoryId: 6, createdAt: '2026-08-30T10:00:00.000Z', decideAfter: '2026-09-13', status: 'parked' },
    { id: 2, label: 'Koptelefoon', amountCents: 24900, categoryId: 7, url: 'https://www.bol.com/nl/p/koptelefoon/', createdAt: '2026-09-13T08:00:00.000Z', decideAfter: '2026-09-27', status: 'parked' },
  ],

  // Order matters (task-11-brief.md controller ruling 5): listAlerts sorts desc(createdAt), and the
  // Inbox screen's two sections split on acknowledgedAt (unread "Vandaag" vs read "Eerder") — these
  // exact timestamps reproduce the prototype's own hand-authored row order within "Eerder"
  // (prototype/parts/4-insights-settings.html #s-inbox), which is NOT plain chronological: Ziggo's
  // "10 sep" and Bankkoppeling's "8 sep" are a full year older than they look (formatDay drops the
  // year), so they sort after the August rows despite the later day-of-month.
  alerts: [
    { id: 1, kind: 'new_recurring', dedupeKey: 'new_recurring:commitment:11', payloadJson: '{"label":"Disney+","amountCents":899,"seen":3,"lastDate":"2026-09-11","route":"/plan/fixed/11"}', severity: 'info', createdAt: '2026-09-13T07:10:00.000Z' },
    { id: 3, kind: 'contract_ending', dedupeKey: 'contract_ending:1', payloadJson: '{"contractId":1,"endDate":"2027-03-01","noticeBefore":"2027-01-30"}', severity: 'warn', createdAt: '2026-09-13T06:00:00.000Z' },
    { id: 4, kind: 'purchase_unmatched', dedupeKey: 'purchase_unmatched:demo-bol-103', payloadJson: '{"merchant":"bol.com","amountCents":10300}', severity: 'info', createdAt: '2026-09-12T09:00:00.000Z', acknowledgedAt: '2026-09-12T09:30:00.000Z' },
    { id: 5, kind: 'commitment_changed', dedupeKey: 'commitment_changed:9', payloadJson: '{"label":"Netflix","fromCents":1200,"toCents":1399}', severity: 'warn', createdAt: '2026-09-12T08:00:00.000Z', acknowledgedAt: '2026-09-12T08:20:00.000Z' },
    { id: 8, kind: 'refund_matched', dedupeKey: 'refund_matched:demo-zalando', payloadJson: '{"merchant":"Zalando","amountCents":3995}', severity: 'info', createdAt: '2026-09-12T07:00:00.000Z', acknowledgedAt: '2026-09-12T07:30:00.000Z' },
    { id: 9, kind: 'daily_balance', dedupeKey: 'daily_balance:2026-09-12', payloadJson: '{"amountCents":2300}', severity: 'info', createdAt: '2026-09-12T06:00:00.000Z', acknowledgedAt: '2026-09-12T06:30:00.000Z' },
    { id: 6, kind: 'savings_missing', dedupeKey: 'savings_missing:2026-08-24', payloadJson: '{"goalId":1,"amountCents":25000}', severity: 'warn', createdAt: '2026-08-27T08:00:00.000Z', acknowledgedAt: '2026-08-27T09:00:00.000Z' },
    { id: 10, kind: 'spending_pattern', dedupeKey: 'spending_pattern:koffie', payloadJson: '{"categoryKey":"koffie","amountCents":3800,"visits":9}', severity: 'info', createdAt: '2026-08-26T08:00:00.000Z', acknowledgedAt: '2026-08-26T08:30:00.000Z' },
    { id: 11, kind: 'provision_shortfall', dedupeKey: 'provision_shortfall:apk', payloadJson: '{"label":"APK & onderhoud","expectedCents":40000,"setAsideCents":26400}', severity: 'info', createdAt: '2026-08-25T08:00:00.000Z', acknowledgedAt: '2026-08-25T08:30:00.000Z' },
    { id: 12, kind: 'commitment_paid', dedupeKey: 'commitment_paid:ziggo-2026-09-10', payloadJson: '{"label":"Ziggo","amountCents":5200}', severity: 'info', createdAt: '2025-09-10T08:00:00.000Z', acknowledgedAt: '2025-09-10T08:30:00.000Z' },
    { id: 7, kind: 'bank_session_renewed', dedupeKey: 'bank_session_renewed:1', payloadJson: '{"validUntil":"2027-03-12"}', severity: 'critical', createdAt: '2024-09-08T08:00:00.000Z', acknowledgedAt: '2024-09-08T08:05:00.000Z' },
  ],

  referenceBudgets: [
    { id: 1, householdType: 'single', categoryId: 1, monthlyCents: 42000, source: 'nibud', validYear: 2026 },
    { id: 2, householdType: 'single', categoryId: 2, monthlyCents: 6000, source: 'nibud', validYear: 2026 },
    { id: 3, householdType: 'single', categoryId: 5, monthlyCents: 11000, source: 'nibud', validYear: 2026 },
    { id: 4, householdType: 'single', categoryId: 6, monthlyCents: 7000, source: 'nibud', validYear: 2026 },
  ],

  // The dots on Screen/PlanProvisions' month strip (all 7 rows drive a dot, regardless of kind — the
  // static prototype markup shows "on" for jan/mrt/apr/mei/jul/nov/dec alike). Its "Gebeurtenissen" list
  // is narrower: the prototype's literal 4 rows are the 3 provisions plus Vakantiegeld only — 13e maand
  // (id 7) still lights the December dot but has no row of its own (task-5-fix1.md ruling R4).
  calendarEvents: [
    { id: 1, label: 'Eigen risico', month: 1, typicalAmountCents: 38500, provisionId: 2, kind: 'cost', seeded: 1, showInProvisions: 1 },
    { id: 2, label: 'Energiecontract loopt af', month: 3, day: 1, kind: 'admin', seeded: 1, showInProvisions: 1 },
    { id: 3, label: 'APK & onderhoud', month: 4, typicalAmountCents: 40000, provisionId: 3, kind: 'cost', seeded: 1, showInProvisions: 1 },
    { id: 4, label: 'Vakantiegeld', month: 5, typicalAmountCents: 196000, kind: 'income', seeded: 1, showInProvisions: 1 },
    { id: 5, label: 'Vakantie', month: 7, typicalAmountCents: 120000, provisionId: 1, kind: 'cost', seeded: 1, showInProvisions: 1 },
    { id: 6, label: 'Zorgverzekering overstappen', month: 11, day: 12, kind: 'admin', seeded: 1, showInProvisions: 1 },
    { id: 7, label: '13e maand', month: 12, typicalAmountCents: 245000, kind: 'income', seeded: 1, showInProvisions: 0 },
  ],

  // -- Stage D3 Task 2 (settings view models, prototype/parts/4-insights-settings.html #s-settings-banks
  // and #s-settings-diagnostics): bankConnections/syncRuns rows read by hooks/settings/banks.ts's banksModel()/
  // bankDetail()/diagnosticsModel(). Kept in their own block so this doesn't collide with D2's own
  // additions elsewhere in this file.
  bankConnections: [
    { id: 1, aspspName: 'ABN AMRO', aspspCountry: 'NL', sessionIdRef: 'eb.session.demo-1', validUntil: '2027-03-12', status: 'active', lastSync: '2026-09-13T12:02:00.000Z', createdAt: '2026-09-08T08:00:00.000Z' },
    // bunq, expires 3 days after DEMO_NOW (13 Sep 12:00Z) -> 16 Sep 12:00Z ("verloopt over 3 dagen").
    { id: 2, aspspName: 'bunq', aspspCountry: 'NL', sessionIdRef: 'eb.session.demo-2', validUntil: '2026-09-16T12:00:00.000Z', status: 'active', lastSync: '2026-09-13T11:40:00.000Z', createdAt: T },
  ],

  // Matches Screen/SettingsDiagnostics' four rows exactly (line 294-297): bank 14:02 3 nieuw/0 dubbel ok;
  // Lidl Plus 13:58 1 bon ok; Albert Heijn 13:58 0 bonnen ok; bank 08:00 time-out na 30s fout. Local
  // 14:02/13:58/08:00 are UTC 12:02/11:58/06:00 (DEMO_NOW's own +02:00 offset, see the file header).
  syncRuns: [
    { id: 1, job: 'bank', startedAt: '2026-09-13T12:01:30.000Z', finishedAt: '2026-09-13T12:02:00.000Z', status: 'ok', inserted: 3, skipped: 0 },
    { id: 2, job: 'receipts.lidl', startedAt: '2026-09-13T11:57:40.000Z', finishedAt: '2026-09-13T11:58:00.000Z', status: 'ok', inserted: 1, skipped: 0 },
    { id: 3, job: 'receipts.ah', startedAt: '2026-09-13T11:57:39.000Z', finishedAt: '2026-09-13T11:58:00.000Z', status: 'ok', inserted: 0, skipped: 0 },
    { id: 4, job: 'bank', startedAt: '2026-09-13T06:00:01.000Z', finishedAt: '2026-09-13T06:00:31.000Z', status: 'error', inserted: 0, skipped: 0, error: 'timeout after 30s' },
  ],

  // cash_log stays empty on purpose: 11.2 folds it into variable_spent, which must stay at 64270.
  cashLog: [],

  // Household sharing (Settings → Sharing): Mohamed's phone and Sara, who was last seen two minutes before DEMO_NOW.
  // The public keys are placeholders: the demo never seals or opens anything.
  shareHousehold: [{ id: 'd3f0a1c2b4e5968778695a4b3c2d1e0f', name: 'Thuis', myMemberId: '0a1b2c3d4e5f60718293a4b5c6d7e8f9', keyGen: 1, carrier: 'file', createdAt: T }],
  shareMembers: [
    { id: '0a1b2c3d4e5f60718293a4b5c6d7e8f9', name: 'Mohamed', color: 'brand', publicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', joinedAt: T },
    { id: '9f8e7d6c5b4a39281706f5e4d3c2b1a0', name: 'Sara', color: 'vers', publicKey: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=', joinedAt: T, lastSeenAt: '2026-09-13T12:08:00.000Z' },
  ],

  settings: [
    { key: 'share.types', value: '["list","purchase","wish"]', updatedAt: T },
    { key: 'payday', value: '24', updatedAt: T },
    { key: 'lastSyncAt', value: '"2026-09-13T12:02:00.000Z"', updatedAt: T },
  ],
};
