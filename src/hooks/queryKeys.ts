import type { QueryClient } from '@tanstack/react-query';
import type { SyncChanges } from '@/services/sync/SyncOrchestrator';

/*
 * Performance A: the one registry of query keys. Every useQuery key starts with one of the roots below (a test checks
 * the hooks keep to it), each root says which data it reads, and every write — a mutation, a settings screen, the sync
 * — names the data it changed. `invalidate` then refreshes only the queries that read it, instead of every cached query
 * of every mounted tab (the old `invalidateQueries()` after each write).
 */

/** What the app stores, in the groups a write changes together. */
export type DataArea =
  | 'transactions' // transactions, merchant rules, categorisation
  | 'reviewFlags' // only the "?" flags on transactions (a subset of 'transactions' for the screens that show them)
  | 'receipts' // receipts, receipt items, products, purchases
  | 'alerts' // the inbox rows and their notifications
  | 'tasks' // mail triage's "To do"
  | 'plan' // commitments, income, budgets, goals, liabilities, contracts, wishlist, cash, candidates
  | 'cycles' // closed periods, health scores, medians
  | 'accounts' // accounts, balances, bank connections
  | 'settings' // the settings table
  | 'outbox' // the share outbox: what a write to a shared type leaves waiting to be sent (only Settings > Sharing counts it)
  | 'mail' // mailboxes, senders, messages
  | 'categories' // the taxonomy
  | 'chat'
  | 'backups'
  | 'ai' // model keys and test results
  | 'lists' // shopping lists, their items and check-offs
  | 'sharing' // the household, its members, carrier state and last sync
  | 'prices' // cached price quotes and product verdicts (a price check writes only these)
  | 'stores' // Winkels: store identity (aliases, names, labels, exclusions)
  | 'syncLog'; // sync runs, LLM calls (Diagnostics)

// Money's page and its By shop and By product lists: whatever refreshes one refreshes all three.
const MONEY = ['transactions', 'receipts', 'settings', 'plan', 'stores', 'sharing', 'accounts', 'categories', 'mail'] as const;

