import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, real, index, uniqueIndex, primaryKey, check } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

export const accounts = sqliteTable('accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provider: text('provider').notNull(),
  externalId: text('external_id'),
  iban: text('iban').unique(),
  name: text('name').notNull(),
  currency: text('currency').notNull().default('EUR'),
  // Phase 5: the spec's account_kind (card/credit/other from a bank's account type).
  role: text('role', { enum: ['current', 'savings', 'card', 'credit', 'other'] }).notNull().default('current'),
  inBudget: integer('in_budget').notNull().default(1),
  balanceCents: integer('balance_cents'),
  balanceAsOf: text('balance_as_of'),
  createdAt: text('created_at').notNull(),
  // Phase 5: the bank connection that feeds this account (null: CAMT-only, or the connection was removed).
  connectionId: integer('connection_id').references((): AnySQLiteColumn => bankConnections.id),
});

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  key: text('key').notNull().unique(),               // token key: 'boodschappen', 'uiteten', … (theme/tokens.ts category)
  parentId: integer('parent_id').references((): AnySQLiteColumn => categories.id),
  kind: text('kind', { enum: ['income', 'fixed', 'variable', 'savings', 'transfer', 'ignore'] }).notNull(),
});

export const transactions = sqliteTable('transactions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  accountId: integer('account_id').notNull().references(() => accounts.id),
  bookingDate: text('booking_date').notNull(),
  valueDate: text('value_date'),
  amountCents: integer('amount_cents').notNull(),      // negative = debit
  currency: text('currency').notNull().default('EUR'),
  counterpartyName: text('counterparty_name'),
  counterpartyIban: text('counterparty_iban'),
  descriptionRaw: text('description_raw').notNull(),
  merchantKey: text('merchant_key').notNull(),
  displayName: text('display_name'),
  categoryId: integer('category_id').references(() => categories.id),
  categorySource: text('category_source', { enum: ['rule', 'llm', 'manual', 'commitment'] }),
  commitmentId: integer('commitment_id').references((): AnySQLiteColumn => commitments.id),
  incomeSourceId: integer('income_source_id').references((): AnySQLiteColumn => incomeSources.id),
  receiptId: integer('receipt_id').references((): AnySQLiteColumn => receipts.id),
  source: text('source').notNull(), // 'camt', 'manual' or the id of the bank aggregator that brought it in
  externalRef: text('external_ref'),
  dedupeHash: text('dedupe_hash').notNull().unique(),
  needsReview: integer('needs_review').notNull().default(0),
  // The owner switched off "part of fixed cost X" on this row: linkRecurringTransactions leaves it unlinked.
  commitmentUnlinked: integer('commitment_unlinked').notNull().default(0),
  // When the purchase was refunded (ISO date), null if it wasn't: TransactionRow's refunded variant (UI spec
  // §4: "terugbetaald" chip, struck through). Phase 6c's mail matching sets it from a refund e-mail.
  refundedAt: text('refunded_at'),
  // Which categorise prompt set the category when categorySource is 'llm' (build spec §27.1), else null.
  promptVersion: text('prompt_version'),
  // Phase 4: the second taxonomy level, when a rule or a receipt says it.
  subcategoryId: integer('subcategory_id').references((): AnySQLiteColumn => subcategories.id),
  // The masked free text of the bank text, as text_translations knows it: '' = nothing that may be translated, null = not looked at yet.
  textSource: text('text_source'),
  createdAt: text('created_at').notNull(),
}, (t) => [
  index('transactions_booking_date_idx').on(t.bookingDate),
  index('transactions_category_booking_date_idx').on(t.categoryId, t.bookingDate),
  // Phase 3: paid fixed costs per cycle are found by commitment. Performance A: (commitment, day), so the variable
  // spend of a cycle (`commitment_id IS NULL AND booking_date BETWEEN …`, budgets and leaks) reads one range of it
  // instead of every row without a commitment, and a fixed cost's own history comes back in date order.
  index('transactions_commitment_booking_idx').on(t.commitmentId, t.bookingDate),
  // Phase 9 (§19): Transactions filtered to one account (the Rekening chip, the per-account bank sync).
  index('transactions_account_booking_idx').on(t.accountId, t.bookingDate),
  // Performance A: the rows still to check ("To check" and its count), newest first — a partial
  // index holds only them.
  index('transactions_needs_review_idx').on(t.bookingDate).where(sql`needs_review = 1`),
  // Winkels (Performance B): the store list's per-key totals read only this index (covering), not the rows.
  // The rows a receipt points at by their own receipt_id (stores: linked rows), without a scan.
  index('transactions_receipt_idx').on(t.receiptId).where(sql`receipt_id is not null`),
  index('transactions_store_totals_idx').on(t.merchantKey, t.bookingDate, t.amountCents, t.source, t.receiptId, t.displayName, t.categoryId),
  // Performance A: an income source's credits (the salary dates every screen's cycle snaps to), newest first.
  index('transactions_income_booking_idx').on(t.incomeSourceId, t.bookingDate).where(sql`income_source_id is not null`),
  // Performance A: Insights' thirteen cycles of spend (loadAnalyticsInput) read from the index alone — no table lookup
  // per row. Not a replacement for the booking_date index: the list's keyset order is (booking_date, id).
  index('transactions_spend_cover_idx').on(t.bookingDate, t.categoryId, t.subcategoryId, t.amountCents, t.receiptId),
  // Incoming texts: the rows the translation step has not looked at, newest first, and the rows with one text.
  index('transactions_text_source_idx').on(t.textSource, t.bookingDate),
]);

