import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { merchantAliases } from '@/data/schema';
import { descriptorOf } from '@/integrations/receipts/descriptors';
import { isIntermediary } from '@/normalise/intermediary';
import { storeKeyForName } from '@/normalise/merchant';

// Winkels (stores spec §2.3): one purchase, counted once, from every source. The bank row is the anchor: a receipt
// (receipts.transaction_id), mail order (purchases.transaction_id) or pay-later purchase
// (liability_purchases.transaction_id) linked to it adds its source and lines, never its amount. What is not linked
// yet is its own entry, `pending`. A refund on the bank (a positive amount) is a negative entry. A payment service's
// row (Mollie, Adyen…) belongs to the shop its linked order or receipt names. Nothing is copied: the entries are
// computed from the existing tables at read time.

export type PurchaseSource = 'bank' | 'app' | 'photo' | 'mail' | 'bnpl';
export interface StorePurchase {
  id: string;
  date: string;
  /** Outgoing as a positive number; a refund is negative. */
  cents: number;
  sources: PurchaseSource[];
  lineCount: number;
  status: 'charged' | 'pending' | 'refunded';
  /** What a tap opens; `liability` → the liability's screen (/plan/outstanding). */
  open: { kind: 'transaction' | 'receipt' | 'purchase' | 'liability'; id: number };
  /** The receipts and orders whose lines belong to this entry (Often bought, for a period). */
  docs?: { receipts: number[]; purchases: number[] };
  /** The receipts behind this entry, for their source labels (receiptSourceLabel). */
  receipts?: { source: string; merchant: string; manual: boolean }[];
}

const SOURCE_ORDER: PurchaseSource[] = ['bank', 'app', 'photo', 'mail', 'bnpl'];
const ordered = (s: Set<PurchaseSource>) => SOURCE_ORDER.filter((x) => s.has(x));
const LIVE_PENDING = new Set(['pending', 'needs_review']);

type Tx = { id: number; key: string; date: string; amount: number; source: string; dedupe: string; counterparty: string | null; displayName: string | null; description: string; categoryId: number | null; receiptId: number | null };
type Rc = { id: number; merchant: string; source: string; date: string; cents: number; txId: number | null; lines: number; manual: boolean; refunded: boolean };
const sourceOfReceipt = (r: { source: string }): PurchaseSource => { const k = descriptorOf(r.source)?.kind; return k === 'mail' ? 'mail' : k === 'photo' ? 'photo' : 'app'; };
const rcLabel = (r: Rc) => ({ source: r.source, merchant: r.merchant, manual: r.manual });
type Pu = { id: number; merchant: string; key: string; source: string; date: string; cents: number; status: string; txId: number | null; liabilityId: number | null; lines: number };
type Lp = { id: number; merchant: string; cents: number; txId: number | null; liabilityId: number; date: string; scheduleJson: string | null; firstDue: string | null; remaining: number; receiptId: number | null };

/** Everything one store is made of, for the queries (queries.ts) and the chat tool. */
export interface StoreLedger {
  purchases: StorePurchase[];
  /** Member bank or manual rows (for the name and category fallbacks), and whether one is a card payment. */
  txs: { key: string; date: string; displayName: string | null; categoryId: number | null }[];
  hasCard: boolean;
  receiptIds: number[];
  purchaseIds: number[];
  liabilityPurchases: Lp[];
  docNames: string[];
}

export type Aliases = Awaited<ReturnType<typeof aliasMap>>;

/** The store of every key: the alias map (one hop), loaded once per query. */
export async function aliasMap(db: Db): Promise<{ resolve: (k: string) => string; members: (store: string) => string[]; rows: { aliasKey: string; merchantKey: string; source: string; confidence: number | null }[] }> {
  const rows = await db.select({ aliasKey: merchantAliases.aliasKey, merchantKey: merchantAliases.merchantKey, source: merchantAliases.source, confidence: merchantAliases.confidence }).from(merchantAliases);
  const to = new Map(rows.map((r) => [r.aliasKey, r.merchantKey]));
  const resolve = (k: string) => to.get(k) ?? k;
  return { resolve, members: (store: string) => [store, ...rows.filter((r) => r.merchantKey === store).map((r) => r.aliasKey)], rows };
}

