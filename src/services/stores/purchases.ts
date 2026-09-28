import { inArray, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { liabilityPurchases, merchantAliases, purchaseItems, purchases, receiptItems, receipts, transactions } from '@/data/schema';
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
}

const SOURCE_ORDER: PurchaseSource[] = ['bank', 'app', 'photo', 'mail', 'bnpl'];
const ordered = (s: Set<PurchaseSource>) => SOURCE_ORDER.filter((x) => s.has(x));
const LIVE_PENDING = new Set(['pending', 'needs_review']);
const CHUNK = 500;
const chunks = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));

type Tx = { id: number; key: string; date: string; amount: number; source: string; dedupe: string; counterparty: string | null; displayName: string | null; description: string; categoryId: number | null; receiptId: number | null };
type Rc = { id: number; merchant: string; source: string; date: string; cents: number; txId: number | null; lines: number };
type Pu = { id: number; merchant: string; key: string; source: string; date: string; cents: number; status: string; txId: number | null; liabilityId: number | null; lines: number };
type Lp = { id: number; merchant: string; cents: number; txId: number | null; liabilityId: number; date: string; scheduleJson: string | null; firstDue: string | null; remaining: number };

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

/** The store of every key: the alias map (one hop), loaded once per query. */
export async function aliasMap(db: Db): Promise<{ resolve: (k: string) => string; members: (store: string) => string[]; rows: { aliasKey: string; merchantKey: string; source: string; confidence: number | null }[] }> {
  const rows = await db.select({ aliasKey: merchantAliases.aliasKey, merchantKey: merchantAliases.merchantKey, source: merchantAliases.source, confidence: merchantAliases.confidence }).from(merchantAliases);
  const to = new Map(rows.map((r) => [r.aliasKey, r.merchantKey]));
  const resolve = (k: string) => to.get(k) ?? k;
  return { resolve, members: (store: string) => [store, ...rows.filter((r) => r.merchantKey === store).map((r) => r.aliasKey)], rows };
}

const txColumns = {
  id: transactions.id, key: transactions.merchantKey, date: transactions.bookingDate, amount: transactions.amountCents, source: transactions.source, dedupe: transactions.dedupeHash,
  counterparty: transactions.counterpartyName, displayName: transactions.displayName, description: transactions.descriptionRaw, categoryId: transactions.categoryId, receiptId: transactions.receiptId,
};

async function loadDocs(db: Db): Promise<{ rcs: Rc[]; pus: Pu[]; lps: Lp[] }> {
  const rLines = new Map((await db.select({ id: receiptItems.receiptId, n: sql<number>`count(*)` }).from(receiptItems).groupBy(receiptItems.receiptId)).map((r) => [r.id, Number(r.n)]));
  const pLines = new Map((await db.select({ id: purchaseItems.purchaseId, n: sql<number>`count(*)` }).from(purchaseItems).groupBy(purchaseItems.purchaseId)).map((r) => [r.id, Number(r.n)]));
  const rcs = (await db.select({ id: receipts.id, merchant: receipts.merchant, source: receipts.source, date: receipts.purchasedAt, cents: receipts.totalCents, txId: receipts.transactionId }).from(receipts))
    .map((r) => ({ ...r, date: r.date.slice(0, 10), lines: rLines.get(r.id) ?? 0 }));
  const pus = (await db.select({ id: purchases.id, merchant: purchases.merchant, key: purchases.merchantKey, source: purchases.source, date: purchases.purchasedAt, cents: purchases.totalCents, status: purchases.status, txId: purchases.transactionId, liabilityId: purchases.liabilityId }).from(purchases))
    .map((p) => ({ ...p, date: p.date.slice(0, 10), lines: pLines.get(p.id) ?? 0 }));
  const lps = (await db.select({ id: liabilityPurchases.id, merchant: liabilityPurchases.merchant, cents: liabilityPurchases.amountCents, txId: liabilityPurchases.transactionId, liabilityId: liabilityPurchases.liabilityId, date: liabilityPurchases.createdAt, scheduleJson: liabilityPurchases.scheduleJson, firstDue: liabilityPurchases.firstDue, remaining: liabilityPurchases.remainingCents }).from(liabilityPurchases))
    .map((l) => ({ ...l, date: l.date.slice(0, 10) }));
  return { rcs, pus, lps };
}

const NO_DOCS: { rcs: Rc[]; pus: Pu[]; lps: Lp[] } = { rcs: [], pus: [], lps: [] };

// The rows a receipt, an order or a pay-later purchase points at (SQLite evaluates the subquery once).
const LINKED_IDS = sql`(SELECT transaction_id FROM receipts WHERE transaction_id IS NOT NULL
  UNION ALL SELECT transaction_id FROM purchases WHERE transaction_id IS NOT NULL
  UNION ALL SELECT transaction_id FROM liability_purchases WHERE transaction_id IS NOT NULL)`;