export const merchantRules = sqliteTable('merchant_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  merchantKey: text('merchant_key').notNull().unique(),
  displayName: text('display_name').notNull(),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  confidence: real('confidence').notNull(),
  source: text('source', { enum: ['seed', 'llm', 'manual'] }).notNull(),
  promptVersion: text('prompt_version'),                // set when source is 'llm'
  subcategoryId: integer('subcategory_id').references((): AnySQLiteColumn => subcategories.id), // Phase 4
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const receipts = sqliteTable('receipts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  source: text('source').notNull(),                     // a registered receipt source id (src/integrations/receipts/registry.ts)
  externalId: text('external_id'),                      // UNIQUE(source, external_id)
  merchant: text('merchant').notNull(),
  store: text('store'),
  purchasedAt: text('purchased_at').notNull(),
  totalCents: integer('total_cents').notNull(),
  currency: text('currency').notNull().default('EUR'),
  imagePath: text('image_path'),
  rawJson: text('raw_json'),
  // Shops repair (Oct 2026): the store's own response (Lidl's printed-receipt HTML, AH's and Jumbo's JSON) for store
  // receipts, so a parsing problem can be read from the database. Null for photos and mail.
  rawSource: text('raw_source'),
  transactionId: integer('transaction_id').references((): AnySQLiteColumn => transactions.id),
  matchConfidence: real('match_confidence'),
  // Auto-record (Oct 2026): every receipt is stored 'confirmed'; 'parsed' and 'needs_review' remain in the enum for rows
  // written before migration 0033, which moved them. Nothing writes them any more.
  status: text('status', { enum: ['parsed', 'needs_review', 'confirmed'] }).notNull(),
  // A quiet note, never a block: JSON {reason, diffCents} when the lines did not add up to the total (null when fine).
  checkNote: text('check_note'),
  // Clarity C1 (decision 4): an order e-mail is a normal receipt. The order number (one order is one receipt), the mail's reference
  // (never shared), the day a refund mail struck it, how it was paid, and the sharing Private switch.
  orderId: text('order_id'),
  messageRef: text('message_ref'),
  refundedAt: text('refunded_at'),
  paymentMethod: text('payment_method'),
  private: integer('private').notNull().default(0),
  // C10: when the owner last changed this receipt (lines, shop, product choice, linking by hand); a later order mail then changes nothing.
  ownerEditedAt: text('owner_edited_at'),
  createdAt: text('created_at').notNull(),
}, (t) => [
  index('receipts_order_idx').on(t.orderId).where(sql`order_id is not null`),
  uniqueIndex('receipts_source_external_id_unique').on(t.source, t.externalId),
  index('receipts_purchased_at_idx').on(t.purchasedAt),
  // The rows a receipt points at (stores: linked vs unlinked bank rows).
  index('receipts_transaction_idx').on(t.transactionId),
]);

export const receiptItems = sqliteTable('receipt_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  receiptId: integer('receipt_id').notNull().references(() => receipts.id),
  name: text('name').notNull(),
  canonicalName: text('canonical_name'),
  qty: real('qty').notNull().default(1),
  unitPriceCents: integer('unit_price_cents'),
  lineTotalCents: integer('line_total_cents').notNull(),
  discountCents: integer('discount_cents').notNull().default(0),
  itemKind: text('item_kind', {
    enum: ['staple', 'fresh', 'snack', 'drink', 'alcohol', 'ready_meal', 'household', 'personal_care', 'nonfood', 'other'],
  }),
  categoryId: integer('category_id').references(() => categories.id),
  kindSource: text('kind_source'),
  // Phase 4: the product tree (build spec §26) and the normalised quantity for price-per-unit.
  productId: integer('product_id').references((): AnySQLiteColumn => products.id),
  subcategoryId: integer('subcategory_id').references((): AnySQLiteColumn => subcategories.id),
  quantityNorm: real('quantity_norm'),
  unitNorm: text('unit_norm'),
  needsReview: integer('needs_review').notNull().default(0),
  // nameNorm(name), filled on insert and edit (the count and the correction of "same name" lines are one indexed statement); '' until the repair fills older rows.
  nameNorm: text('name_norm').notNull().default(''),
}, (t) => [
  index('receipt_items_name_norm_idx').on(t.nameNorm).where(sql`name_norm <> ''`),
  index('receipt_items_receipt_id_idx').on(t.receiptId),
  // Phase 9 (§19): a product's lines (the product page, price history, the basket).
  index('receipt_items_product_idx').on(t.productId),
  // Performance A: the lines still without a subcategory (classifyPending after every sync) — a partial index of the few.
  index('receipt_items_unclassified_idx').on(t.receiptId).where(sql`subcategory_id is null`),
]);

export const itemKindCache = sqliteTable('item_kind_cache', {
  nameNorm: text('name_norm').primaryKey(),
  itemKind: text('item_kind').notNull(),
  canonicalName: text('canonical_name'),
  updatedAt: text('updated_at').notNull(),
});

export const incomeSources = sqliteTable('income_sources', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  amountCents: integer('amount_cents').notNull(),
  cadence: text('cadence', { enum: ['monthly', 'fourweekly', 'yearly', 'once'] }).notNull(),
  // Every-4-weeks income only: a known payment date; every 28 days from it is a payment (engine/income.ts).
  anchorDate: text('anchor_date'),
  dayOfMonth: integer('day_of_month'),
  month: integer('month'),
  merchantRuleId: integer('merchant_rule_id').references(() => merchantRules.id),
  isPrimary: integer('is_primary').notNull().default(0),
  confirmed: integer('confirmed').notNull().default(0),
  active: integer('active').notNull().default(1),
  detectedJson: text('detected_json'),
  // Phase 2: the recurring detector's key (the merchant key it grouped on) and the newest occurrence date.
  merchantKey: text('merchant_key'),
  lastSeen: text('last_seen'),
  // PlanIncome's avatar initials aren't always derivable from `label` (Salaris · Werkgever B.V. shows
  // "WB", the counterparty's initials, not "S"; 13e maand shows the literal "13") — an explicit,
  // nullable override; a source without one falls back to the general split-on-"·" initials rule
  // (task-5-fix1.md ruling R4).
  initials: text('initials'),
});