/** Every query root and the data it reads. A root reading nothing stored (a platform question) lists none. */
export const QUERY_READS = {
  today: ['reviewFlags', 'transactions', 'receipts', 'plan', 'cycles', 'accounts', 'settings'],
  transactions: ['reviewFlags', 'transactions', 'plan', 'categories', 'accounts'],
  transactionSummary: ['reviewFlags', 'transactions'],
  transaction: ['reviewFlags', 'transactions', 'receipts', 'plan', 'categories', 'accounts'],
  merchantCount: ['transactions'],
  inbox: ['alerts'],
  inboxUnread: ['alerts'],
  agenda: ['tasks', 'mail', 'sharing', 'plan', 'transactions', 'settings'],
  agendaPast: ['tasks', 'mail'],
  due: ['plan', 'transactions', 'accounts', 'settings', 'sharing', 'mail'], // 'mail': an order mail alone brings a pay-later part
  plan: ['plan', 'alerts', 'settings', 'transactions', 'mail'],
  budgets: ['plan', 'transactions', 'settings'],
  fixed: ['plan', 'transactions', 'settings'],
  fixedDetail: ['plan', 'transactions', 'settings'],
  income: ['plan', 'transactions', 'settings'],
  goals: ['plan', 'accounts', 'sharing'],
  liabilities: ['plan', 'transactions', 'sharing', 'settings', 'mail'], // 'mail': an order mail alone brings a pay-later debt
  contracts: ['plan', 'alerts'],
  proposedSenders: ['mail'],
  wishlist: ['plan', 'sharing'],
  proposal: ['plan', 'transactions', 'settings', 'cycles'],
  proposalProse: [],
  analytics: ['transactions', 'receipts', 'settings', 'plan', 'mail'], // 'mail': a sync that only brought an order mail
  groceries: ['transactions', 'receipts', 'settings', 'plan', 'mail'], // plan: the budget, and what is shared of it
  health: ['cycles', 'transactions', 'settings', 'plan', 'accounts', 'sharing'], // what currentHealth reads; the empty states follow the payday and the first booking
  category: ['transactions', 'receipts', 'settings', 'plan', 'accounts', 'categories'],
  subcategory: ['transactions', 'receipts', 'settings', 'mail'],
  product: ['receipts', 'mail'],
  // Money (C5): the picker's environment, the figures, one explain sheet, What changed, the Receipts list and a product's prices.
  period: ['settings', 'transactions', 'sharing'],
  money: MONEY,
  moneyShops: MONEY,
  moneyProducts: MONEY,
  explain: ['transactions', 'settings', 'plan', 'sharing', 'accounts', 'categories', 'cycles', 'mail'], // cycles: Health's closed periods; mail: the orders behind Outstanding
  // What changed, the list and a product's prices read every row (never Money's Mine / Shared choice): no 'sharing'. The categories in What changed are at your share: 'plan'.
  changed: ['transactions', 'receipts', 'settings', 'plan', 'stores', 'categories', 'mail'],
  receiptsList: ['receipts', 'transactions', 'settings', 'mail'],
  productPrices: ['receipts', 'transactions', 'settings', 'stores', 'categories', 'mail'],
  narration: ['cycles', 'settings'],
  receipt: ['receipts', 'transactions', 'mail'],
  unlinkedReceipts: ['receipts', 'transactions'],
  itemEdit: ['receipts'],
  categories: ['categories'],
  accountsSheet: ['accounts', 'plan'],
  accountList: ['accounts'],
  chat: ['chat'],
  diagnostics: ['syncLog', 'settings'],
  diagnosticsNotifications: ['settings', 'alerts'],
  diagnosticsBackground: ['settings'],
  settingsSnapshot: ['settings', 'accounts', 'receipts', 'mail', 'ai', 'backups', 'sharing'],
  backups: ['backups'],
  sourcesReview: ['transactions', 'reviewFlags'], // Settings → Sources, "No category yet": the count of the review list it opens
  bankApp: [],
  bankDetail: ['accounts'],
  aspsps: [],
  aiKeys: ['ai', 'settings'],
  aiTest: ['ai'],
  smartAssistant: ['ai', 'settings'],
  triageSettings: ['settings', 'mail'],
  mail: ['mail', 'settings'],
  // Winkels: the store list (and a shop name's link to its store), and one store's screen ([qk.store, key, …]). A store
  // gathers the bank rows, receipts, orders and mail of its spellings.
  stores: ['stores', 'transactions', 'receipts', 'mail', 'settings'],
  store: ['stores', 'transactions', 'receipts', 'mail', 'settings', 'sharing'],
  // Shopping lists: the overview, and one list ([qk.listDetail, id, …]).
  lists: ['lists', 'receipts', 'settings'],
  listDetail: ['lists', 'receipts', 'stores', 'settings', 'sharing'],
  // Household sharing: members, switches, carrier and last sync.
  sharing: ['sharing', 'settings', 'outbox'],
  // Plan > Shared costs and the balance: the splits, settle-ups and incomes, and the bank credits that settle them. Not on the pages that show your share (a split and a settle-up are 'plan').
  sharingSplit: ['sharing', 'plan', 'transactions'],
  // The Shared switch of one payment, receipt, fixed cost or list: whether it is there, on, and how it is divided.
  sharedSwitch: ['sharing', 'plan', 'transactions', 'receipts', 'lists'],
  // Settings → Household → Default share.
  shareDefaults: ['sharing'],
  // Sheet/ShareSplit: the roster, who I am and the incomes entered for splitting.
  shareSplitSetup: ['sharing'],
  // Sheet/ShareItem: who added and last changed one shared row, and its Private switch.
  marker: ['sharing', 'plan', 'tasks', 'lists', 'receipts'],
  // What is due again for a list ([qk.listSuggestions, id, …]): rhythm over the year's purchases, read apart from the page.
  listSuggestions: ['lists', 'receipts', 'settings'],
  // Sheet/AddItem's matches for the typed words: the owner's products and when they last bought them.
  listCandidates: ['receipts'],
  // A list's prices and plans ([qk.listPrices, id, …]): the cached quotes over its items, and the usual store they are compared with.
  // The usual store comes from the stores root's own cache entry; a bank sync reaches it through 'transactions'.
  listPrices: ['lists', 'prices', 'receipts', 'stores', 'transactions'],
} as const satisfies Record<string, readonly DataArea[]>;

