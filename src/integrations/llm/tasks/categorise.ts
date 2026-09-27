import { and, inArray, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, transactions } from '@/data/schema';
import { upsertRule } from '@/data/repos/rules';
import { setCategory, setNeedsReview } from '@/data/repos/transactions';
import { stripPii } from '@/normalise/merchant';
import { log } from '@/lib/log';
import { complete, LlmError } from '../openaiCompatible';
import { buildCategoriseMessages, CategoriseSchema, CATEGORIES, EXAMPLES, keyForCategoryName, PROMPT_VERSION, type CategoriseRow } from '../prompts/categorise.v1';

// Confidence bands (phone spec §10.2): below REVIEW nothing is stored and the rows ask the owner; between
// REVIEW and SURE the rule is kept but the rows still show the "?" chip once.
const REVIEW = 0.7;
const SURE = 0.85;
const SKIP: LlmError['code'][] = ['not-configured', 'network', 'auth', 'rate-limit'];

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

// Classifies merchant keys with the owner's LLM and caches each confident answer as an `llm` rule. Data
// minimisation (§4.2): the model sees the key, ≤ 2 PII-stripped samples, the typical amount and a count —
// and never an IBAN: a key built from a counterparty IBAN goes out under an opaque `ref:<n>` alias.
export async function categoriseMerchants(db: Db, merchantKeys: string[], opts: { fetchImpl?: typeof fetch } = {}): Promise<{ rulesCreated: number; needsReview: number; skipped: 'not-configured' | 'network' | null }> {
  const keys = [...new Set(merchantKeys)];
  if (!keys.length) return { rulesCreated: 0, needsReview: 0, skipped: null };
  const rows = await db.select({ id: transactions.id, merchantKey: transactions.merchantKey, descriptionRaw: transactions.descriptionRaw, amountCents: transactions.amountCents, categoryId: transactions.categoryId }).from(transactions).where(inArray(transactions.merchantKey, keys));
  const alias = new Map(keys.map((k, i) => [k.startsWith('iban:') ? `ref:${i + 1}` : k, k]));
  const outKey = new Map([...alias].map(([a, k]) => [k, a]));
  const merchants = keys.map((k) => {
    const mine = rows.filter((r) => r.merchantKey === k);
    const samples = [...new Set(mine.map((r) => stripPii(r.descriptionRaw).slice(0, 120)))].slice(0, 2);
    return { merchant_key: outKey.get(k)!, samples, typical_amount_cents: median(mine.map((r) => Math.abs(r.amountCents))), count: mine.length };
  });

  let answer: CategoriseRow[];
  try {
    const res = await complete(db, 'categorise', buildCategoriseMessages({ categories: CATEGORIES, merchants, examples: EXAMPLES }), { json: true, schema: CategoriseSchema, promptVersion: PROMPT_VERSION, maxTokens: 60 * keys.length + 200, fetchImpl: opts.fetchImpl });
    answer = res.data;
  } catch (e) {
    if (e instanceof LlmError && SKIP.includes(e.code)) {
      // Rows stay uncategorised for the next run; a bad key or a rate limit is the same "try later" here.
      return { rulesCreated: 0, needsReview: 0, skipped: e.code === 'not-configured' ? 'not-configured' : 'network' };
    }
    // Invalid output twice (the adapter already retried once): every row asks the owner.
    log.warn('categorise gave up', { code: e instanceof LlmError ? e.code : String(e) });
    const open = rows.filter((r) => r.categoryId == null).map((r) => r.id);
    await setNeedsReview(db, open, true);
    return { rulesCreated: 0, needsReview: keys.length, skipped: null };
  }

  const cats = await db.select({ id: categories.id, key: categories.key, kind: categories.kind }).from(categories);
  let rulesCreated = 0;
  let needsReview = 0;
  for (const a of answer) {
    const key = alias.get(a.merchant_key);
    if (!key) continue; // a key the model invented
    const mine = rows.filter((r) => r.merchantKey === key && r.categoryId == null).map((r) => r.id);
    const catKey = a.category === 'unknown' ? null : keyForCategoryName(a.category);
    const cat = catKey ? cats.find((c) => c.key === catKey) : undefined;
    // §27.2 post-rule: a recurring direct debit on a variable category is usually a fixed cost in disguise.
    const incasso = merchants.find((m) => m.merchant_key === a.merchant_key)?.samples.some((s) => /SEPA Incasso/i.test(s));
    const confidence = cat && cat.kind === 'variable' && incasso ? a.confidence - 0.2 : a.confidence;
    if (!cat || confidence < REVIEW) {
      await setNeedsReview(db, mine, true);
      needsReview++;
      continue;
    }
    await upsertRule(db, { merchantKey: key, displayName: a.display_name, categoryId: cat.id, confidence, source: 'llm', promptVersion: PROMPT_VERSION });
    for (const id of mine) await setCategory(db, id, cat.id, 'llm', PROMPT_VERSION);
    if (mine.length) await db.update(transactions).set({ displayName: a.display_name }).where(and(inArray(transactions.id, mine), isNull(transactions.commitmentId)));
    rulesCreated++;
    if (confidence < SURE) {
      await setNeedsReview(db, mine, true);
      needsReview++;
    }
  }
  return { rulesCreated, needsReview, skipped: null };
}