export const commitments = sqliteTable('commitments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  amountCents: integer('amount_cents').notNull(),
  cadence: text('cadence', { enum: ['monthly', 'quarterly', 'yearly'] }).notNull(),
  dueDay: integer('due_day'),
  dueMonth: integer('due_month'),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  merchantRuleId: integer('merchant_rule_id').references(() => merchantRules.id),
  confirmed: integer('confirmed').notNull().default(0),
  active: integer('active').notNull().default(1),
  detectedJson: text('detected_json'),
  // Phase 2: the recurring detector's key (the merchant key it grouped on) and the newest occurrence date.
  merchantKey: text('merchant_key'),
  lastSeen: text('last_seen'),
  // Screen/PlanFixed's own row order within a category isn't id order (task-5-fix1.md ruling R2) —
  // an explicit, nullable sort key; null sorts last (real ordering arrives with Phase 3's recurring
  // schedule engine).
  sortOrder: integer('sort_order'),
  // Whether this commitment appears on the PlanFixed list at all — a few active commitments (e.g. the
  // demo's Disney+, Waterschap, Inboedelverzekering, Brabant Water) contribute to the fixed-cost totals
  // other screens/tests already depend on but aren't in the prototype's own PlanFixed markup (ruling R2).
  showInFixed: integer('show_in_fixed').notNull().default(1),
  // PlanFixedDetail's "Housing association · monthly, 24th" (prototype/parts/4b-extra-screens.html:191):
  // Huur's own `label` is just "Huur" (no "· <provider>" suffix the way Energie/Zorgverzekering's labels
  // already carry one), so the provider can't be split out of it — an explicit, nullable field instead;
  // null falls back to that split-from-label heuristic (task-5-fix1.md ruling R4/minors).
  provider: text('provider'),
  // Clarity C1 (decision 6): the optional contract facts of a fixed cost (provider is above). An end date turns on the notice reminder.
  type: text('type'), // energy | health_insurance | phone | internet | insurance | rent | subscription | other
  startDate: text('start_date'),
  endDate: text('end_date'),
  noticeDays: integer('notice_days'), // null: not given (the reminder counts 30)
  notes: text('notes'),
  amountUnknown: integer('amount_unknown').notNull().default(0), // a contract moved here with no amount seen: shows "amount unknown · Edit"
  // C6: what the owner sets aside a month for a quarterly or yearly cost; 0 = nothing; null = its amount spread over its months (engine/budget.ts reserveOf).
  reserveCents: integer('reserve_cents'),
  // The day from which that is set aside: when the cost came into the plan, or the day of the update to C6. Null: also before it (a converted provision), or nothing is.
  reserveSince: text('reserve_since'),
}, (t) => [index('commitments_end_date_idx').on(t.endDate).where(sql`end_date is not null`)]);

export const provisions = sqliteTable('provisions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  annualAmountCents: integer('annual_amount_cents').notNull(),
  monthlySetAsideCents: integer('monthly_set_aside_cents').notNull(),
  nextDue: text('next_due'),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  active: integer('active').notNull().default(1),
  // "gedekt"/"niet gedekt" (the removed page of the yearly costs) isn't `monthlySetAsideCents * 12 >= annualAmountCents`
  // for the demo data (Eigen risico is short by € 1/year and still "gedekt") — no formula reproduces the
  // prototype's three rows, so this is an explicit column
  // (task-5-fix1.md ruling R4).
  covered: integer('covered').notNull().default(0),
  // Its Soort (§5.11): what the potje is for — a cost, an income, or an admin reminder.
  kind: text('kind', { enum: ['kosten', 'inkomen', 'admin'] }).notNull().default('kosten'),
});

export const budgets = sqliteTable('budgets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  limitCents: integer('limit_cents').notNull(),
  referenceCents: integer('reference_cents'),          // Nibud
  medianCents: integer('median_cents'),                // last 6 cycles, recomputed at cycle close
  createdAt: text('created_at').notNull(),
});

export const goals = sqliteTable('goals', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  targetCents: integer('target_cents').notNull(),
  monthlyContributionCents: integer('monthly_contribution_cents').notNull(),
  deadline: text('deadline'),
  savingsAccountId: integer('savings_account_id').references(() => accounts.id),
  manualBalanceCents: integer('manual_balance_cents'),
  isBuffer: integer('is_buffer').notNull().default(0),
  active: integer('active').notNull().default(1),
  shareId: text('share_id').unique(),
  private: integer('private').notNull().default(0),
  updatedAt: text('updated_at'),
});

export const cycles = sqliteTable('cycles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  expectedIncomeCents: integer('expected_income_cents').notNull(),
  actualIncomeCents: integer('actual_income_cents'),
  closed: integer('closed').notNull().default(0),
  summaryJson: text('summary_json'),
  note: text('note'),
}, (t) => [
  // Phase 3: one row per cycle start (rollover is idempotent).
  uniqueIndex('cycles_start_idx').on(t.startDate),
]);

// Phase 5 (§5–§6): one consent at one bank through the aggregator. The session id itself is a secret in
// SecureStore under `sessionIdRef`; the status is stored, and derived for expiry when read.
export const bankConnections = sqliteTable('bank_connections', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  aggregator: text('aggregator').notNull().default('enablebanking'),
  aspspName: text('aspsp_name').notNull(),
  aspspCountry: text('aspsp_country').notNull().default('NL'),
  psuType: text('psu_type').notNull().default('personal'),
  sessionIdRef: text('session_id_ref').notNull(),
  validUntil: text('valid_until').notNull(),
  status: text('status', { enum: ['active', 'expiring', 'expired', 'revoked', 'error'] }).notNull().default('active'),
  lastSync: text('last_sync'),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull(),
});

export const syncRuns = sqliteTable('sync_runs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  job: text('job').notNull(),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
  status: text('status').notNull(),
  inserted: integer('inserted').notNull(),
  skipped: integer('skipped').notNull(),
  error: text('error'),
}, (t) => [index('sync_runs_started_at_idx').on(t.startedAt)]);

