import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { accounts, categories, purchases, transactions } from '@/data/schema';
import { getRules } from '@/data/repos/rules';
import { fileByDefault, filedByDefault, setCategory } from '@/data/repos/transactions';
import { merchantKey, displayNameFrom, rawName, type MerchantInput } from '@/normalise/merchant';
import { recordVariant } from '@/data/repos/stores';
import { categoriseMerchants } from '@/integrations/llm/tasks/categorise';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';
import { detectRecurringCandidates } from './steps/detectRecurring';
import { rematchReceipts } from './steps/rematchReceipts';
import { matchWishes } from './steps/matchWishes';
import { classifyPending } from '@/integrations/receipts/classify';
import { updateLiabilitiesFromInstalments } from '@/data/repos/liabilities';
import { rematchPurchases } from '@/integrations/mail/match';

// Batch size for one categorise request (the prompt grows with every merchant).
const LLM_BATCH = 50;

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
// could not classify before; (7) buy-now-pay-later instalments (Klarna, Riverty…) update their liability. Never throws for an unreachable or unconfigured LLM — rows an unreachable one
// leaves stay uncategorised for the next run; with no AI at all they go under Overig for review. `skippedLlm` says why.
export async function postProcessNew(db: Db, ids: number[], opts: { fetchImpl?: typeof fetch } = {}): Promise<{ ruled: number; llm: number; review: number; skippedLlm: string | null; candidates: number; receiptsLinked: number; wishesBought: number; purchasesMatched: number; liabilities: { created: number; payments: number } }> {
  const out = { ruled: 0, llm: 0, review: 0, skippedLlm: null as string | null, candidates: 0, receiptsLinked: 0, wishesBought: 0, purchasesMatched: 0, liabilities: { created: 0, payments: 0 } };
  if (!ids.length) return out;
  const ownIbans = (await db.select({ iban: accounts.iban }).from(accounts)).map((a) => a.iban).filter((i): i is string => !!i);
  const catId = new Map((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const rows = await db.select().from(transactions).where(and(inArray(transactions.id, ids), or(isNull(transactions.categoryId), filedByDefault)));
  // A row filed under Overig by default (no rule, no AI last time) is open again: a rule or a model may file it now.
  const refiled = new Set(rows.filter((r) => r.categoryId != null).map((r) => r.id));
  if (refiled.size) await db.update(transactions).set({ categoryId: null, needsReview: 0 }).where(inArray(transactions.id, [...refiled]));

  // (1) identity, plus the two categories no rule or model needs to decide. A row an announced purchase already
  // named (Phase 6c: a Mollie debit is the shop's) keeps that name and key.
  const named = new Set((await db.select({ id: purchases.transactionId }).from(purchases).where(inArray(purchases.transactionId, rows.map((r) => r.id)))).map((p) => p.id));
  const open: { id: number; key: string }[] = [];
  for (const r of rows) {
    const input = { counterpartyIban: r.counterpartyIban, counterpartyName: r.counterpartyName, descriptionRaw: r.descriptionRaw, ownIbans };
    if (named.has(r.id)) {
      open.push({ id: r.id, key: r.merchantKey });
      continue;
    }
    const key = merchantKey(input);
    await db.update(transactions).set({ merchantKey: key, displayName: displayNameFrom(input) }).where(eq(transactions.id, r.id));
    // Winkels: the bank's own spelling of the store, kept for the store's Names list and Jev's best name. It
    // stays on the phone; an `iban:` payee's name is only ever sent when it carries a legal form.
    if (key !== 'transfer:own' && key !== 'atm' && !refiled.has(r.id)) await recordVariant(db, key, bankSpelling(key, input), 'bank', r.bookingDate);
    const fixed = key === 'transfer:own' ? catId.get('overboeking') : key === 'atm' ? catId.get('contant') : undefined;
    if (fixed != null) {
      await setCategory(db, r.id, fixed, 'rule');
      out.ruled++;
    } else open.push({ id: r.id, key });
  }

  // (2) merchant rules (seed, earlier LLM answers, the owner's own edits).
  const rules = await getRules(db, [...new Set(open.map((o) => o.key))]);
  const left: string[] = [];
  for (const o of open) {
    const rule = rules.get(o.key);
    if (!rule) { left.push(o.key); continue; }
    await setCategory(db, o.id, rule.categoryId, 'rule');
    await db.update(transactions).set({ displayName: rule.displayName, subcategoryId: rule.subcategoryId }).where(eq(transactions.id, o.id));
    out.ruled++;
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
  try {
    out.receiptsLinked = (await rematchReceipts(db, getClock()())).linked;
  } catch (e) {
    log.error('rematchReceipts failed', String(e));
  }
  // Phase 6b: a debit that pays a parked wish closes it (§15.5).
  try {
    out.wishesBought = await matchWishes(db, ids, getClock()(), opts);
  } catch (e) {
    log.error('matchWishes failed', String(e));
  }
  // Phase 6c: a debit that pays an announced purchase merges with it (a Mollie row takes the shop's name).
  try {
    out.purchasesMatched = (await rematchPurchases(db, ids, { classifierFetch: opts.fetchImpl })).matched;
  } catch (e) {
    log.error('rematchPurchases failed', String(e));
  }
  try {
    await classifyPending(db, opts);
  } catch (e) {
    log.error('classifyPending failed', String(e));
  }
  try {
    out.liabilities = await updateLiabilitiesFromInstalments(db, ids, getClock()());
  } catch (e) {
    log.error('updateLiabilities failed', String(e));
  }
  return out;
}
