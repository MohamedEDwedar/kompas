import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { ownPurchases, relinkSharedPurchases } from '@/data/repos/purchases';
import type { Db } from '@/data/db';
import { accounts, categories, purchases, receipts, transactions } from '@/data/schema';
import { getRules } from '@/data/repos/rules';
import { fileByDefault, filedByDefault, listUnfinished } from '@/data/repos/transactions';
import { merchantKey, displayNameFrom, rawName, type MerchantInput } from '@/normalise/merchant';
import { recordVariants, type VariantSeen } from '@/data/repos/stores';
import { categoriseMerchants } from '@/integrations/llm/tasks/categorise';
import { log } from '@/lib/log';
import { chunks } from '@/lib/chunk';
import { getClock } from '@/lib/clock';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { detectRecurringCandidates } from './steps/detectRecurring';
import { fileRefunds } from './steps/fileRefunds';
import { HORIZON_DAYS, rematchReceipts } from './steps/rematchReceipts';
import { matchWishes } from './steps/matchWishes';
import { classifyPending } from '@/integrations/receipts/classify';
import { updateLiabilitiesFromInstalments } from '@/data/repos/liabilities';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';

// Batch size for one categorise request (the prompt grows with every merchant).
const LLM_BATCH = 50;
const parts = chunks; // ids per `IN (…)` statement: far below SQLite's variable limit

// The spelling a bank row gives its store: the counterparty's name for an `iban:` key, else the name the key was
// built from (the card line's shop, the SEPA "Naam:"), else the counterparty or the description's start.
function bankSpelling(key: string, i: MerchantInput): string {
  const raw = rawName(i);
  const named = raw && raw !== 'atm' ? raw : null;
  const first = key.startsWith('iban:') ? i.counterpartyName ?? named : named ?? i.counterpartyName;
  return (first ?? i.descriptionRaw.slice(0, 40)).replace(/\s+/g, ' ').trim();
}