export const alerts = sqliteTable('alerts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind').notNull(),
  dedupeKey: text('dedupe_key').notNull(),
  payloadJson: text('payload_json').notNull(),
  severity: text('severity').notNull(),
  createdAt: text('created_at').notNull(),
  scheduledFor: text('scheduled_for'),
  notificationId: text('notification_id'),
  deliveredAt: text('delivered_at'),
  acknowledgedAt: text('acknowledged_at'),
}, (t) => [
  // Deep review C7: one alert per dedupe key, whoever evaluates (a sync's alert step or the UI) - the insert is onConflictDoNothing.
  uniqueIndex('alerts_dedupe_key_idx').on(t.dedupeKey),
  index('alerts_scheduled_for_idx').on(t.scheduledFor),
  // Performance A: the Inbox pages newest first; the unread ones (the bell badge, the Inbox's first section) have
  // their own partial index.
  index('alerts_created_at_idx').on(t.createdAt),
  index('alerts_unread_idx').on(t.createdAt).where(sql`acknowledged_at is null`),
]);

export const wishlist = sqliteTable('wishlist', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  amountCents: integer('amount_cents').notNull(),
  categoryId: integer('category_id').references(() => categories.id),
  url: text('url'),
  createdAt: text('created_at').notNull(),
  decideAfter: text('decide_after').notNull(),
  status: text('status', { enum: ['parked', 'bought', 'dropped'] }).notNull(),
  decidedAt: text('decided_at'),
  transactionId: integer('transaction_id').references(() => transactions.id),
  shareId: text('share_id').unique(),
  private: integer('private').notNull().default(0),
  updatedAt: text('updated_at'),
});

export const liabilities = sqliteTable('liabilities', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  provider: text('provider').notNull(),
  openingBalanceCents: integer('opening_balance_cents').notNull(),
  currentBalanceCents: integer('current_balance_cents').notNull(),
  instalmentCents: integer('instalment_cents'),
  dueDay: integer('due_day'),
  aprBps: integer('apr_bps'),
  merchantRuleId: integer('merchant_rule_id').references(() => merchantRules.id),
  active: integer('active').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
  // PlanLiabilities' LiabilityCard avatar (prototype/parts/4b-extra-screens.html:218) is static markup,
  // literally "KL" for Klarna — not derivable from the general split-on-"·" `initials()` rule (a
  // one-word label like "Klarna" gives just "K"). Same nullable-override pattern as incomeSources'
  // own `initials` column above (task-9 fix round 1, controller ruling 2).
  initials: text('initials'),
  // Clarity C1 (decision 7): where the balance comes from. derived = the open purchases' remainders after the payments; owner = typed by
  // the owner (wins until cleared); unknown = no purchase known and none typed (shown as "balance unknown · Edit", counted as 0).
  balanceSource: text('balance_source', { enum: ['derived', 'owner', 'unknown'] }).notNull().default('derived'),
});

// Phase 4 (§24.3): a buy-now-pay-later purchase — its spend counts when bought (a manual transaction), the
// liability's balance carries what is still owed.
export const liabilityPurchases = sqliteTable('liability_purchases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  liabilityId: integer('liability_id').notNull().references(() => liabilities.id),
  merchant: text('merchant').notNull(),
  amountCents: integer('amount_cents').notNull(),
  plan: text('plan', { enum: ['pay_later_30', 'in_3', 'financing'] }).notNull(),
  firstDue: text('first_due'),
  instalments: integer('instalments').notNull(),
  remainingCents: integer('remaining_cents').notNull(),
  source: text('source', { enum: ['manual', 'mail', 'bank'] }).notNull(),
  transactionId: integer('transaction_id').references((): AnySQLiteColumn => transactions.id),
  categoryId: integer('category_id').references(() => categories.id),
  createdAt: text('created_at').notNull(),
  // Phase 6c: the instalment table ([{ due, amountCents }]) — from the e-mail verbatim, else computed from the plan.
  scheduleJson: text('schedule_json'),
  // Clarity C1 (decision 4): the receipt this order is (a mail order is a receipt; a hand-added purchase has none).
  receiptId: integer('receipt_id').references((): AnySQLiteColumn => receipts.id),
}, (t) => [index('liability_purchases_receipt_idx').on(t.receiptId)]);

// One row per instalment debit seen on the bank (idempotent on the transaction).
export const liabilityPayments = sqliteTable('liability_payments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  liabilityId: integer('liability_id').notNull().references(() => liabilities.id),
  transactionId: integer('transaction_id').notNull().unique().references((): AnySQLiteColumn => transactions.id),
  amountCents: integer('amount_cents').notNull(),
  date: text('date').notNull(),
});

export const referenceBudgets = sqliteTable('reference_budgets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdType: text('household_type').notNull(),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  monthlyCents: integer('monthly_cents').notNull(),
  source: text('source').notNull(),
  validYear: integer('valid_year').notNull(),
}, (t) => [
  // Phase 3 (F17): one Nibud amount per household type, category and year.
  uniqueIndex('reference_budgets_idx').on(t.householdType, t.categoryId, t.validYear),
]);

export const calendarEvents = sqliteTable('calendar_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  label: text('label').notNull(),
  month: integer('month').notNull(),
  day: integer('day'),
  typicalAmountCents: integer('typical_amount_cents'),
  provisionId: integer('provision_id').references(() => provisions.id),
  kind: text('kind', { enum: ['cost', 'income', 'admin'] }).notNull(),
  seeded: integer('seeded').notNull().default(0),
  // No reader since Clarity C6: the page of the yearly costs listed only one of the two income events by it.
  showInProvisions: integer('show_in_provisions').notNull().default(1),
});

export const healthScores = sqliteTable('health_scores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cycleId: integer('cycle_id').notNull().references(() => cycles.id),
  savingsRateBps: integer('savings_rate_bps').notNull(),
  bufferMonthsX100: integer('buffer_months_x100'), // null on a backfilled period: there is no historical savings balance
  fixedRatioBps: integer('fixed_ratio_bps').notNull(),
  discretionaryRatioBps: integer('discretionary_ratio_bps').notNull(),
  computedAt: text('computed_at').notNull(),
});

