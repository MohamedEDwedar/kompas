import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, merchantRules, subcategories, transactions } from '@/data/schema';
import { upsertRule } from '@/data/repos/rules';
import { payLaterAnswer, raisePayLaterQuestion, rememberPayLaterProvider } from '@/data/repos/payLater';
import { setSetting } from '@/data/repos/settings';
import { setCategory, setNeedsReview } from '@/data/repos/transactions';
import { descriptionSamples, withheldName } from '@/integrations/ai/samples';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';
import { engineFor, jevKey, modelReady } from '@/integrations/ai/route';
import { BAND_ACT, BAND_CHECK, CATEGORISE_JEV_VERSION, categoryQuestion, creditQuestion, NAME_WITHHELD, PAYLATER_JEV_VERSION, PROVIDER_LABEL, providerQuestion, SUBCATEGORY_JEV_VERSION, SUBCATEGORY_OPTIONS, subcategoryQuestion, type CreditProvider, type Direction } from '@/integrations/ai/classifyQuestions';
import { systemOne, TypeSafeAuthError, type Answer, type Question } from '@/integrations/typesafe/client';
import { generate, ModelError } from '@/integrations/model';
import { buildCategoriseMessages, CategoriseSchema, CATEGORIES, EXAMPLES, keyForCategoryName, PROMPT_VERSION, type CategoriseRow } from '../prompts/categorise.v1';

export interface CategoriseResult { rulesCreated: number; needsReview: number; skipped: 'not-configured' | 'network' | null }

/**
 * Task 4b: merchant categories go to TypeSafe Jev when a key is set (engineFor), else to the owner's model, else
 * nowhere (the rows wait, `not-configured`). Every answer kept becomes an `llm` merchant rule.
 */
export async function categoriseMerchants(db: Db, merchantKeys: string[], opts: { fetchImpl?: typeof fetch } = {}): Promise<CategoriseResult> {
  const keys = [...new Set(merchantKeys)];
  if (!keys.length) return { rulesCreated: 0, needsReview: 0, skipped: null };
  const engine = await engineFor(db, 'categorise');
  if (engine === 'rules') return { rulesCreated: 0, needsReview: 0, skipped: 'not-configured' };
  return engine === 'jev' ? categoriseWithJev(db, keys, opts) : categoriseWithModel(db, keys, opts);
}

type ChoiceAnswer = Extract<Answer, { type: 'choice' }>;
type NoulAnswer = Extract<Answer, { type: 'noul' }>;
// The pay-later state keeps the latest few payments: enough to see instalments, not a statement.
const PAYMENTS_SHOWN = 6;
const eur = (cents: number) => Math.round(cents) / 100;
/**
 * Two fan-out requests per batch (docs/typesafe.md): the category Choice per merchant over its money direction's
 * categories, with the display name as the only state; and for debits, the pay-later Noul and provider Choice over
 * the name, two PII-stripped descriptions and the latest amounts and dates. Pay-later at ≥ 0.80 wins (openstaand,
 * named for the provider); at 0.50–0.80 the owner is asked in the Inbox (Task 8b, repos/payLater.ts) and the rows
 * take the category answer meanwhile, marked for review; an owner's No stops pay-later for the key for good. Then
 * the category bands. Below 0.50 the model prompt decides when set up, else the owner. A failed call goes to the
 * model when set up, else leaves every row for the next run; a refused key is also marked so later runs skip Jev.
 */