// Performance B: the store reads are raw SQL read with db.values (positional rows). Drizzle's select builder maps every
// cell through its column objects, which on the five-year seed (20 048 rows, 1 505 receipts) cost several times the
// queries themselves — the Transactions list made the same move (repos/transactions.ts).
type TxValues = [number, string, string, number, string, string, string | null, string | null, string, number | null, number | null];
const TX_COLS = sql`id, merchant_key, booking_date, amount_cents, source, dedupe_hash, counterparty_name, display_name, description_raw, category_id, receipt_id`;
async function txRows(db: Db, where: ReturnType<typeof sql>): Promise<Tx[]> {
  const rows = (await db.values<TxValues>(sql`select ${TX_COLS} from transactions where ${where}`)) as unknown as TxValues[];
  return rows.map(([id, key, date, amount, source, dedupe, counterparty, displayName, description, categoryId, receiptId]) => ({ id, key, date, amount, source, dedupe, counterparty, displayName, description, categoryId, receiptId }));
}
// A list as one JSON parameter (`IN (SELECT value FROM json_each(?))`): hundreds of ids as separate parameters cost more
// in drizzle's SQL building than the query, and need chunking under SQLite's variable limit.
const inList = (ids: readonly (number | string)[]) => sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`;

// Every document: a store's list and detail need them all (a store's receipts can be any age). These are the only
// reads that scan receipts (1 505 rows on the five-year seed, under a millisecond); the plan guard allows them by name.
// `lines`: how many lines each has, which only a store's own page shows; counting them reads every line of every receipt.
async function loadDocs(db: Db, lines: boolean): Promise<{ rcs: Rc[]; pus: Pu[]; lps: Lp[] }> {
  const rLines = new Map(!lines ? [] : ((await db.values<[number, number]>(sql`select receipt_id, count(*) from receipt_items group by receipt_id`)) as unknown as [number, number][]).map(([id, n]) => [id, Number(n)]));
  const pLines = new Map(!lines ? [] : ((await db.values<[number, number]>(sql`select purchase_id, count(*) from purchase_items group by purchase_id`)) as unknown as [number, number][]).map(([id, n]) => [id, Number(n)]));
  const rcs = ((await db.values<[number, string, string, string, number, number | null, number, number]>(sql`select id, merchant, source, purchased_at, total_cents, transaction_id, raw_json is null, refunded_at is not null from receipts /* stores: every document */`)) as unknown as [number, string, string, string, number, number | null, number, number][])
    .map(([id, merchant, source, date, cents, txId, noRaw, refunded]) => ({ id, merchant, source, date: date.slice(0, 10), cents, txId, lines: rLines.get(id) ?? 0, manual: source === 'photo' && Number(noRaw) === 1, refunded: Number(refunded) === 1 }));
  // What a split hangs on is no document of its own (Clarity C8): it says nothing that its bank row or its receipt does not.
  const pus = ((await db.values<[number, string, string, string, string, number, string, number | null, number | null]>(sql`select id, merchant, merchant_key, source, purchased_at, total_cents, status, transaction_id, liability_id from purchases where origin = 'own' and coalesce(dedupe_hash, '') not like 'split-%'`)) as unknown as [number, string, string, string, string, number, string, number | null, number | null][])
    .map(([id, merchant, key, source, date, cents, status, txId, liabilityId]) => ({ id, merchant, key, source, date: date.slice(0, 10), cents, status, txId, liabilityId, lines: pLines.get(id) ?? 0 }));
  const lps = ((await db.values<[number, string, number, number | null, number, string, string | null, string | null, number, number | null]>(sql`select id, merchant, amount_cents, transaction_id, liability_id, created_at, schedule_json, first_due, remaining_cents, receipt_id from liability_purchases`)) as unknown as [number, string, number, number | null, number, string, string | null, string | null, number, number | null][])
    .map(([id, merchant, cents, txId, liabilityId, date, scheduleJson, firstDue, remaining, receiptId]) => ({ id, merchant, cents, txId, liabilityId, date: date.slice(0, 10), scheduleJson, firstDue, remaining, receiptId }));
  return { rcs, pus, lps };
}

const NO_DOCS: { rcs: Rc[]; pus: Pu[]; lps: Lp[] } = { rcs: [], pus: [], lps: [] };

// The rows a receipt, an order or a pay-later purchase points at (SQLite evaluates the subquery once).
const LINKED_IDS = sql`(SELECT transaction_id FROM receipts WHERE transaction_id IS NOT NULL
  UNION ALL SELECT transaction_id FROM purchases WHERE transaction_id IS NOT NULL AND coalesce(dedupe_hash, '') NOT LIKE 'split-%'
  UNION ALL SELECT transaction_id FROM liability_purchases WHERE transaction_id IS NOT NULL)`;
// Every row a document points at, plus rows with their own receipt_id: the ids first (UNION ALL, each branch by an index —
// a plain UNION merge-sorts and SQLite then scans transactions in rowid order), then the rows by primary key.
// An OR across receipt_id and id, or an IN over the union, scans the table.
async function linkedRows(db: Db): Promise<Tx[]> {
  const ids = (await db.values<[number]>(sql`SELECT id FROM transactions WHERE receipt_id IS NOT NULL UNION ALL SELECT * FROM ${LINKED_IDS}`)) as unknown as [number][];
  return ids.length ? txRows(db, sql`id IN ${inList([...new Set(ids.map(([id]) => id))])}`) : [];
}
const UNLINKED = sql`(receipt_id IS NULL AND id NOT IN ${LINKED_IDS})`;

/**
 * Per key, the bank rows no document points at: those are one purchase each, so the list sums them in SQL. `name`
 * `categoryId` and `lastCents` are the latest row's (SQLite takes bare columns from the row of the one max() aggregate).
 */
export interface KeyTotals { key: string; cycleCents: number; compareCents: number; yearCents: number; yearCount: number; allCents: number; allCount: number; lastDate: string; lastCents: number; spends: number; bank: number; card: number; name: string | null; categoryId: number | null }
export async function unlinkedTotals(db: Db, o: { cycle: { start: string; end: string }; year: { from: string; to: string }; compare?: { start: string; end: string } }): Promise<KeyTotals[]> {
  const inCycle = sql`booking_date >= ${o.cycle.start} AND booking_date <= ${o.cycle.end}`;
  const inYear = sql`booking_date >= ${o.year.from} AND booking_date <= ${o.year.to}`;
  const inCompare = o.compare ? sql`booking_date >= ${o.compare.start} AND booking_date <= ${o.compare.end}` : sql`0`;
  type Row = [string, number, number, number, number, number, number, number, number, string, string | null, number | null, number];
  const rows = (await db.values<Row>(sql`select merchant_key,
      coalesce(sum(CASE WHEN ${inCycle} THEN -amount_cents ELSE 0 END), 0),
      coalesce(sum(CASE WHEN ${inCompare} THEN -amount_cents ELSE 0 END), 0),
      coalesce(sum(CASE WHEN ${inYear} THEN -amount_cents ELSE 0 END), 0),
      coalesce(sum(CASE WHEN ${inYear} AND amount_cents < 0 THEN 1 ELSE 0 END), 0),
      coalesce(sum(CASE WHEN amount_cents < 0 THEN 1 ELSE 0 END), 0),
      coalesce(sum(-amount_cents), 0),
      coalesce(sum(CASE WHEN source <> 'manual' THEN 1 ELSE 0 END), 0),
      coalesce(sum(CASE WHEN source <> 'manual' AND merchant_key LIKE 'name:%' AND amount_cents < 0 THEN 1 ELSE 0 END), 0),
      max(booking_date), display_name, category_id, amount_cents
    from transactions where ${UNLINKED} group by merchant_key`)) as unknown as Row[];
  return rows.map(([key, cycleCents, compareCents, yearCents, yearCount, spends, allCents, bank, card, lastDate, name, categoryId, lastAmount]) => ({
    key, cycleCents: Number(cycleCents), compareCents: Number(compareCents), yearCents: Number(yearCents), yearCount: Number(yearCount), allCents: Number(allCents), allCount: Number(spends), spends: Number(spends), bank: Number(bank), card: Number(card), lastDate, name, categoryId, lastCents: -lastAmount,
  }));
}

const emptyLedger = (): StoreLedger => ({ purchases: [], txs: [], hasCard: false, receiptIds: [], purchaseIds: [], liabilityPurchases: [], docNames: [] });

/**
 * The ledger of one store (`only`: its store key, as resolved) or, without `only`, of every store that has a document
 * (the bank rows no document points at are one purchase each: unlinkedTotals sums them in SQL). One pass over the rows
 * and the documents; entries newest first. Without `only` the entries have no line counts: the list shows none.
 */
export async function buildLedgers(db: Db, only?: string, aliases?: Aliases): Promise<Map<string, StoreLedger>> {
  const { resolve, members } = aliases ?? (await aliasMap(db));
  const { rcs, pus, lps } = await loadDocs(db, only != null);
  // One normalisation per distinct merchant name (1 505 receipts carry a few dozen names; normaliseName costs ~8 µs).
  const byName = new Map<string, string>();
  const nameStore = (name: string) => { let k = byName.get(name); if (k === undefined) byName.set(name, (k = resolve(storeKeyForName(name)))); return k; };
  const rcStore = (r: Rc) => nameStore(r.merchant);
  const puStore = (p: Pu) => resolve(p.key);
  const lpStore = (l: Lp) => nameStore(l.merchant);

  // The bank and manual rows this ledger needs: without `only`, those a document points at (the list sums the rest in
  // SQL, unlinkedTotals); with `only`, the store's own keys plus the rows its documents point at.
  let txs: Tx[];
  if (only == null) txs = await linkedRows(db);
  else {
    txs = await txRows(db, sql`merchant_key IN ${inList(members(only))}`);
    const have = new Set(txs.map((t) => t.id));
    const linked = [...rcs.filter((r) => rcStore(r) === only).map((r) => r.txId), ...pus.filter((p) => puStore(p) === only).map((p) => p.txId), ...lps.filter((l) => lpStore(l) === only).map((l) => l.txId)]
      .filter((id): id is number => id != null && !have.has(id));
    if (linked.length) txs.push(...(await txRows(db, sql`id IN ${inList([...new Set(linked)])}`)));
  }
  const txById = new Map(txs.map((t) => [t.id, t]));
  // In the scoped case a document's row may simply not be loaded (another store's key): ask whether it exists.
  const exists = new Set(txById.keys());
  if (only != null) {
    const pointed = [...rcs.map((r) => r.txId), ...pus.map((p) => p.txId), ...lps.map((l) => l.txId)].filter((id): id is number => id != null && !exists.has(id));
    if (pointed.length) for (const [id] of (await db.values<[number]>(sql`select id from transactions where id IN ${inList([...new Set(pointed)])}`)) as unknown as [number][]) exists.add(id);
  }

  const byTx = new Map<number, { rcs: Rc[]; pus: Pu[]; lps: Lp[] }>();
  const slot = (id: number) => { let s = byTx.get(id); if (!s) byTx.set(id, (s = { rcs: [], pus: [], lps: [] })); return s; };
  for (const r of rcs) if (r.txId != null && txById.has(r.txId)) slot(r.txId).rcs.push(r);
  const rcById = new Map(rcs.map((r) => [r.id, r]));
  for (const t of txs) {
    const r = t.receiptId != null ? rcById.get(t.receiptId) : undefined;
    if (r && !byTx.get(t.id)?.rcs.includes(r)) slot(t.id).rcs.push(r);
  }
  for (const p of pus) if (p.txId != null && txById.has(p.txId)) slot(p.txId).pus.push(p);
  for (const l of lps) if (l.txId != null && txById.has(l.txId)) slot(l.txId).lps.push(l);

  const out = new Map<string, StoreLedger>();
  const ledger = (store: string) => { let l = out.get(store); if (!l) out.set(store, (l = emptyLedger())); return l; };
  const want = (store: string) => only == null || store === only;

  for (const t of txs) {
    const docs = byTx.get(t.id) ?? NO_DOCS;
    let store = resolve(t.key);
    // A payment service's row is the shop's that its order or receipt names.
    const hasDocs = docs.rcs.length + docs.pus.length + docs.lps.length > 0;
    if (hasDocs && isIntermediary(t.counterparty ?? t.displayName ?? t.key.replace(/^name:/, ''), t.description)) {
      const named = [...docs.pus.map(puStore), ...docs.rcs.map(rcStore), ...docs.lps.map(lpStore)].find((s) => s !== store);
      if (named) store = named;
    }
    if (!want(store)) continue;
    const l = ledger(store);
    const sources = new Set<PurchaseSource>();
    if (t.source !== 'manual') sources.add('bank');
    for (const r of docs.rcs) sources.add(sourceOfReceipt(r));
    for (const p of docs.pus) if (p.source !== 'manual') sources.add(p.source === 'mail' ? 'mail' : 'app');
    if (docs.lps.length) sources.add('bnpl');
    const placeholderOf = docs.pus.find((p) => t.source === 'manual' && t.dedupe === `purchase:${p.id}`);
    const pending = !!placeholderOf && LIVE_PENDING.has(placeholderOf.status);
    const open: StorePurchase['open'] = t.source !== 'manual' ? { kind: 'transaction', id: t.id }
      : docs.pus[0] ? { kind: 'purchase', id: docs.pus[0].id }
      : docs.rcs[0] ? { kind: 'receipt', id: docs.rcs[0].id } // a pay-later order's spend row: its receipt shows the plan
      : docs.lps[0] ? { kind: 'liability', id: docs.lps[0].liabilityId }
      : { kind: 'transaction', id: t.id };
    l.purchases.push({
      id: pending ? `purchase:${placeholderOf!.id}` : `tx:${t.id}`, date: t.date, cents: -t.amount, sources: ordered(sources), lineCount: Math.max(0, ...docs.rcs.map((r) => r.lines), ...docs.pus.map((p) => p.lines)),
      status: t.amount > 0 ? 'refunded' : pending ? 'pending' : 'charged', open,
      docs: { receipts: docs.rcs.map((r) => r.id), purchases: docs.pus.map((p) => p.id) }, receipts: docs.rcs.map(rcLabel),
    });
    l.txs.push({ key: t.key, date: t.date, displayName: t.displayName, categoryId: t.categoryId });
    if (t.source !== 'manual' && t.key.startsWith('name:') && t.amount < 0) l.hasCard = true;
    l.receiptIds.push(...docs.rcs.map((r) => r.id));
    l.purchaseIds.push(...docs.pus.map((p) => p.id));
    l.docNames.push(...docs.rcs.map((r) => r.merchant), ...docs.pus.map((p) => p.merchant));
  }

  // Documents with no bank row (yet): their own entry. A dangling link (the row was deleted) counts as none.
  const unlinked = (id: number | null) => id == null || !exists.has(id);
  // Paid later without a spend row (no account yet, or a reset took the rows): one purchase, its receipt's, on the day it was ordered.
  const paidLater = new Set(lps.map((lp) => lp.receiptId));
  for (const r of rcs) {
    const store = rcStore(r);
    // Refunded before the bank showed it: it never cost anything (as the purchases below).
    if (!unlinked(r.txId) || r.refunded || !r.merchant.trim() || !want(store)) continue;
    const l = ledger(store);
    l.purchases.push({ id: `receipt:${r.id}`, date: r.date, cents: r.cents, sources: [sourceOfReceipt(r), ...(paidLater.has(r.id) ? (['bnpl'] as const) : [])], lineCount: r.lines, status: paidLater.has(r.id) ? 'charged' : 'pending', open: { kind: 'receipt', id: r.id }, docs: { receipts: [r.id], purchases: [] }, receipts: [rcLabel(r)] });
    l.receiptIds.push(r.id);
    l.docNames.push(r.merchant);
  }
  for (const p of pus) {
    const store = puStore(p);
    // A refunded or dismissed order that never reached the bank never cost anything; a settled pay-later order
    // without a bank account is its pay-later purchase's entry.
    if (!unlinked(p.txId) || !LIVE_PENDING.has(p.status) || !want(store)) continue;
    const l = ledger(store);
    l.purchases.push({ id: `purchase:${p.id}`, date: p.date, cents: p.cents, sources: p.source === 'manual' ? [] : [p.source === 'mail' ? 'mail' : 'app'], lineCount: p.lines, status: 'pending', open: { kind: 'purchase', id: p.id }, docs: { receipts: [], purchases: [p.id] } });
    l.purchaseIds.push(p.id);
    l.docNames.push(p.merchant);
  }
  for (const lp of lps) {
    const store = lpStore(lp);
    if (!want(store)) continue;
    // The remainder shows under the shop whether or not a row carries the spend.
    const l = ledger(store);
    l.liabilityPurchases.push(lp);
    if (!unlinked(lp.txId) || (lp.receiptId != null && rcById.has(lp.receiptId))) continue;
    l.purchases.push({ id: `bnpl:${lp.id}`, date: lp.date, cents: lp.cents, sources: ['bnpl'], lineCount: 0, status: 'charged', open: { kind: 'liability', id: lp.liabilityId } });
    l.docNames.push(lp.merchant);
  }
  for (const l of out.values()) l.purchases.sort(newestFirst);
  return out;
}
/** Days (yyyy-mm-dd) and ids compared as they are written: localeCompare gives the same order for these and was most of what the whole list cost. */
const newestFirst = (a: StorePurchase, b: StorePurchase): number => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/** The store's purchases (any of its keys) between two days, inclusive, newest first. */
export async function storePurchases(db: Db, storeKey: string, range: { from: string; to: string }): Promise<StorePurchase[]> {
  const { resolve } = await aliasMap(db);
  const store = resolve(storeKey);
  const l = (await buildLedgers(db, store)).get(store);
  return (l?.purchases ?? []).filter((p) => p.date >= range.from && p.date <= range.to);
}