// Phase 6c (phone spec §25.5): a connected mailbox (read-only), the senders Kompas reads, the messages it has
// seen (headers only; bodies are never stored), and the purchases an e-mail announced before the bank posts.
export const mailAccounts = sqliteTable('mail_accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provider: text('provider').notNull(),
  address: text('address').notNull(),
  display: text('display').notNull(),
  status: text('status', { enum: ['connected', 'expired', 'error'] }).notNull(),
  lastSync: text('last_sync'),
  lastError: text('last_error'),
  secretRef: text('secret_ref').notNull(), // SecureStore key holding the token JSON
  createdAt: text('created_at').notNull(),
});

export const mailSenders = sqliteTable('mail_senders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mailAccountId: integer('mail_account_id'),
  addressPattern: text('address_pattern').notNull(), // 'noreply@bol.com' | '*@klarna.com'
  displayName: text('display_name').notNull(),
  kindHint: text('kind_hint'), // 'purchase' | 'bnpl' | 'invoice' | 'receipt'
  status: text('status', { enum: ['active', 'proposed', 'blocked'] }).notNull(),
  seeded: integer('seeded').notNull().default(0),
  sampleSubject: text('sample_subject'),
  sampleDate: text('sample_date'),
  messageCount: integer('message_count').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const mailMessages = sqliteTable('mail_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mailAccountId: integer('mail_account_id').notNull(),
  messageId: text('message_id').notNull(),
  sender: text('sender').notNull(),
  subject: text('subject').notNull(),
  receivedAt: text('received_at').notNull(),
  classification: text('classification'),
  processedAt: text('processed_at'),
  purchaseId: integer('purchase_id'),
  // Mail triage (spec §4.4, §6): when TypeSafe Jev checked the mail for appointments and actions; failed
  // tries count up and stop at 3.
  triagedAt: text('triaged_at'),
  triageTries: integer('triage_tries').notNull().default(0),
}, (t) => [
  uniqueIndex('mail_messages_acct_msg').on(t.mailAccountId, t.messageId),
  // The triage queue (newest first) reads only the un-triaged mail.
  index('mail_messages_untriaged_idx').on(t.receivedAt).where(sql`triaged_at is null`),
]);

// Mail triage (spec §4.4): the "Te doen" items read out of mail, one per mail message. No mail body is kept.
// Removing a mailbox deletes its messages; its tasks stay, without the mail link (no "Open e-mail").
export const tasks = sqliteTable('tasks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  source: text('source', { enum: ['mail', 'manual'] }).notNull(),
  mailMessageId: integer('mail_message_id').references(() => mailMessages.id, { onDelete: 'set null' }),
  kind: text('kind', { enum: ['appointment', 'action'] }).notNull(),
  title: text('title').notNull(),
  summary: text('summary'),                            // one line ≤ 140 chars from mailTask; null without a model (no mail body is stored)
  sender: text('sender').notNull(),                     // bare lower-case address (bareAddress)
  startsAt: text('starts_at'),                          // 'YYYY-MM-DDTHH:mm', Amsterdam local
  endsAt: text('ends_at'),                              // 'YYYY-MM-DDTHH:mm', Amsterdam local
  dueAt: text('due_at'),                                // 'YYYY-MM-DD'
  place: text('place'),
  urgency: integer('urgency').notNull().default(0),     // 0–3, the action score
  confidence: real('confidence').notNull(),             // 0–1
  needsCheck: integer('needs_check').notNull().default(0),
  change: text('change', { enum: ['changed', 'cancelled'] }),
  status: text('status', { enum: ['open', 'done', 'dismissed'] }).notNull().default('open'),
  feedback: text('feedback', { enum: ['right', 'wrong'] }),
  createdAt: text('created_at').notNull(),
  doneAt: text('done_at'),
  // Review B3: sha-256 hex of '<provider>:<provider message id>' (taskSourceRef). Unlike mail_message_id it survives
  // a backup (the scrub keeps it) and a reconnected mailbox (new local ids), so the same mail never makes a task twice.
  sourceRef: text('source_ref'),
  shareId: text('share_id').unique(),
  private: integer('private').notNull().default(0),
  updatedAt: text('updated_at'),
  notes: text('notes'),
  dueTime: text('due_time'),                            // 'HH:mm', Amsterdam local: a typed to-do's time (an action has only a day otherwise)
  // Agenda alert, relative to the item. null: the default for its kind (typed: 1 h before a timed item, 09:00 on the day
  // of an all-day one; mail: today's alerts). The instant is derived (engine/agenda alertAtFor), never stored.
  alertMode: text('alert_mode', { enum: ['none', 'at', '15m', '1h', '1d'] }),
  ownerEdited: integer('owner_edited').notNull().default(0), // 1: the owner changed it; a later mail does not overwrite it
  mailDay: text('mail_day'),                            // the start the mail named ('YYYY-MM-DDTHH:mm'; the day alone when no time was known, or stored before C10), kept when the owner moves the item: a later mail about that start still finds it
  // C10: the booking, appointment or order number its mail printed (trimmed, lower-case). Not unique: a customer number repeats
  // across a sender's appointments, so the mail step decides which item a later mail with it means (findItem, mail/sync.ts).
  bookingRef: text('booking_ref'),
  mailAt: text('mail_at'),                              // when the newest mail applied to it arrived: an older one read later changes nothing
  movedFrom: text('moved_from'),                        // the start (day, with its time when known) a mail moved it from: an older mail about it is the same booking; the start it was made with: a double made while that start was in question (removeDouble)
}, (t) => [
  index('tasks_booking_ref_idx').on(t.sender, t.bookingRef),
  uniqueIndex('tasks_mail_message_idx').on(t.mailMessageId),
  uniqueIndex('tasks_source_ref_idx').on(t.sourceRef),
  index('tasks_status_idx').on(t.status),
]);

// Phase 7 (phone spec §24.2): one status row per store receipt source (Lidl Plus, Albert Heijn…).
export const receiptSources = sqliteTable('receipt_sources', {
  sourceId: text('source_id').primaryKey(),
  status: text('status', { enum: ['ok', 'not_logged_in', 'error'] }).notNull().default('not_logged_in'),
  lastSync: text('last_sync'),
  lastError: text('last_error'),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  configJson: text('config_json'),
  updatedAt: text('updated_at').notNull(),
});