async function categoriseWithJev(db: Db, keys: string[], opts: { fetchImpl?: typeof fetch }): Promise<CategoriseResult> {
  const key = await jevKey(db);
  if (!key) return { rulesCreated: 0, needsReview: 0, skipped: 'not-configured' };
  const rows = await db
    .select({ id: transactions.id, merchantKey: transactions.merchantKey, descriptionRaw: transactions.descriptionRaw, amountCents: transactions.amountCents, categoryId: transactions.categoryId, displayName: transactions.displayName, date: transactions.bookingDate })
    .from(transactions)
    .where(inArray(transactions.merchantKey, keys));
  const merchants = keys.map((k, i) => {
    const mine = rows.filter((r) => r.merchantKey === k);
    const out = mine.filter((r) => r.amountCents < 0).length;
    const direction: Direction = out >= mine.length - out ? 'out' : 'in';
    // The display name the normaliser gave the rows; a bare IBAN key has none to send.
    const name = mine.find((r) => r.displayName?.trim())?.displayName?.trim() ?? (k.startsWith('name:') ? k.slice(5) : null);
    const samples = descriptionSamples(k, mine);
    const latest = [...mine].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, PAYMENTS_SHOWN);
    // What Jev may see as the payee: an `iban:` key's name only when it is clearly a business's.
    const payee = k.startsWith('iban:') && (!name || withheldName(k, name)) ? NAME_WITHHELD : name;
    return { key: k, id: `m${i}`, name, payee, direction, mine, samples, payments: latest.map((r) => ({ date: r.date, amount: eur(r.amountCents) })) };
  });
  const named = merchants.filter((m) => m.name);
  const debits = named.filter((m) => m.direction === 'out');
  const withheld = (m: (typeof merchants)[number]) => m.payee === NAME_WITHHELD;
  const catQuestions: Record<string, Question> = Object.fromEntries(named.map((m) => [m.id, categoryQuestion(m.id, m.direction, withheld(m))]));
  const catState = (m: (typeof merchants)[number]) => (withheld(m) ? { payee: m.payee, descriptions: m.samples } : m.name!);
  const creditQuestions: Record<string, Question> = Object.fromEntries(debits.flatMap((m) => [[`${m.id}_credit`, creditQuestion(m.id)], [`${m.id}_provider`, providerQuestion(m.id)]]));
  let cat: Record<string, Answer> = {};
  let credit: Record<string, Answer> = {};
  try {
    [cat, credit] = await Promise.all([
      named.length ? systemOne(db, key, { state: Object.fromEntries(named.map((m) => [m.id, catState(m)])), questions: catQuestions }, opts.fetchImpl, { task: 'categorise', promptVersion: CATEGORISE_JEV_VERSION }) : {},
      debits.length ? systemOne(db, key, { state: Object.fromEntries(debits.map((m) => [m.id, { payee: m.payee, descriptions: m.samples, payments: m.payments }])), questions: creditQuestions }, opts.fetchImpl, { task: 'categorise', promptVersion: PAYLATER_JEV_VERSION }) : {},
    ]);
  } catch (e) {
    // A refused key is marked so the next run routes to the model; any failure (refused, network, timeout, 5xx,
    // 422, 429) hands this batch to the model when one is set up, else every row waits for the next run.
    if (e instanceof TypeSafeAuthError) await setSetting(db, 'mailTriage.keyRefused', true);
    log.warn('categorise: jev failed', String(e).slice(0, 120));
    if (await modelReady(db, 'categorise')) return categoriseWithModel(db, keys, opts);
    return { rulesCreated: 0, needsReview: 0, skipped: 'network' };
  }

  const cats = await db.select({ id: categories.id, key: categories.key, kind: categories.kind }).from(categories);
  const out: CategoriseResult = { rulesCreated: 0, needsReview: 0, skipped: null };
  const apply = async (m: (typeof merchants)[number], categoryId: number, displayName: string, confidence: number, promptVersion: string) => {
    const open = m.mine.filter((r) => r.categoryId == null).map((r) => r.id);
    await upsertRule(db, { merchantKey: m.key, displayName, categoryId, confidence, source: 'llm', promptVersion });
    for (const id of open) await setCategory(db, id, categoryId, 'llm', promptVersion);
    if (open.length) await db.update(transactions).set({ displayName }).where(and(inArray(transactions.id, open), isNull(transactions.commitmentId)));
    out.rulesCreated++;
    if (confidence < BAND_ACT) {
      await setNeedsReview(db, open, true);
      out.needsReview++;
    }
  };
  const openstaand = cats.find((c) => c.key === 'openstaand');
  const low: typeof merchants = [];
  const filed: { m: (typeof merchants)[number]; category: string }[] = []; // M7: merchants whose category has subcategories
  for (const m of merchants) {
    const c = cat[m.id] as ChoiceAnswer | undefined;
    const yes = (credit[`${m.id}_credit`] as NoulAnswer | undefined)?.noul ?? 0;
    const provider = ((credit[`${m.id}_provider`] as ChoiceAnswer | undefined)?.choice ?? 'none') as CreditProvider;
    // Pay-later: the Noul, or the category Choice itself picking openstaand. The label names the liability. The
    // owner's No (Task 8b) rules it out for good.
    const guess = yes >= BAND_CHECK ? { confidence: yes, version: PAYLATER_JEV_VERSION } : c?.choice === 'openstaand' && c.confidence >= BAND_CHECK ? { confidence: c.confidence, version: CATEGORISE_JEV_VERSION } : null;
    const pay = guess && openstaand && (await payLaterAnswer(db, m.key)) !== 'no' ? guess : null;
    const label = PROVIDER_LABEL[provider] ?? m.name!;
    if (pay && PROVIDER_LABEL[provider]) await rememberPayLaterProvider(db, m.key, provider);
    if (pay && pay.confidence >= BAND_ACT) {
      await apply(m, openstaand!.id, label, pay.confidence, pay.version);
      continue;
    }
    // Check band: ask the owner; the category answer (below) files the rows meanwhile, and they show the "?" chip.
    if (pay) {
      await raisePayLaterQuestion(db, { merchantKey: m.key, payee: m.name!, label }, getClock()());
      await setNeedsReview(db, m.mine.filter((r) => r.categoryId == null).map((r) => r.id), true);
    }
    const hit = c && c.choice !== 'unknown' && c.choice !== 'openstaand' ? cats.find((x) => x.key === c.choice) : undefined;
    // §27.2 post-rule, as for the model: a direct debit on a variable category is usually a fixed cost in disguise.
    const incasso = m.samples.some((s) => /SEPA Incasso/i.test(s));
    const confidence = hit && c ? (hit.kind === 'variable' && incasso ? c.confidence - 0.2 : c.confidence) : 0;
    if (!hit || confidence < BAND_CHECK) {
      low.push(m);
      continue;
    }
    await apply(m, hit.id, m.name!, confidence, CATEGORISE_JEV_VERSION);
    if (SUBCATEGORY_OPTIONS[hit.key]) filed.push({ m, category: hit.key });
  }
  if (filed.length) await subcategoriesWithJev(db, key, filed.map(({ m, category }) => ({ key: m.key, id: m.id, state: catState(m), withheld: withheld(m), category, rows: m.mine.map((r) => r.id) })), opts);
  if (!low.length) return out;
  // Below 0.50: the model prompt when set up (it also names the merchant), else the owner.
  if (await modelReady(db, 'categorise')) {
    const r = await categoriseWithModel(db, low.map((m) => m.key), opts);
    out.rulesCreated += r.rulesCreated;
    out.needsReview += r.needsReview;
    return out;
  }
  await setNeedsReview(db, low.flatMap((m) => m.mine.filter((r) => r.categoryId == null).map((r) => r.id)), true);
  out.needsReview += low.length;
  return out;
}

