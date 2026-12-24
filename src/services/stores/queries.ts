import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categoryRows, type CategoryInfo } from '@/data/repos/categories';
import { categories, liabilities, merchantRules, products, purchaseItems, receiptItems, receipts, settings, storeVariants, transactions } from '@/data/schema';
import { paidItemCents } from '@/data/repos/paid';
import { getSetting } from '@/data/repos/settings';
import { PAYEE_TYPE_PREFIX, personKeysSql } from '@/data/repos/stores';
import { isExcludedKey } from './identity';
import { aliasMap, buildLedgers, unlinkedTotals, type Aliases, type PurchaseSource, type StoreLedger, type StorePurchase } from './purchases';

// Winkels (stores spec §2.4): the list of stores and one store's detail, computed at read time from the existing
// tables (purchases.ts). Names and categories come from merchant_rules (the owner's, the AI's, or none yet).

export type StoreSort = 'spend' | 'recent' | 'az';
export interface StoreRow { key: string; name: string; categoryKey: string | null; cycleCents: number; yearCents: number; allCents: number; allCount: number; count: number; lastDate: string; sources: PurchaseSource[] }
export interface StoreDetail {
  key: string;
  name: string;
  /** manual: the owner's; ai: Jev's best name (storeName@v1); llm: the categorise call's; derived: the bank's spelling. */
  nameSource: 'manual' | 'ai' | 'llm' | 'derived';
  categoryKey: string | null;
  aliases: { key: string; source: string; confidence: number | null }[];
  cycleCents: number;
  /** The picked period's spend (every purchase when none is picked). */
  periodCents: number;
  yearCents: number;
  avgCents: number;
  /** 12 months, oldest first; the last is today's month. */
  months: { month: string; cents: number }[];
  open: { label: string; cents: number; dueDate: string | null }[];
  purchases: StorePurchase[];
  topItems: { name: string; count: number; cents: number; canonicalName?: string | null; nameEn?: string | null; nameAr?: string | null }[];
}

/**
 * Jev's payee-type verdict for an ambiguous key (storeAi.ts): true = not a store (person, bill or own money at
 * >= 0.80), false = a store. Absent: the spec 2.2 rules decide.
 */
const EXCLUDED_PREFIX = 'store.excluded.';
export const excludedSettingKey = (key: string) => `${EXCLUDED_PREFIX}${key}`;
/**
 * Jev's payee type of a key (stores follow-up 3, for Jev everywhere): one of PAYEE_TYPES (storeQuestions.ts) with
 * its confidence, kept for every `iban:` key and every ambiguous store once asked.
 */
export interface PayeeType { type: string; confidence: number }
export const payeeTypeSettingKey = (key: string) => `${PAYEE_TYPE_PREFIX}${key}`;
export async function payeeTypeOf(db: Db, key: string): Promise<PayeeType | null> {
  const v = await getSetting<PayeeType>(db, payeeTypeSettingKey(key));
  return v && typeof v.type === 'string' && typeof v.confidence === 'number' ? v : null;
}

/**
 * M2 (Jev everywhere): the `iban:` keys the classifier is sure (act) are a private person's, as payeeTypeOf reads them —
 * money sent to a friend or a housemate is not a leak and not a fixed cost. `personKeysSql` (repos/stores) is the same set as a
 * subquery, so a grouped query (the leaks') leaves them out without another statement.
 */
export async function personPayeeKeys(db: Db): Promise<Set<string>> {
  return new Set((await personKeysSql(db)).map((r) => r.key));
}
/** How the store step chose the display name (storeAi.ts): 'ai' (Jev at >= 0.80) or 'tiebreak'. */
export const nameBySettingKey = (key: string) => `store.nameBy.${key}`;

const SOURCE_ORDER: PurchaseSource[] = ['bank', 'app', 'photo', 'mail', 'bnpl'];
const monthOf = (day: string) => day.slice(0, 7);
function lastMonths(today: string, n = 12): string[] {
  const [y, m] = today.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}
/** The 12-month window of the bar chart: the first day of the oldest month through today. */
const yearWindow = (today: string) => ({ from: `${lastMonths(today)[0]}-01`, to: today });
const within = (p: StorePurchase, from: string, to: string) => p.date >= from && p.date <= to;
const sum = (ps: StorePurchase[]) => ps.reduce((a, p) => a + p.cents, 0);
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const title = (key: string) => key.replace(/^(name|iban):/, '').toLowerCase().replace(/(^|\s|-)([a-z])/g, (_, p, c) => p + c.toUpperCase());