// Phase 8 (phone spec §13): the chat thread, one per Amsterdam day. tool_call rows hold the arguments, tool_result
// rows the minimised JSON the model saw; only user and assistant rows are replayed as history.
export const chatMessages = sqliteTable('chat_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  threadId: text('thread_id').notNull(),
  role: text('role', { enum: ['user', 'assistant', 'tool_call', 'tool_result'] }).notNull(),
  content: text('content').notNull(),
  toolName: text('tool_name'),
  createdAt: text('created_at').notNull(),
}, (t) => [index('chat_messages_thread_idx').on(t.threadId)]);

// The pending row the owner sees is a manual transaction (transaction_id) until the bank debit merges into it.
export const purchases = sqliteTable('purchases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  source: text('source', { enum: ['mail', 'manual', 'store'] }).notNull(),
  merchant: text('merchant').notNull(),
  merchantKey: text('merchant_key').notNull(),
  orderId: text('order_id'),
  purchasedAt: text('purchased_at').notNull(),
  totalCents: integer('total_cents').notNull(),
  currency: text('currency').notNull().default('EUR'),
  paymentMethod: text('payment_method').notNull().default('unknown'),
  categoryId: integer('category_id').references(() => categories.id),
  status: text('status', { enum: ['pending', 'matched', 'refunded', 'needs_review', 'dismissed'] }).notNull(),
  transactionId: integer('transaction_id'),
  receiptId: integer('receipt_id'),
  liabilityId: integer('liability_id'),
  messageRef: text('message_ref'),
  rawJson: text('raw_json'),
  dedupeHash: text('dedupe_hash').unique(),
  // The refund date from a refund e-mail; the bank row that matches later is struck through from it.
  refundedAt: text('refunded_at'),
  createdAt: text('created_at').notNull(),
  origin: text('origin', { enum: ['own', 'member'] }).notNull().default('own'),
  memberId: text('member_id'),
  shareId: text('share_id').unique(),
  private: integer('private').notNull().default(0),
  updatedAt: text('updated_at'),
}, (t) => [
  index('purchases_status_purchased_idx').on(t.status, t.purchasedAt),
  index('purchases_transaction_idx').on(t.transactionId),
]);

export const purchaseItems = sqliteTable('purchase_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  purchaseId: integer('purchase_id').notNull().references(() => purchases.id),
  name: text('name').notNull(),
  qty: real('qty').notNull().default(1),
  lineTotalCents: integer('line_total_cents').notNull(),
  itemKind: text('item_kind'),
}, (t) => [index('purchase_items_purchase_idx').on(t.purchaseId)]);

export const cashLog = sqliteTable('cash_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  spentAt: text('spent_at').notNull(),
  amountCents: integer('amount_cents').notNull(),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  note: text('note'),
  source: text('source').notNull(),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),                      // JSON
  updatedAt: text('updated_at').notNull(),
});

// Phase 1 (build spec §27.6): every manual fix of an LLM output, kept as eval data for the next prompt.
export const corrections = sqliteTable('corrections', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  task: text('task').notNull(),                         // 'categorise' | …
  input: text('input').notNull(),                       // JSON of what the task saw
  wrongOutput: text('wrong_output').notNull(),
  rightOutput: text('right_output').notNull(),
  createdAt: text('created_at').notNull(),
});

// One row per LLM request: cost, latency and failures per task and model (Diagnostics, tools/llm-eval.ts).
export const llmCalls = sqliteTable('llm_calls', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  task: text('task').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  promptVersion: text('prompt_version').notNull(),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  ms: integer('ms').notNull(),
  ok: integer('ok').notNull(),
  error: text('error'),
  createdAt: text('created_at').notNull(),
}, (t) => [index('llm_calls_created_at_idx').on(t.createdAt)]);

// Phase 4 (build spec §26): category → subcategory → product; aliases map a normalised receipt line to a product.
export const subcategories = sqliteTable('subcategories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  name: text('name').notNull(),
  discretionary: integer('discretionary').notNull().default(0),
  seeded: integer('seeded').notNull().default(1),
}, (t) => [uniqueIndex('subcategories_cat_name').on(t.categoryId, t.name)]);

export const products = sqliteTable('products', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  subcategoryId: integer('subcategory_id').notNull().references(() => subcategories.id),
  canonicalName: text('canonical_name').notNull().unique(),
  // Shops repair Part 5: the product's name in English and Arabic (Dutch is canonicalName); null until translated.
  nameEn: text('name_en'),
  nameAr: text('name_ar'),
  unit: text('unit', { enum: ['kg', 'l', 'pc'] }),
  createdAt: text('created_at').notNull(),
});

export const productAliases = sqliteTable('product_aliases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productId: integer('product_id').notNull().references(() => products.id),
  nameNorm: text('name_norm').notNull().unique(),
  store: text('store'),
  source: text('source', { enum: ['llm', 'manual'] }).notNull(),
});

// Winkels (stores spec §2.1): a store is one merchant key; other keys join it through an alias (one hop, never a
// chain). `manual` (the owner's merge) always wins over `link` (a receipt or purchase linked to a bank row) and
// `ai` (Jev's name match at ≥ 0.80).
export const merchantAliases = sqliteTable('merchant_aliases', {
  aliasKey: text('alias_key').primaryKey(),
  merchantKey: text('merchant_key').notNull(),
  source: text('source', { enum: ['link', 'ai', 'manual'] }).notNull(),
  confidence: real('confidence'),
  createdAt: text('created_at').notNull(),
}, (t) => [index('merchant_aliases_merchant_key_idx').on(t.merchantKey)]);

// Every spelling of a store ever seen, per key and source (`ai`: the clean name the owner's model wrote). The
// store it belongs to is resolved at read time, so merges and splits never rewrite it.
export const storeVariants = sqliteTable('store_variants', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  aliasKey: text('alias_key').notNull(),
  rawName: text('raw_name').notNull(),
  source: text('source', { enum: ['bank', 'app', 'photo', 'mail', 'bnpl', 'ai'] }).notNull(),
  firstSeen: text('first_seen').notNull(),
  lastSeen: text('last_seen').notNull(),
  seenCount: integer('seen_count').notNull().default(1),
}, (t) => [uniqueIndex('store_variants_key_name_source').on(t.aliasKey, t.rawName, t.source)]);