/**
 * M7 (Jev everywhere): one fan-out request for the merchants Jev just filed under a category with subcategories (eating
 * out, transport), with the same state as their category question. ≥ BAND_ACT sets the subcategory on the merchant rule
 * (not an owner's manual one) and on the rows the rule filed; below, or on a failure, none, as before.
 */
async function subcategoriesWithJev(db: Db, key: string, ms: { key: string; id: string; state: unknown; withheld: boolean; category: string; rows: number[] }[], opts: { fetchImpl?: typeof fetch }): Promise<void> {
  let answers: Record<string, Answer>;
  try {
    answers = await systemOne(db, key, {
      state: Object.fromEntries(ms.map((m) => [m.id, m.state])),
      questions: Object.fromEntries(ms.map((m) => [`${m.id}_sub`, subcategoryQuestion(m.id, m.category, m.withheld)])),
    }, opts.fetchImpl, { task: 'categorise', promptVersion: SUBCATEGORY_JEV_VERSION });
  } catch (e) {
    if (e instanceof TypeSafeAuthError) await setSetting(db, 'mailTriage.keyRefused', true);
    log.warn('subcategory: jev failed', String(e).slice(0, 120));
    return;
  }
  const subs = await db.select({ id: subcategories.id, name: subcategories.name, categoryId: subcategories.categoryId, key: categories.key }).from(subcategories).innerJoin(categories, eq(categories.id, subcategories.categoryId));
  for (const m of ms) {
    const a = answers[`${m.id}_sub`] as ChoiceAnswer | undefined;
    const option = a && a.confidence >= BAND_ACT ? SUBCATEGORY_OPTIONS[m.category][a.choice] : undefined;
    const sub = option && subs.find((s) => s.key === m.category && s.name === option.sub);
    if (!sub) continue;
    await db.update(merchantRules).set({ subcategoryId: sub.id }).where(and(eq(merchantRules.merchantKey, m.key), ne(merchantRules.source, 'manual')));
    await db.update(transactions).set({ subcategoryId: sub.id }).where(and(inArray(transactions.id, m.rows), eq(transactions.categorySource, 'llm'), eq(transactions.categoryId, sub.categoryId)));
  }
}