const LINKED = sql`(${transactions.receiptId} IS NOT NULL OR ${transactions.id} IN ${LINKED_IDS})`;
const UNLINKED = sql`(${transactions.receiptId} IS NULL AND ${transactions.id} NOT IN ${LINKED_IDS})`;

/**
 * Per key, the bank rows no document points at: those are one purchase each, so the list sums them in SQL. `name`
 * `categoryId` and `lastCents` are the latest row's (SQLite takes bare columns from the row of the one max() aggregate).
 */
export interface KeyTotals { key: string; cycleCents: number; yearCents: number; yearCount: number; lastDate: string; lastCents: number; spends: number; bank: number; card: number; name: string | null; categoryId: number | null }
export async function unlinkedTotals(db: Db, o: { cycle: { start: string; end: string }; year: { from: string; to: string } }): Promise<KeyTotals[]> {
  const t = transactions;
  const inCycle = sql`${t.bookingDate} >= ${o.cycle.start} AND ${t.bookingDate} <= ${o.cycle.end}`;
  const inYear = sql`${t.bookingDate} >= ${o.year.from} AND ${t.bookingDate} <= ${o.year.to}`;
  const rows = await db
    .select({
      key: t.merchantKey,
      cycleCents: sql<number>`coalesce(sum(CASE WHEN ${inCycle} THEN -${t.amountCents} ELSE 0 END), 0)`,
      yearCents: sql<number>`coalesce(sum(CASE WHEN ${inYear} THEN -${t.amountCents} ELSE 0 END), 0)`,
      yearCount: sql<number>`coalesce(sum(CASE WHEN ${inYear} AND ${t.amountCents} < 0 THEN 1 ELSE 0 END), 0)`,
      spends: sql<number>`coalesce(sum(CASE WHEN ${t.amountCents} < 0 THEN 1 ELSE 0 END), 0)`,
      bank: sql<number>`coalesce(sum(CASE WHEN ${t.source} <> 'manual' THEN 1 ELSE 0 END), 0)`,
      card: sql<number>`coalesce(sum(CASE WHEN ${t.source} <> 'manual' AND ${t.merchantKey} LIKE 'name:%' AND ${t.amountCents} < 0 THEN 1 ELSE 0 END), 0)`,
      lastDate: sql<string>`max(${t.bookingDate})`,
      name: t.displayName,
      categoryId: t.categoryId,
      lastAmount: t.amountCents,
    })
    .from(t)
    .where(UNLINKED)
    .groupBy(t.merchantKey);
  return rows.map(({ lastAmount, ...r }) => ({ ...r, lastCents: -lastAmount, cycleCents: Number(r.cycleCents), yearCents: Number(r.yearCents), yearCount: Number(r.yearCount), spends: Number(r.spends), bank: Number(r.bank), card: Number(r.card) }));
}

const emptyLedger = (): StoreLedger => ({ purchases: [], txs: [], hasCard: false, receiptIds: [], purchaseIds: [], liabilityPurchases: [], docNames: [] });

/**
 * The ledger of one store (`only`: its store key, as resolved) or of every store. One pass over the bank rows and the
 * documents; entries newest first.
 */