// A pair of keys judged once (a_key < b_key): Jev's answer (`answered` 0 until the owner says yes or no in the
// 0.50–0.80 band) or the owner's. A manual "not the same" sticks: no later link or AI answer joins the two.
export const storePairDecisions = sqliteTable('store_pair_decisions', {
  aKey: text('a_key').notNull(),
  bKey: text('b_key').notNull(),
  same: integer('same').notNull(),
  source: text('source', { enum: ['ai', 'manual'] }).notNull(),
  confidence: real('confidence'),
  answered: integer('answered').notNull().default(0),
  createdAt: text('created_at').notNull(),
}, (t) => [primaryKey({ columns: [t.aKey, t.bKey] }), check('store_pair_decisions_ordered', sql`${t.aKey} < ${t.bKey}`)]);

// Shopping lists (spec: shopping list). `stores` is a JSON array of store keys. share_id and private are for sharing
// (ruling R7): a null share_id is a list that was never shared. A receipt line the item was ticked from can go
// (replaceReceiptItems, a receipt deleted, the history trim): the link clears and the tick and amount paid stay.
export const shoppingLists = sqliteTable('shopping_lists', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  rhythm: text('rhythm', { enum: ['day', 'week', 'month', 'once'] }).notNull(),
  startsOn: text('starts_on').notNull(),
  endsOn: text('ends_on').notNull(),
  status: text('status', { enum: ['open', 'done', 'expired'] }).notNull().default('open'),
  stores: text('stores').notNull().default('[]'),
  chosenPlan: text('chosen_plan', { enum: ['per_item', 'one_store', 'two_stores'] }),
  shoppingDay: text('shopping_day'),
  createdAt: text('created_at').notNull(),
  closedAt: text('closed_at'),
  shareId: text('share_id').unique(),
  private: integer('private').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
}, (t) => [index('shopping_lists_status_ends_idx').on(t.status, t.endsOn)]);

export const shoppingItems = sqliteTable('shopping_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  listId: integer('list_id').notNull().references(() => shoppingLists.id),
  text: text('text').notNull(),
  productId: integer('product_id').references(() => products.id),
  qty: real('qty').notNull().default(1),
  unit: text('unit', { enum: ['pc', 'kg', 'l'] }),
  always: integer('always').notNull().default(0),
  checked: integer('checked').notNull().default(0),
  checkedAt: text('checked_at'),
  origin: text('origin', { enum: ['typed', 'suggested', 'carried', 'always'] }).notNull(),
  plannedStore: text('planned_store'),
  plannedCents: integer('planned_cents'),
  plannedSource: text('planned_source'),
  paidCents: integer('paid_cents'),
  receiptItemId: integer('receipt_item_id').references(() => receiptItems.id, { onDelete: 'set null' }),
  sort: integer('sort').notNull().default(0),
  shareId: text('share_id').unique(),
  private: integer('private').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
}, (t) => [index('shopping_items_list_idx').on(t.listId), index('shopping_items_product_idx').on(t.productId), index('shopping_items_receipt_item_idx').on(t.receiptItemId)]);

export const shoppingWordLinks = sqliteTable('shopping_word_links', {
  wordNorm: text('word_norm').primaryKey(),
  productId: integer('product_id').notNull().references(() => products.id),
  source: text('source', { enum: ['ai', 'manual'] }).notNull(),
  confidence: real('confidence'),
});

export const priceQuotes = sqliteTable('price_quotes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  queryNorm: text('query_norm').notNull(),
  storeKey: text('store_key').notNull(),
  sourceId: text('source_id').notNull(),
  kind: text('kind', { enum: ['app', 'file', 'receipt'] }).notNull(),
  title: text('title').notNull(),
  sizeNorm: real('size_norm'),
  unit: text('unit', { enum: ['kg', 'l', 'pc'] }),
  priceCents: integer('price_cents').notNull(),
  unitPriceCents: integer('unit_price_cents'),
  offerJson: text('offer_json'),
  url: text('url'),
  fetchedAt: text('fetched_at').notNull(), // the date of the source's own data (a price file can be a day old)
  cachedAt: text('cached_at'), // when we asked: the 6 h cache ages from here (null on rows from before 0028: fetched_at stands in)
}, (t) => [index('price_quotes_lookup_idx').on(t.queryNorm, t.storeKey, t.sourceId, t.fetchedAt), index('price_quotes_fetched_idx').on(t.fetchedAt), index('price_quotes_cached_idx').on(t.cachedAt)]);

/** What the classifier (or the exact rule) decided about a found product against a wanted one: kept, so a restart or a second check asks nothing new. */
export const priceVerdicts = sqliteTable('price_verdicts', {
  wantedNorm: text('wanted_norm').notNull(),
  store: text('store').notNull(),
  titleNorm: text('title_norm').notNull(),
  unit: text('unit').notNull(), // '' when the quote has none (part of the key)
  sizeNorm: real('size_norm').notNull(), // -1 when the quote has none
  verdict: text('verdict', { enum: ['use', 'alternative', 'drop'] }).notNull(),
  yes: real('yes'),
  promptVersion: text('prompt_version').notNull(),
  judgedAt: text('judged_at').notNull(),
}, (t) => [primaryKey({ columns: [t.wantedNorm, t.store, t.titleNorm, t.unit, t.sizeNorm] }), index('price_verdicts_wanted_idx').on(t.wantedNorm), index('price_verdicts_judged_idx').on(t.judgedAt)]);

/**
 * Incoming texts in the app language: one translation per masked text, kind and language. `source` and `text` hold placeholders
 * (⟦1⟧) for what was kept back; the values are in the received text only. A `user` row is the owner's own and is never replaced.
 */