// Confidence bands (phone spec §10.2): below REVIEW nothing is stored and the rows ask the owner; between
// REVIEW and SURE the rule is kept but the rows still show the "?" chip once.
const REVIEW = 0.7;
const SURE = 0.85;
const SKIP: ModelError['code'][] = ['not-configured', 'network', 'auth', 'rate-limit'];

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

// Classifies merchant keys with the owner's LLM and caches each confident answer as an `llm` rule. Data
// minimisation (§4.2): the model sees the key, ≤ 2 PII-stripped samples, the typical amount and a count —
// and never an IBAN: a key built from a counterparty IBAN goes out under an opaque `ref:<n>` alias.
export async function categoriseWithModel(db: Db, keys: string[], opts: { fetchImpl?: typeof fetch } = {}): Promise<CategoriseResult> {
  const rows = await db.select({ id: transactions.id, merchantKey: transactions.merchantKey, descriptionRaw: transactions.descriptionRaw, amountCents: transactions.amountCents, categoryId: transactions.categoryId, displayName: transactions.displayName }).from(transactions).where(inArray(transactions.merchantKey, keys));
  const alias = new Map(keys.map((k, i) => [k.startsWith('iban:') ? `ref:${i + 1}` : k, k]));
  const outKey = new Map([...alias].map(([a, k]) => [k, a]));
  const merchants = keys.map((k) => {
    const mine = rows.filter((r) => r.merchantKey === k);
    const samples = descriptionSamples(k, mine);
    return { merchant_key: outKey.get(k)!, samples, typical_amount_cents: median(mine.map((r) => Math.abs(r.amountCents))), count: mine.length };
  });

  let answer: CategoriseRow[];
  try {
    const res = await generate(db, { task: 'categorise', promptVersion: PROMPT_VERSION, messages: buildCategoriseMessages({ categories: CATEGORIES, merchants, examples: EXAMPLES }), output: { json: CategoriseSchema }, maxTokens: 60 * keys.length + 200 }, { fetchImpl: opts.fetchImpl });
    answer = res.data;
  } catch (e) {
    if (e instanceof ModelError && SKIP.includes(e.code)) {
      // Rows stay uncategorised for the next run; a bad key or a rate limit is the same "try later" here.
      return { rulesCreated: 0, needsReview: 0, skipped: e.code === 'not-configured' ? 'not-configured' : 'network' };
    }
    // Invalid output twice (the adapter already retried once): every row asks the owner.
    log.warn('categorise gave up', { code: e instanceof ModelError ? e.code : String(e) });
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
    let cat = catKey ? cats.find((c) => c.key === catKey) : undefined;
    // §27.2 post-rule: a recurring direct debit on a variable category is usually a fixed cost in disguise.
    const incasso = merchants.find((m) => m.merchant_key === a.merchant_key)?.samples.some((s) => /SEPA Incasso/i.test(s));
    const confidence = cat && cat.kind === 'variable' && incasso ? a.confidence - 0.2 : a.confidence;
    // Task 8b: Buy-now-pay-later below the act band asks the owner (Inbox) and the rows wait; after the owner's No
    // the answer is never Openstaand again.
    if (cat?.key === 'openstaand') {
      if ((await payLaterAnswer(db, key)) === 'no') cat = undefined;
      else if (confidence < BAND_ACT) {
        if (confidence >= BAND_CHECK) {
          const payee = rows.find((r) => r.merchantKey === key && r.displayName?.trim())?.displayName?.trim() || a.display_name;
          await raisePayLaterQuestion(db, { merchantKey: key, payee, label: a.display_name || payee }, getClock()());
        }
        await setNeedsReview(db, mine, true);
        needsReview++;
        continue;
      }
    }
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