export async function buildLedgers(db: Db, only?: string, opts: { linkedOnly?: boolean } = {}): Promise<Map<string, StoreLedger>> {
  const { resolve, members } = await aliasMap(db);
  const { rcs, pus, lps } = await loadDocs(db);
  const rcStore = (r: Rc) => resolve(storeKeyForName(r.merchant));
  const puStore = (p: Pu) => resolve(p.key);
  const lpStore = (l: Lp) => resolve(storeKeyForName(l.merchant));

  // The bank and manual rows: every one, only those a document points at (the list sums the rest in SQL,
  // unlinkedTotals), or the store's own keys plus the rows its documents point at.
  let txs: Tx[];
  if (only == null) txs = opts.linkedOnly ? await db.select(txColumns).from(transactions).where(LINKED) : await db.select(txColumns).from(transactions);
  else {
    txs = [];
    for (const part of chunks(members(only))) txs.push(...(await db.select(txColumns).from(transactions).where(inArray(transactions.merchantKey, part))));
    const have = new Set(txs.map((t) => t.id));
    const linked = [...rcs.filter((r) => rcStore(r) === only).map((r) => r.txId), ...pus.filter((p) => puStore(p) === only).map((p) => p.txId), ...lps.filter((l) => lpStore(l) === only).map((l) => l.txId)]
      .filter((id): id is number => id != null && !have.has(id));
    for (const part of chunks([...new Set(linked)])) txs.push(...(await db.select(txColumns).from(transactions).where(inArray(transactions.id, part))));
  }
  const txById = new Map(txs.map((t) => [t.id, t]));
  // In the scoped case a document's row may simply not be loaded (another store's key): ask whether it exists.
  const exists = new Set(txById.keys());
  if (only != null) {
    const pointed = [...rcs.map((r) => r.txId), ...pus.map((p) => p.txId), ...lps.map((l) => l.txId)].filter((id): id is number => id != null && !exists.has(id));
    for (const part of chunks([...new Set(pointed)])) for (const r of await db.select({ id: transactions.id }).from(transactions).where(inArray(transactions.id, part))) exists.add(r.id);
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
    for (const r of docs.rcs) sources.add(r.source === 'photo' ? 'photo' : 'app');
    for (const p of docs.pus) if (p.source !== 'manual') sources.add(p.source === 'mail' ? 'mail' : 'app');
    if (docs.lps.length) sources.add('bnpl');
    const placeholderOf = docs.pus.find((p) => t.source === 'manual' && t.dedupe === `purchase:${p.id}`);
    const pending = !!placeholderOf && LIVE_PENDING.has(placeholderOf.status);
    const open: StorePurchase['open'] = t.source !== 'manual' ? { kind: 'transaction', id: t.id }
      : docs.pus[0] ? { kind: 'purchase', id: docs.pus[0].id }
      : docs.lps[0] ? { kind: 'liability', id: docs.lps[0].liabilityId }
      : { kind: 'transaction', id: t.id };
    l.purchases.push({
      id: pending ? `purchase:${placeholderOf!.id}` : `tx:${t.id}`, date: t.date, cents: -t.amount, sources: ordered(sources), lineCount: Math.max(0, ...docs.rcs.map((r) => r.lines), ...docs.pus.map((p) => p.lines)),
      status: t.amount > 0 ? 'refunded' : pending ? 'pending' : 'charged', open,
    });
    l.txs.push({ key: t.key, date: t.date, displayName: t.displayName, categoryId: t.categoryId });
    if (t.source !== 'manual' && t.key.startsWith('name:') && t.amount < 0) l.hasCard = true;
    l.receiptIds.push(...docs.rcs.map((r) => r.id));
    l.purchaseIds.push(...docs.pus.map((p) => p.id));
    l.docNames.push(...docs.rcs.map((r) => r.merchant), ...docs.pus.map((p) => p.merchant));
  }

  // Documents with no bank row (yet): their own entry. A dangling link (the row was deleted) counts as none.
  const unlinked = (id: number | null) => id == null || !exists.has(id);
  for (const r of rcs) {
    const store = rcStore(r);
    if (!unlinked(r.txId) || !r.merchant.trim() || !want(store)) continue;
    const l = ledger(store);
    l.purchases.push({ id: `receipt:${r.id}`, date: r.date, cents: r.cents, sources: [r.source === 'photo' ? 'photo' : 'app'], lineCount: r.lines, status: 'pending', open: { kind: 'receipt', id: r.id } });
    l.receiptIds.push(r.id);
    l.docNames.push(r.merchant);
  }
  for (const p of pus) {
    const store = puStore(p);
    // A refunded or dismissed order that never reached the bank never cost anything; a settled pay-later order
    // without a bank account is its pay-later purchase's entry.
    if (!unlinked(p.txId) || !LIVE_PENDING.has(p.status) || !want(store)) continue;
    const l = ledger(store);
    l.purchases.push({ id: `purchase:${p.id}`, date: p.date, cents: p.cents, sources: p.source === 'manual' ? [] : [p.source === 'mail' ? 'mail' : 'app'], lineCount: p.lines, status: 'pending', open: { kind: 'purchase', id: p.id } });
    l.purchaseIds.push(p.id);
    l.docNames.push(p.merchant);
  }
  for (const lp of lps) {
    const store = lpStore(lp);
    if (!want(store)) continue;
    // The remainder shows under the shop whether or not a row carries the spend.
    const l = ledger(store);
    l.liabilityPurchases.push(lp);
    if (!unlinked(lp.txId)) continue;
    l.purchases.push({ id: `bnpl:${lp.id}`, date: lp.date, cents: lp.cents, sources: ['bnpl'], lineCount: 0, status: 'charged', open: { kind: 'liability', id: lp.liabilityId } });
    l.docNames.push(lp.merchant);
  }
  for (const l of out.values()) l.purchases.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return out;
}

/** The store's purchases (any of its keys) between two days, inclusive, newest first. */
export async function storePurchases(db: Db, storeKey: string, range: { from: string; to: string }): Promise<StorePurchase[]> {
  const { resolve } = await aliasMap(db);
  const store = resolve(storeKey);
  const l = (await buildLedgers(db, store)).get(store);
  return (l?.purchases ?? []).filter((p) => p.date >= range.from && p.date <= range.to);
}