export const textTranslations = sqliteTable('text_translations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind', { enum: ['tx_text', 'order_line', 'receipt_line', 'agenda_text'] }).notNull(),
  source: text('source').notNull(),
  sourceLang: text('source_lang'),                      // what the translation service detected; null when the model translated alone
  lang: text('lang', { enum: ['en', 'nl', 'ar'] }).notNull(),
  text: text('text').notNull(),
  origin: text('origin', { enum: ['machine', 'ai', 'user', 'same', 'none'] }).notNull(), // none: asked, no usable answer
  checked: text('checked', { enum: ['ok', 'polished', 'flagged', 'left'] }).notNull(),
  leftBy: text('left_by'),                              // with 'left': the prompt version, provider and model that could not answer
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  uniqueIndex('text_translations_key_idx').on(t.kind, t.source, t.lang),
  // The few the owner's model may still improve. A query uses it only when it repeats the two conditions as they stand here.
  index('text_translations_open_idx').on(t.lang, t.id).where(sql`origin = 'machine' and checked in ('flagged', 'left')`),
]);

// Household sharing (S1): one household per phone. Keys live in SecureStore (`share.key.<gen>`, `share.member.private`), never here.
export const shareHousehold = sqliteTable('share_household', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  myMemberId: text('my_member_id').notNull(),
  keyGen: integer('key_gen').notNull().default(1),
  carrier: text('carrier'),
  carrierConfig: text('carrier_config'),                // JSON: a folder id, never a token
  createdAt: text('created_at').notNull(),
  lastSyncAt: text('last_sync_at'),
});

export const shareMembers = sqliteTable('share_members', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull(),                       // token name
  publicKey: text('public_key').notNull(),              // base64
  joinedAt: text('joined_at').notNull(),
  lastSeenAt: text('last_seen_at'),
  removedAt: text('removed_at'),
  splitIncomeCents: integer('split_income_cents'),      // the member's shared income for splitting; null = not shared
});

export const shareLinks = sqliteTable('share_links', {
  entityType: text('entity_type').notNull(),
  localId: integer('local_id').notNull(),
  shareId: text('share_id').notNull().unique(),
  deletedHlc: text('deleted_hlc'),
}, (t) => [primaryKey({ columns: [t.entityType, t.localId] })]);

// The value lives in the local row; this keeps only the winning HLC per field.
export const shareFields = sqliteTable('share_fields', {
  shareId: text('share_id').notNull(),
  field: text('field').notNull(),
  hlc: text('hlc').notNull(),
}, (t) => [primaryKey({ columns: [t.shareId, t.field] })]);

export const shareOutbox = sqliteTable('share_outbox', {
  id: text('id').primaryKey(),
  record: text('record').notNull(),                     // JSON ChangeRecord
  createdAt: text('created_at').notNull(),
  confirmedBy: text('confirmed_by').notNull().default('[]'), // JSON array of member ids
});

export const shareInboxSeen = sqliteTable('share_inbox_seen', {
  batchId: text('batch_id').primaryKey(),
  appliedAt: text('applied_at').notNull(),
});

export const shareState = sqliteTable('share_state', {
  memberId: text('member_id').primaryKey(),
  hlc: text('hlc').notNull(),                           // highest applied
});

// Household sharing S2: a shared fixed cost or purchase and who pays what; settle-ups between members. Always on (no switch), Private per row.
export const shareSplits = sqliteTable('share_splits', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  shareId: text('share_id').unique(),
  private: integer('private').notNull().default(0),
  kind: text('kind', { enum: ['commitment', 'purchase'] }).notNull(),
  attachedId: integer('attached_id'),                   // local commitment or purchase id on the phone that marked it; never shared
  label: text('label').notNull(),
  amountCents: integer('amount_cents').notNull(),       // per occurrence (commitment) or the total (purchase)
  payerId: text('payer_id').notNull(),
  mode: text('mode', { enum: ['equal', 'income', 'custom'] }).notNull(),
  percentsJson: text('percents_json'),
  sharesJson: text('shares_json'),                      // purchase only: member id to cents, frozen at record time
  purchaseShareId: text('purchase_share_id'),
  since: text('since'),                                 // commitment only: the day it was marked shared
  until: text('until'),                                 // commitment only: the day sharing stopped (occurrences due before it stay shared); null while shared
  cadence: text('cadence', { enum: ['monthly', 'quarterly', 'yearly'] }),
  dueDay: integer('due_day'),
  dueMonth: integer('due_month'),
  categoryKey: text('category_key'),
  updatedAt: text('updated_at'),
});

export const shareSettlements = sqliteTable('share_settlements', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  shareId: text('share_id').unique(),
  private: integer('private').notNull().default(0),
  fromId: text('from_id').notNull(),
  toId: text('to_id').notNull(),
  amountCents: integer('amount_cents').notNull(),
  day: text('day').notNull(),
  transactionId: integer('transaction_id'),             // the matched bank credit; local only
  createdAt: text('created_at').notNull(),
});

export const schema = {
  shareHousehold,
  shareMembers,
  shareLinks,
  shareFields,
  shareOutbox,
  shareInboxSeen,
  shareState,
  shareSplits,
  shareSettlements,
  liabilityPurchases,
  liabilityPayments,
  subcategories,
  products,
  productAliases,
  accounts,
  categories,
  transactions,
  merchantRules,
  receipts,
  receiptItems,
  itemKindCache,
  incomeSources,
  commitments,
  provisions,
  budgets,
  goals,
  cycles,
  bankConnections,
  syncRuns,
  alerts,
  wishlist,
  liabilities,
  referenceBudgets,
  calendarEvents,
  healthScores,
  cashLog,
  mailAccounts,
  mailSenders,
  mailMessages,
  tasks,
  purchases,
  purchaseItems,
  receiptSources,
  chatMessages,
  settings,
  corrections,
  llmCalls,
  merchantAliases,
  storeVariants,
  storePairDecisions,
  shoppingLists,
  shoppingItems,
  shoppingWordLinks,
  priceQuotes,
  priceVerdicts,
  textTranslations,
};