export type QueryRoot = keyof typeof QUERY_READS;
/** The first element of every query key: `[qk.today, demo, state, lang]`. */
export const qk = Object.fromEntries(Object.keys(QUERY_READS).map((k) => [k, k])) as { [K in QueryRoot]: K };

/** What each kind of write changes. Screens and hooks name the write; the areas follow from here. */
export const WRITE_AREAS = {
  setCategory: ['transactions', 'reviewFlags'],
  clearReview: ['reviewFlags'],
  acknowledgeAlert: ['alerts'],
  muteNotifications: ['settings'],
  // An Inbox question's answer (Task 8b, Jev everywhere): a merchant to Openstaand, a fixed cost's amount, a refund, a wish
  // bought, a debt, a shared cost — transactions, Plan and Today.
  answerQuestion: ['alerts', 'plan', 'transactions', 'reviewFlags', 'outbox'],
  // Confirming or editing a fixed cost, income, goal… also relabels its transactions ("fixed cost Rent"), and a fixed cost's end date or delete moves its reminders.
  planEdit: ['plan', 'transactions', 'alerts', 'outbox'],
  // An income may set the payday and so backfill the history's health rows (cycles).
  planIncome: ['plan', 'transactions', 'outbox', 'cycles'],
  // A contract or a wish moves its reminders: the alert rules run again.
  planAlerts: ['plan', 'alerts', 'outbox'],
  cash: ['plan'],
  senders: ['mail', 'plan'],
  // A sender read from now on brings its mail in: tasks, purchases, receipts.
  senderConfirm: ['mail', 'plan', 'tasks', 'alerts', 'transactions', 'receipts'],
  nibud: ['plan', 'settings'],
  purchase: ['transactions', 'receipts', 'plan', 'outbox'],
  liabilityEdit: ['plan', 'transactions', 'outbox'],
  receiptEdit: ['receipts', 'transactions'],
  budgetLimits: ['plan'],
  taskAction: ['tasks', 'alerts', 'outbox'],
  // The Agenda's own add, edit, delete and tick: tasks, their alerts, and what a shared one leaves in the outbox.
  agendaEdit: ['tasks', 'alerts', 'outbox'],
  bannerDismiss: ['settings'],
  settings: ['settings'],
  aiSettings: ['ai', 'settings'],
  mailboxes: ['mail', 'settings', 'tasks', 'alerts'],
  receiptSources: ['receipts', 'settings'],
  scan: ['receipts', 'transactions'],
  chatMessage: ['chat'],
  // The assistant's tools write plan rows, categories, wishes and cash notes.
  chatWrite: ['chat', 'plan', 'transactions', 'alerts'],
  recategorise: ['transactions'],
  backup: ['backups', 'settings'],
  // An import or a new bank changes nearly everything a screen shows.
  import: ['transactions', 'receipts', 'plan', 'cycles', 'accounts', 'settings', 'alerts', 'categories'],
  bank: ['transactions', 'plan', 'cycles', 'accounts', 'settings', 'alerts'],
  categorySeed: ['categories', 'transactions'],
  // Winkels: a join, split or rename (useStoreWrites), and a store's category, which its rows follow — invalidateStore
  // narrows the store screens to the one store.
  storeEdit: ['stores'],
  storeCategory: ['stores', 'transactions', 'reviewFlags'],
  // Shopping lists: create, tick, add, remove, choose a plan, finish, reuse, settings; a price check wrote quotes and prices.
  listEdit: ['lists', 'outbox'],
  listPrices: ['prices'],
  // Sharing: join, leave, remove, rename, switches, carrier choice.
  sharingEdit: ['sharing', 'settings'],
  // Mark a cost shared, edit its split, own income for splitting.
  splitEdit: ['plan', 'sharing'],
  // The Shared switch: what counts for me changes on every page, and it leaves something waiting to be sent. The first list that is shared changes what the lists' switch in Settings says.
  shareSwitch: ['plan', 'sharing', 'transactions', 'receipts', 'lists', 'outbox'],
  // The split a category starts with; it shares nothing and changes no figure.
  shareDefaults: ['sharing'],
  // A settle-up recorded or taken back by the member who received the money, or an answer about a payment between members; the Inbox asks the same.
  settleUp: ['plan', 'sharing', 'transactions', 'alerts', 'outbox'],
  // One row's Private switch: the row's own screen refreshes (it sends nothing).
  setPrivate: ['plan', 'tasks', 'lists', 'receipts'],
} as const satisfies Record<string, readonly DataArea[]>;
export type WriteKind = keyof typeof WRITE_AREAS;