type Rule = { key: string; name: string; categoryId: number; source: string; promptVersion: string | null };
async function rulesFor(db: Db, keys?: string[]): Promise<Map<string, Rule>> {
  const q = db.select({ key: merchantRules.merchantKey, name: merchantRules.displayName, categoryId: merchantRules.categoryId, source: merchantRules.source, promptVersion: merchantRules.promptVersion }).from(merchantRules);
  const rows = keys ? await q.where(inArray(merchantRules.merchantKey, keys)) : await q;
  return new Map(rows.map((r) => [r.key, r]));
}

// The store's name and category: its own rule, else a member key's rule, else what its latest row (or a document)
// says.
function identityOf(store: string, members: string[], rules: Map<string, Rule>, cats: Map<number, { key: string; kind: string }>, latest: { name: string | null; categoryId: number | null } | undefined, docName: string | undefined) {
  const rule = rules.get(store) ?? members.map((k) => rules.get(k)).find(Boolean);
  const name = rule?.name ?? (latest?.name?.trim() || docName?.trim() || title(store));
  const categoryId = rule?.categoryId ?? latest?.categoryId ?? null;
  const category = categoryId != null ? cats.get(categoryId) ?? null : null;
  return { rule, name, category };
}

/**
 * The Shops screen's name for each key (a list's stores): the key's store (its alias target), then identityOf's rule, latest
 * bank row, else the title-cased key. Three statements however many keys: aliases, the rules of the stores and their
 * members, the latest rows of the members. A store known only from a document keeps the title-cased key here.
 */