// After new rows land (a CAMT import now, Phase 5's SyncOrchestrator step 4 later): (1) merchant key and
// display name from the normaliser, own transfers and ATM withdrawals by fixed rule; (2) merchant rules;
// (3) the LLM for what is left, in batches; (4) recurring detection; (5) receipts waiting for their bank row; (6) receipt items the LLM
// could not classify before; (7) buy-now-pay-later instalments (pay-later providers) update their liability. Never throws for an unreachable or unconfigured LLM — rows an unreachable one
// leaves stay uncategorised for the next run; with no AI at all they go under Overig for review. `skippedLlm` says why.
export async function postProcessNew(db: Db, newIds: number[], opts: { fetchImpl?: typeof fetch; fullRematch?: boolean } = {}): Promise<{ ruled: number; llm: number; review: number; skippedLlm: string | null; candidates: number; receiptsLinked: number; wishesBought: number; wishesAsked: number; listsChecked: number; liabilities: { created: number; payments: number } }> {
  const out = { ruled: 0, llm: 0, review: 0, skippedLlm: null as string | null, candidates: 0, receiptsLinked: 0, wishesBought: 0, wishesAsked: 0, listsChecked: 0, liabilities: { created: 0, payments: 0 } };
  // The new rows plus any an earlier run left open (the AI was unreachable, the app died after the insert, a reset reopened
  // the shops): otherwise they would stay out of every spend figure until an import.
  const ids = [...new Set([...newIds, ...(await listUnfinished(db))])];
  // The money of a refund whose mail is known; also without new rows, because the mail can come after the money.
  const refunds = async () => {
    try {
      out.ruled += await fileRefunds(db);
    } catch (e) {
      log.error('fileRefunds failed', String(e));
    }
  };
  if (!ids.length) { await refunds(); return out; }
  const ownIbans = (await db.select({ iban: accounts.iban }).from(accounts)).map((a) => a.iban).filter((i): i is string => !!i);
  const catId = new Map((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const rows: (typeof transactions.$inferSelect)[] = [];
  for (const p of parts(ids)) rows.push(...(await db.select().from(transactions).where(and(inArray(transactions.id, p), or(isNull(transactions.categoryId), filedByDefault)))));
  // A row filed under Overig by default (no rule, no AI last time) is open again: a rule or a model may file it now.
  const refiled = new Set(rows.filter((r) => r.categoryId != null).map((r) => r.id));
  for (const p of parts([...refiled])) await db.update(transactions).set({ categoryId: null, needsReview: 0 }).where(inArray(transactions.id, p));

  // (1) identity, plus the two categories no rule or model needs to decide. A row an announced purchase already
  // named (Phase 6c: a Mollie debit is the shop's) keeps that name and key.
  const named = new Set<number | null>();
  for (const p of parts(rows.map((r) => r.id))) for (const x of await db.select({ id: purchases.transactionId }).from(purchases).where(and(ownPurchases, inArray(purchases.transactionId, p)))) named.add(x.id);
  // An order receipt linked to a payment service's row (Mollie, Adyen...) renamed it to the shop (rematchReceipts): that name stays.
  for (const p of parts(rows.map((r) => r.id))) for (const x of await db.select({ id: receipts.transactionId }).from(receipts).where(and(eq(receipts.source, 'mail'), inArray(receipts.transactionId, p)))) named.add(x.id);
  // Performance B: the writes go in one statement or per merchant, not per row (a 478-row import paid ~1 900 statements).
  // Display names differ on nearly every row, so the identities go as one JSON parameter (UPDATE … FROM, SQLite ≥ 3.33).
  const ident: [number, string, string][] = [];
  const spellings: VariantSeen[] = [];
  const fixedIds = new Map<number, number[]>();
  const open: { id: number; key: string }[] = [];
  for (const r of rows) {
    const input = { counterpartyIban: r.counterpartyIban, counterpartyName: r.counterpartyName, descriptionRaw: r.descriptionRaw, ownIbans };
    // A linked row without a key was never named (an order took it before this step did).
    if (named.has(r.id) && r.merchantKey) { open.push({ id: r.id, key: r.merchantKey }); continue; }
    const key = merchantKey(input);
    ident.push([r.id, key, displayNameFrom(input)]);
    // Winkels: the bank's own spelling of the store, kept for the store's Names list and Jev's best name. It
    // stays on the phone; an `iban:` payee's name is only ever sent when it carries a legal form.
    if (key !== 'transfer:own' && key !== 'atm' && !refiled.has(r.id)) spellings.push({ aliasKey: key, rawName: bankSpelling(key, input), source: 'bank', firstSeen: r.bookingDate, lastSeen: r.bookingDate, count: 1 });
    const fixed = key === 'transfer:own' ? catId.get(CATEGORY_KEY.transfer) : key === 'atm' ? catId.get(CATEGORY_KEY.cash) : undefined;
    if (fixed != null) { (fixedIds.get(fixed) ?? fixedIds.set(fixed, []).get(fixed)!).push(r.id); out.ruled++; }
    else open.push({ id: r.id, key });
  }
  if (ident.length) await db.run(sql`UPDATE transactions SET merchant_key = json_extract(j.value, '$[1]'), display_name = json_extract(j.value, '$[2]')
    FROM json_each(${JSON.stringify(ident)}) j WHERE transactions.id = json_extract(j.value, '$[0]')`);
  await recordVariants(db, spellings);
  for (const [categoryId, fids] of fixedIds) for (const p of parts(fids)) await db.update(transactions).set({ categoryId, categorySource: 'rule', promptVersion: null }).where(inArray(transactions.id, p));

  // (2) merchant rules (seed, earlier LLM answers, the owner's own edits): one write per merchant.
  const rules = await getRules(db, [...new Set(open.map((o) => o.key))]);
  const left: string[] = [];
  const byKey = new Map<string, number[]>();
  for (const o of open) {
    if (!rules.has(o.key)) { left.push(o.key); continue; }
    (byKey.get(o.key) ?? byKey.set(o.key, []).get(o.key)!).push(o.id);
    out.ruled++;
  }
  for (const [key, kids] of byKey) {
    const rule = rules.get(key)!;
    for (const p of parts(kids)) await db.update(transactions).set({ categoryId: rule.categoryId, categorySource: 'rule', promptVersion: null, displayName: rule.displayName, subcategoryId: rule.subcategoryId }).where(inArray(transactions.id, p));
  }

  // (3) the LLM, per distinct merchant.
  const keys = [...new Set(left)];
  for (let i = 0; i < keys.length; i += LLM_BATCH) {
    const batch = keys.slice(i, i + LLM_BATCH);
    const r = await categoriseMerchants(db, batch, opts);
    if (r.skipped) {
      out.skippedLlm = r.skipped;
      log.warn('categorise skipped', { reason: r.skipped, merchants: keys.length - i });
      // No AI at all (no TypeSafe key, no model): the rows no rule filed go under Overig with the "?" marker, so
      // they show in Overig and in the review flow (stores spec §2.1). An unreachable AI leaves them open instead.
      if (r.skipped === 'not-configured') {
        const rest = new Set(keys.slice(i));
        await fileByDefault(db, open.filter((o) => rest.has(o.key)).map((o) => o.id));
      }
      break;
    }
    out.llm += batch.length;
    out.review += r.needsReview;
  }

  // (4) recurring detection over all transactions (Phase 2): new candidates for Plan → Te bevestigen. A
  // failing step never blocks the rest of the import.
  try {
    out.candidates = (await detectRecurringCandidates(db, getClock()(), ids, opts)).inserted;
  } catch (e) {
    log.error('detectRecurring failed', String(e));
  }
  // (5) Phase 4: a receipt scanned before its debit arrived is matched now.
  // A bank connected after the mailbox brings half a year of rows: their orders may be older than the usual reach.
  try {
    const now = getClock()();
    const reach = addDays(amsterdamDay(now), -HORIZON_DAYS);
    const fresh = new Set(newIds);
    out.receiptsLinked = (await rematchReceipts(db, now, { full: opts.fullRematch || rows.some((r) => fresh.has(r.id) && r.bookingDate < reach) })).linked;
  } catch (e) {
    log.error('rematchReceipts failed', String(e));
  }
  // After (5): a receipt may have given a payment service's row the shop's key, which the purchase was made with.
  try {
    await relinkSharedPurchases(db);
  } catch (e) {
    log.error('relinkSharedPurchases failed', String(e));
  }
  // Phase 6b: a debit that pays a parked wish closes it (§15.5).
  try {
    out.wishesBought = await matchWishes(db, ids, getClock()(), { ...opts, onAsked: () => { out.wishesAsked++; } });
  } catch (e) {
    log.error('matchWishes failed', String(e));
  }
  try {
    const { receiptIds } = await classifyPending(db, opts);
    // Shopping lists: the lines classifyPending just gave products tick their list items off (empty in a steady state).
    out.listsChecked = await checkListsFromReceipts(db, receiptIds, getClock()());
  } catch (e) {
    log.error('classifyPending or list check failed', String(e));
  }
  try {
    out.liabilities = await updateLiabilitiesFromInstalments(db, ids, getClock()());
  } catch (e) {
    log.error('updateLiabilities failed', String(e));
  }
  await refunds(); // after (5), which ties an order to its debit
  return out;
}
