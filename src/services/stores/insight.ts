import { and, gt, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { paidItemCents } from '@/data/repos/paid';
import { purchaseItems, purchases, receiptItems, receipts } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { modelReady } from '@/integrations/model';
import { generate, system as systemMessage, textOf, user as userMessage } from '@/integrations/model';
import { countSentences } from '@/integrations/llm/narration';
import { buildStoreInsightMessages, STORE_INSIGHT_MAX_CHARS, STORE_INSIGHT_VERSION, type StoreInsightInput } from '@/integrations/llm/prompts/storeInsight';
import { validateNumbers } from '@/integrations/llm/validateNumbers';
import { log } from '@/lib/log';
import { maySendName, transferNamedKeys } from './identity';
import { NAME_WITHHELD } from './storeQuestions';
import type { Lang } from '@/state/session';
import { aliasMap, buildLedgers } from './purchases';
import { storeDetail } from './queries';

// Winkels (stores spec §2.5.3): the store detail's insight line. The owner's model gets the store's aggregates
// only — this period, its own monthly average over 12 months, and this period's spend per item kind (never the
// lines, descriptions or IBANs) — and writes one sentence in the app's language. A sentence quoting an amount the
// input lacks, a second sentence or a long line is dropped. Kept per store, period, language and data (settings),
// like the period narration; no model → no line.

export type StoreInsightLlm = (system: string, user: string) => Promise<string>;
const TOP_KINDS = 3;
const hashOf = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

/** The model's input for one store and period (a possibly private name withheld); null for an unknown store. */
export async function storeInsightInput(db: Db, key: string, o: { cycle: { start: string; end: string }; today: string }): Promise<StoreInsightInput | null> {
  const d = await storeDetail(db, key, o);
  if (!d || !d.purchases.length) return null;
  // A transfer payee's name (an `iban:` key, or a `name:` key from a "Naam:" line) goes out only with a legal form.
  const name = maySendName(d.key, d.name, await transferNamedKeys(db)) ? d.name : NAME_WITHHELD;
  const { resolve } = await aliasMap(db);
  const ledger = (await buildLedgers(db, resolve(key))).get(d.key);
  const kinds = new Map<string, number>();
  const add = (rows: { kind: string | null; cents: number }[]) => { for (const r of rows) if (r.kind && Number(r.cents) > 0) kinds.set(r.kind, (kinds.get(r.kind) ?? 0) + Number(r.cents)); };
  const inCycle = <T extends typeof receipts.purchasedAt | typeof purchases.purchasedAt>(c: T) => and(gte(sql`substr(${c}, 1, 10)`, o.cycle.start), lte(sql`substr(${c}, 1, 10)`, o.cycle.end));
  if (ledger?.receiptIds.length) {
    add(await db.select({ kind: receiptItems.itemKind, cents: sql<number>`sum(${paidItemCents})` }).from(receiptItems).innerJoin(receipts, sql`${receipts.id} = ${receiptItems.receiptId}`)
      .where(and(inArray(receiptItems.receiptId, [...new Set(ledger.receiptIds)]), gt(receiptItems.lineTotalCents, 0), inCycle(receipts.purchasedAt))).groupBy(receiptItems.itemKind));
  }
  if (ledger?.purchaseIds.length) {
    add(await db.select({ kind: purchaseItems.itemKind, cents: sql<number>`sum(${purchaseItems.lineTotalCents})` }).from(purchaseItems).innerJoin(purchases, sql`${purchases.id} = ${purchaseItems.purchaseId}`)
      .where(and(inArray(purchaseItems.purchaseId, [...new Set(ledger.purchaseIds)]), gt(purchaseItems.lineTotalCents, 0), inCycle(purchases.purchasedAt))).groupBy(purchaseItems.itemKind));
  }
  const average = Math.round(d.yearCents / 12);
  return {
    store: name, cycle_start: o.cycle.start, cycle_end: o.cycle.end,
    this_period_cents: d.cycleCents, monthly_average_cents: average, difference_cents: d.cycleCents - average,
    item_kinds_this_period: [...kinds].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP_KINDS).map(([kind, cents]) => ({ kind, cents })),
  };
}

/** The line, or null (no model, nothing to say, or the model's sentence failed the checks). */
export async function storeInsight(db: Db, key: string, lang: Lang, o: { cycle: { start: string; end: string }; today: string }, llm?: StoreInsightLlm): Promise<string | null> {
  if (!llm && !(await modelReady(db, 'storeInsight'))) return null;
  const input = await storeInsightInput(db, key, o);
  if (!input) return null;
  const { resolve } = await aliasMap(db);
  const cacheKey = `storeInsight:${resolve(key)}:${o.cycle.start}:${lang}`;
  const hash = hashOf(JSON.stringify(input));
  const cached = await getSetting<{ hash: string; prose: string | null }>(db, cacheKey);
  if (cached?.hash === hash) return cached.prose;
  const [system, user] = buildStoreInsightMessages(input, lang).map(textOf);
  const call: StoreInsightLlm = llm ?? (async (sys, usr) => (await generate(db, { task: 'storeInsight', promptVersion: STORE_INSIGHT_VERSION, messages: [systemMessage(sys), userMessage(usr)], output: 'text', maxTokens: 120 })).text);
  let prose: string | null = null;
  try {
    const text = (await call(system, user)).trim();
    if (text && text.length <= STORE_INSIGHT_MAX_CHARS && countSentences(text) === 1 && validateNumbers(text, input)) prose = text;
    else log.warn('storeInsight: discarded (unknown amount, more than one sentence or too long)');
  } catch (e) {
    // Offline or a refused key: no line now, asked again next time.
    log.info('storeInsight: no model line', String(e).slice(0, 80));
    return null;
  }
  await setSetting(db, cacheKey, { hash, prose });
  return prose;
}