export async function storeDisplayNames(db: Db, keys: string[]): Promise<Record<string, string>> {
  if (!keys.length) return {};
  const { resolve, members } = await aliasMap(db);
  const stores = new Map(keys.map((k) => [k, resolve(k)]));
  const memberKeys = [...new Set([...stores.values()].flatMap((s) => members(s)))];
  const [rules, rows] = await Promise.all([
    rulesFor(db, memberKeys),
    db.select({ key: transactions.merchantKey, name: transactions.displayName, date: sql<string>`max(${transactions.bookingDate})` }).from(transactions).where(inArray(transactions.merchantKey, memberKeys)).groupBy(transactions.merchantKey),
  ]);
  const latestOf = (store: string) => {
    const ms = members(store);
    return rows.filter((r) => ms.includes(r.key)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  };
  const nameOf = (store: string, docName?: string) => {
    const latest = latestOf(store);
    return identityOf(store, members(store), rules, new Map(), latest && { name: latest.name, categoryId: null }, docName).name;
  };
  // A store with no rule and no bank row is known from its documents: the ledger names it as the Shops screen does.
  // ponytail: one scoped ledger per such store (usually one); loadDocs still reads every document once per store.
  const bare = [...new Set(stores.values())].filter((s) => !rules.has(s) && !members(s).some((k) => rules.has(k)) && !latestOf(s));
  const ledgers = new Map((await Promise.all(bare.map((st) => buildLedgers(db, st)))).flatMap((m) => [...m]));
  const out: Record<string, string> = {};
  for (const [key, store] of stores) out[key] = nameOf(store, ledgers.get(store)?.docNames.find((n) => n.trim()));
  return out;
}

async function categoryMap(db: Db, rows?: CategoryInfo[]) {
  return new Map((rows ?? (await categoryRows(db))).map((c) => [c.id, { key: c.key, kind: c.kind }]));
}

/** What a caller has already read and a store read may reuse. */
export interface Loaded { aliases?: Aliases; categories?: CategoryInfo[] }

/** A store with what the rules and Jev know about it (storeAi.ts reads the whole catalog, the list the stores). */
export interface CatalogRow extends StoreRow {
  /** The spend in the compare window (0 when none was asked for). */
  compareCents: number;
  /** Not a store (spec §2.2 rules, or Jev's payee type at ≥ 0.80). */
  excluded: boolean;
  /** An ambiguous payee (spec §2.5.2): Jev's payee type decides; asked once. */
  ambiguous: boolean;
  /** Jev's payee-type verdict: true = not a store, false = a store; null = not asked. */
  verdict: boolean | null;
  /** The latest purchase (for Jev's match state: a date and an amount only). */
  sample: { date: string; cents: number } | null;
  /** The store's own rule's source ('manual' = the owner's name and category). */
  ruleSource: string | null;
}

/**
 * Every key with at least one purchase, as a store. Bank rows no document points at are one purchase each and are
 * summed per key in SQL; the rest (rows with a receipt, order or pay-later purchase, and documents not on the bank
 * yet) go through the same ledger as the detail, so the list and the detail agree.
 */
export async function storeCatalog(db: Db, o: { cycle: { start: string; end: string }; today: string; compare?: { start: string; end: string } } & Loaded): Promise<CatalogRow[]> {
  const year = yearWindow(o.today);
  const aliases = o.aliases ?? (await aliasMap(db));
  const { resolve, members } = aliases;
  const [ledgers, totals, rules, cats] = await Promise.all([
    buildLedgers(db, undefined, aliases), unlinkedTotals(db, { cycle: o.cycle, year, compare: o.compare }), rulesFor(db), categoryMap(db, o.categories),
  ]);
  const verdicts = new Map((await db.select({ key: settings.key, value: settings.value }).from(settings).where(like(settings.key, `${EXCLUDED_PREFIX}%`))).map((s) => [s.key.slice(EXCLUDED_PREFIX.length), s.value === 'true']));

  type Latest = { date: string; name: string | null; categoryId: number | null };
  type Acc = { cycleCents: number; compareCents: number; yearCents: number; allCents: number; allCount: number; count: number; lastDate: string; spends: boolean; sources: Set<PurchaseSource>; card: boolean; docs: boolean; docName?: string; latest?: Latest; sample: { date: string; cents: number } | null };
  const newer = (a: Acc, l: Latest) => { if (!a.latest || l.date > a.latest.date) a.latest = l; };
  const sampled = (a: Acc, date: string, cents: number) => { if (cents > 0 && (!a.sample || date > a.sample.date)) a.sample = { date, cents }; };
  const acc = new Map<string, Acc>();
  const get = (store: string) => { let a = acc.get(store); if (!a) acc.set(store, (a = { cycleCents: 0, compareCents: 0, yearCents: 0, allCents: 0, allCount: 0, count: 0, lastDate: '', spends: false, sources: new Set(), card: false, docs: false, sample: null })); return a; };
  for (const t of totals) {
    const a = get(resolve(t.key));
    a.cycleCents += t.cycleCents;
    a.compareCents += t.compareCents;
    a.yearCents += t.yearCents;
    a.allCents += t.allCents;
    a.allCount += t.allCount;
    a.count += t.yearCount;
    if (t.lastDate > a.lastDate) a.lastDate = t.lastDate;
    if (t.spends) a.spends = true;
    if (t.bank) a.sources.add('bank');
    if (t.card) a.card = true;
    newer(a, { date: t.lastDate, name: t.name, categoryId: t.categoryId });
    sampled(a, t.lastDate, t.lastCents);
  }
  for (const [store, l] of ledgers) {
    const a = get(store);
    for (const p of l.purchases) {
      a.allCents += p.cents;
      if (p.status !== 'refunded') a.allCount++;
      if (within(p, o.cycle.start, o.cycle.end)) a.cycleCents += p.cents;
      if (o.compare && within(p, o.compare.start, o.compare.end)) a.compareCents += p.cents;
      if (within(p, year.from, year.to)) { a.yearCents += p.cents; if (p.status !== 'refunded') a.count++; }
      if (p.date > a.lastDate) a.lastDate = p.date;
      if (p.status !== 'refunded') a.spends = true;
      for (const s of p.sources) { a.sources.add(s); if (s !== 'bank') a.docs = true; }
      sampled(a, p.date, p.cents);
    }
    if (l.hasCard) a.card = true;
    for (const t of l.txs) newer(a, { date: t.date, name: t.displayName, categoryId: t.categoryId });
    a.docName = l.docNames.find((n) => n.trim());
  }

  const rows: CatalogRow[] = [];
  for (const [store, a] of acc) {
    if (!a.spends) continue;
    const { name, category } = identityOf(store, members(store), rules, cats, a.latest, a.docName);
    const cardOrDocs = a.card || a.docs;
    // The rules that hold whatever Jev says (cash, own money, income, bills, payment requests), then the ambiguous
    // payees: an `iban:` transfer with no card payment, receipt or purchase, or a payee filed under Overig.
    const hard = isExcludedKey(store, category, true);
    const ambiguous = !hard && ((store.startsWith('iban:') && !cardOrDocs) || category?.key === CATEGORY_KEY.other);
    const verdict = verdicts.get(store) ?? null;
    const excluded = hard || (verdict ?? isExcludedKey(store, category, cardOrDocs));
    rows.push({
      key: store, name, categoryKey: category?.key ?? null, cycleCents: a.cycleCents, compareCents: a.compareCents, yearCents: a.yearCents, allCents: a.allCents, allCount: a.allCount, count: a.count, lastDate: a.lastDate,
      sources: SOURCE_ORDER.filter((s) => a.sources.has(s)), excluded, ambiguous, verdict, sample: a.sample, ruleSource: rules.get(store)?.source ?? null,
    });
  }
  return rows;
}

/** Every store with at least one purchase, with this cycle's and the last 12 months' spend; searched and sorted. */
export async function listStores(db: Db, o: { cycle: { start: string; end: string }; sort: StoreSort; query: string; today: string }): Promise<StoreRow[]> {
  const catalog = (await storeCatalog(db, o)).filter((r) => !r.excluded);
  const spellings = new Map<string, string[]>();
  if (o.query.trim()) {
    const { resolve } = await aliasMap(db);
    for (const v of await db.select({ key: storeVariants.aliasKey, name: storeVariants.rawName }).from(storeVariants)) {
      const s = resolve(v.key);
      spellings.set(s, [...(spellings.get(s) ?? []), v.name]);
    }
  }
  const rows: StoreRow[] = catalog.map(({ key, name, categoryKey, cycleCents, yearCents, allCents, allCount, count, lastDate, sources }) => ({ key, name, categoryKey, cycleCents, yearCents, allCents, allCount, count, lastDate, sources }));
  return searchStores(rows, o.query, spellings, o.sort);
}

/**
 * The list's search and sort (listStores; the demo list the same way): a store matches on its name or any of its
 * spellings, accents and case ignored; Uitgaven is the all-time total (then this period's spend), Recent the last purchase,
 * A–Z the name in the locale's order.
 */
export function searchStores(rows: StoreRow[], query: string, spellings: ReadonlyMap<string, string[]>, sort: StoreSort): StoreRow[] {
  const q = fold(query.trim());
  const found = q ? rows.filter((r) => fold(r.name).includes(q) || (spellings.get(r.key) ?? []).some((s) => fold(s).includes(q))) : [...rows];
  const byName = (a: StoreRow, b: StoreRow) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  const cmp: Record<StoreSort, (a: StoreRow, b: StoreRow) => number> = {
    spend: (a, b) => b.allCents - a.allCents || b.cycleCents - a.cycleCents || byName(a, b),
    recent: (a, b) => b.lastDate.localeCompare(a.lastDate) || byName(a, b),
    az: byName,
  };
  return found.sort(cmp[sort]);
}

type Instalment = { due: string; amountCents: number };
const scheduleOf = (json: string | null): Instalment[] => {
  try {
    const s = json ? JSON.parse(json) : [];
    return Array.isArray(s) ? s.filter((i) => typeof i?.due === 'string' && typeof i?.amountCents === 'number') : [];
  } catch {
    return [];
  }
};

/** One store: totals, the 12-month bars, what is still open, every purchase, and what is bought there most. */
export async function storeDetail(db: Db, key: string, o: { cycle: { start: string; end: string }; today: string; period?: { from: string; to: string } | null }): Promise<StoreDetail | null> {
  const { resolve, members, rows: aliasRows } = await aliasMap(db);
  const store = resolve(key);
  const keys = members(store);
  const l = (await buildLedgers(db, store)).get(store);
  const rules = await rulesFor(db, keys);
  if (!l && !rules.size) return null;
  const ledger = l ?? { purchases: [], txs: [], hasCard: false, receiptIds: [], purchaseIds: [], liabilityPurchases: [], docNames: [] };
  const latest = ledger.txs.reduce<StoreLedger['txs'][number] | undefined>((m, t) => (!m || t.date > m.date ? t : m), undefined);
  const { rule, name, category } = identityOf(store, keys, rules, await categoryMap(db), latest && { name: latest.displayName, categoryId: latest.categoryId }, ledger.docNames.find((n) => n.trim()));
  const inPeriod = o.period ? ledger.purchases.filter((p) => within(p, o.period!.from, o.period!.to)) : ledger.purchases;
  const year = yearWindow(o.today);
  const inYear = ledger.purchases.filter((p) => within(p, year.from, year.to));
  const yearCents = sum(inYear);
  const charged = inYear.filter((p) => p.status === 'charged').length;
  const months = lastMonths(o.today).map((month) => ({ month, cents: sum(inYear.filter((p) => monthOf(p.date) === month)) }));

  // Pay-later: what is still to pay for purchases at this store, by the instalment table (else the purchase's
  // remainder, never above the liability's balance), and the next due day.
  const lps = ledger.liabilityPurchases;
  const ls = lps.length ? await db.select({ id: liabilities.id, label: liabilities.label, balance: liabilities.currentBalanceCents }).from(liabilities).where(and(inArray(liabilities.id, [...new Set(lps.map((p) => p.liabilityId))]), eq(liabilities.active, 1))) : [];
  const open = lps.flatMap((p) => {
    const li = ls.find((x) => x.id === p.liabilityId);
    if (!li) return [];
    const schedule = scheduleOf(p.scheduleJson);
    const left = schedule.filter((i) => i.due >= o.today);
    const cents = schedule.length ? left.reduce((a, i) => a + i.amountCents, 0) : Math.min(p.remaining, li.balance);
    return cents > 0 ? [{ label: li.label, cents, dueDate: left[0]?.due ?? p.firstDue ?? null }] : [];
  });

  // Vaak gekocht: receipt and mail lines of this store's purchases (discount lines left out), by name.
  const refs = (kind: 'receipts' | 'purchases') => [...new Set(inPeriod.flatMap((p) => p.docs?.[kind] ?? []))];
  const lines: { name: string; cents: number; printed?: number; canonicalName?: string | null; nameEn?: string | null; nameAr?: string | null }[] = [
    ...(refs('receipts').length ? await db.select({ name: receiptItems.name, cents: paidItemCents, printed: receiptItems.lineTotalCents, canonicalName: products.canonicalName, nameEn: products.nameEn, nameAr: products.nameAr }).from(receiptItems).innerJoin(receipts, eq(receipts.id, receiptItems.receiptId)).leftJoin(products, eq(products.id, receiptItems.productId)).where(inArray(receiptItems.receiptId, refs('receipts'))) : []),
    ...(refs('purchases').length ? await db.select({ name: purchaseItems.name, cents: purchaseItems.lineTotalCents }).from(purchaseItems).where(inArray(purchaseItems.purchaseId, refs('purchases'))) : []),
  ];
  const items = new Map<string, StoreDetail['topItems'][number]>();
  for (const x of lines) {
    const n = x.name.replace(/\s+/g, ' ').trim();
    if (!n || (x.printed ?? x.cents) <= 0) continue; // a free line was still bought; a discount line was not
    const k = fold(n);
    const it = items.get(k) ?? { name: n, count: 0, cents: 0, canonicalName: x.canonicalName ?? null, nameEn: x.nameEn ?? null, nameAr: x.nameAr ?? null };
    it.count++;
    it.cents += x.cents;
    items.set(k, it);
  }
  const topItems = [...items.values()].sort((a, b) => b.count - a.count || b.cents - a.cents || a.name.localeCompare(b.name)).slice(0, 5);

  const nameBy = rule && rule.source !== 'manual' ? await getSetting<string>(db, nameBySettingKey(store)) : null;
  const nameSource: StoreDetail['nameSource'] = rule?.source === 'manual' ? 'manual' : nameBy === 'ai' ? 'ai' : nameBy === 'tiebreak' ? 'derived' : rule?.source === 'llm' ? 'llm' : 'derived';
  return {
    key: store, name, nameSource, categoryKey: category?.key ?? null,
    aliases: aliasRows.filter((a) => a.merchantKey === store).map((a) => ({ key: a.aliasKey, source: a.source, confidence: a.confidence })),
    cycleCents: sum(ledger.purchases.filter((p) => within(p, o.cycle.start, o.cycle.end))), yearCents, avgCents: charged ? Math.round(yearCents / charged) : 0,
    months, open, purchases: inPeriod, periodCents: sum(inPeriod), topItems,
  };
}