/** The query roots that read any of `areas`. */
export function rootsReading(areas: Iterable<DataArea>): QueryRoot[] {
  const set = new Set(areas);
  // The review flags are part of the transactions: a write to transactions may change them too.
  if (set.has('transactions')) set.add('reviewFlags');
  return (Object.keys(QUERY_READS) as QueryRoot[]).filter((r) => (QUERY_READS[r] as readonly DataArea[]).some((a) => set.has(a)));
}

/**
 * Refreshes the queries that read what `what` changed (a write kind, or the areas themselves). `except`: roots the
 * caller already brought up to date with setQueryData.
 */
export function invalidate(client: Pick<QueryClient, 'invalidateQueries'>, what: WriteKind | readonly DataArea[], except: QueryRoot[] = []): Promise<void> {
  const areas = typeof what === 'string' ? WRITE_AREAS[what] : what;
  const roots = rootsReading(areas).filter((r) => !except.includes(r));
  return Promise.all(roots.map((root) => client.invalidateQueries({ queryKey: [root] }))).then(() => undefined);
}

/** Every query (a language's digits changed: every cached label is stale). */
export function invalidateAll(client: Pick<QueryClient, 'invalidateQueries'>): Promise<void> {
  return client.invalidateQueries();
}

/** What a sync run changed (SyncOrchestrator's SyncChanges), as data areas. */
export function syncAreas(c: SyncChanges): DataArea[] {
  const areas: DataArea[] = [];
  if (c.transactions) areas.push('transactions');
  if (c.cycles) areas.push('cycles');
  if (c.alerts || c.alertsClosed) areas.push('alerts');
  if (c.tasks) areas.push('tasks');
  if (c.receipts) areas.push('receipts');
  if (c.plan) areas.push('plan');
  if (c.accounts) areas.push('accounts');
  if (c.mail) areas.push('mail');
  if (c.backups) areas.push('backups');
  if (c.stores) areas.push('stores');
  if (c.lists) areas.push('lists');
  if (c.share) areas.push('sharing');
  return areas;
}

/** After a sync: the queries reading what it changed; a new "updated at" alone refreshes Today's sync line and Sources. */
export function invalidateForSync(client: Pick<QueryClient, 'invalidateQueries'>, c: SyncChanges): Promise<void> {
  const roots = new Set(rootsReading(syncAreas(c)));
  if (c.lastSync) { roots.add(qk.today); roots.add(qk.settingsSnapshot); }
  return Promise.all([...roots].map((root) => client.invalidateQueries({ queryKey: [root] }))).then(() => undefined);
}
