import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamDay } from '@/lib/dateMath';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, merchantRules, subcategories, transactions } from '@/data/schema';
import { getRules, upsertRule } from '@/data/repos/rules';
import { recordVariant } from '@/data/repos/stores';
import { payLaterAnswer, raisePayLaterQuestion, rememberPayLaterProvider } from '@/data/repos/payLater';
import { setCategory, setNeedsReview } from '@/data/repos/transactions';
import { descriptionSamples } from '@/integrations/ai/samples';
import { maySendName, transferNamedKeys } from '@/services/stores/identity';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';
import { engineFor } from '@/integrations/ai/route';
import { modelReady } from '@/integrations/model';
import { CATEGORISE_JEV_VERSION, categoryQuestion, creditQuestion, NAME_WITHHELD, PAYLATER_JEV_VERSION, PROVIDER_LABEL, providerQuestion, SUBCATEGORY_JEV_VERSION, SUBCATEGORY_OPTIONS, subcategoryQuestion, type CreditProvider, type Direction } from '@/integrations/ai/classifyQuestions';
import { band, classifierReady, classifyBatched, partialAnswers, type Answer, type ChoiceAnswer, type ChoiceQuestion, type Question, type YesNoAnswer } from '@/integrations/classifier';
import { generate, ModelError } from '@/integrations/model';
import { buildCategoriseMessages, CategoriseSchema, CATEGORIES, EXAMPLES, keyForCategoryName, PROMPT_VERSION, type CategoriseRow } from '../prompts/categorise.v1';
import { median } from '@/lib/stats';

export interface CategoriseResult { rulesCreated: number; needsReview: number; skipped: 'not-configured' | 'network' | null }

/**
 * Task 4b: merchant categories go to the classifier when a key is set (engineFor), else to the owner's model, else
 * nowhere (the rows wait, `not-configured`). Every answer kept becomes an `llm` merchant rule.
 */
export const CATEGORISE_TASK = 'categorise';
/** The bands for the category and pay-later answers, the classifier's and the model's alike (config/classifier.json). */
const bandOf = (confidence: number) => band(CATEGORISE_TASK, confidence);
export async function categoriseMerchants(db: Db, merchantKeys: string[], opts: { fetchImpl?: typeof fetch } = {}): Promise<CategoriseResult> {
  const keys = [...new Set(merchantKeys)];
  if (!keys.length) return { rulesCreated: 0, needsReview: 0, skipped: null };
  const engine = await engineFor(db, 'categorise');
  if (engine === 'rules') return { rulesCreated: 0, needsReview: 0, skipped: 'not-configured' };
  return engine === 'classifier' ? categoriseWithJev(db, keys, opts) : categoriseWithModel(db, keys, opts);
}

// The pay-later state keeps the latest few payments: enough to see instalments, not a statement.
const PAYMENTS_SHOWN = 6;
const eur = (cents: number) => Math.round(cents) / 100;
/**
 * Two fan-out requests per batch (docs/classifier.md): the category Choice per merchant over its money direction's
 * categories, with the display name as the only state; and for debits, the pay-later yes/no and provider Choice over
 * the name, two PII-stripped descriptions and the latest amounts and dates. Pay-later at ≥ 0.80 wins (openstaand,
 * named for the provider); at 0.50–0.80 the owner is asked in the Inbox (Task 8b, repos/payLater.ts) and the rows
 * take the category answer meanwhile, marked for review; an owner's No stops pay-later for the key for good. Then
 * the category bands. Below 0.50 the model prompt decides when set up, else the owner. A failed call goes to the
 * model when set up, else leaves every row for the next run; a refused key is also marked (by classify) so later
 * runs skip the classifier.
 */
async function categoriseWithJev(db: Db, keys: string[], opts: { fetchImpl?: typeof fetch }): Promise<CategoriseResult> {
  if (!(await classifierReady(db))) return { rulesCreated: 0, needsReview: 0, skipped: 'not-configured' };
  const rows = await db
    .select({ id: transactions.id, merchantKey: transactions.merchantKey, descriptionRaw: transactions.descriptionRaw, amountCents: transactions.amountCents, categoryId: transactions.categoryId, displayName: transactions.displayName, date: transactions.bookingDate })
    .from(transactions)
    .where(inArray(transactions.merchantKey, keys));
  const transferNamed = await transferNamedKeys(db, keys);
  const merchants = keys.map((k, i) => {
    const mine = rows.filter((r) => r.merchantKey === k);
    const out = mine.filter((r) => r.amountCents < 0).length;
    const direction: Direction = out >= mine.length - out ? 'out' : 'in';
    // The display name the normaliser gave the rows; a bare IBAN key has none to send.
    const name = mine.find((r) => r.displayName?.trim())?.displayName?.trim() ?? (k.startsWith('name:') ? k.slice(5) : null);
    const samples = descriptionSamples(k, mine, transferNamed);
    const latest = [...mine].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, PAYMENTS_SHOWN);
    // What the classifier may see as the payee: an `iban:` or transfer-named `name:` key's name only when it is clearly
    // a business's (maySendName).
    const payee = (k.startsWith('iban:') && !name) || (name && !maySendName(k, name, transferNamed)) ? NAME_WITHHELD : name;
    return { key: k, id: `m${i}`, name, payee, direction, mine, samples, payments: latest.map((r) => ({ date: r.date, amount: eur(r.amountCents) })) };
  });
  const named = merchants.filter((m) => m.name);
  const debits = named.filter((m) => m.direction === 'out');
  const withheld = (m: (typeof merchants)[number]) => m.payee === NAME_WITHHELD;
  const catQuestions: Record<string, ChoiceQuestion> = Object.fromEntries(named.map((m) => [m.id, categoryQuestion(m.id, m.direction, withheld(m))]));
  const catState = (m: (typeof merchants)[number]) => (withheld(m) ? { payee: m.payee, descriptions: m.samples } : m.name!);
  const creditQuestions: Record<string, Question> = Object.fromEntries(debits.flatMap((m) => [[`${m.id}_credit`, creditQuestion(m.id)], [`${m.id}_provider`, providerQuestion(m.id)]]));
  let cat: Record<string, Answer> = {};
  let credit: Record<string, Answer> = {};
  let partial = false; // a request failed: the merchants it covered are not answered (not "no"), and are asked again next run
  const [catRun, creditRun] = await Promise.allSettled([
    classifyBatched(db, { task: CATEGORISE_TASK, promptVersion: CATEGORISE_JEV_VERSION }, named.map((m) => ({ id: m.id, state: catState(m), questions: () => ({ [m.id]: catQuestions[m.id] }) })), (m) => m.id, { fetch: opts.fetchImpl }),
    classifyBatched(db, { task: CATEGORISE_TASK, promptVersion: PAYLATER_JEV_VERSION }, debits.map((m) => ({ ...m, state: { payee: m.payee, descriptions: m.samples, payments: m.payments }, questions: () => ({ [`${m.id}_credit`]: creditQuestions[`${m.id}_credit`], [`${m.id}_provider`]: creditQuestions[`${m.id}_provider`] }) })), (m) => m.id, { fetch: opts.fetchImpl }),
  ]);
  const failed = [catRun, creditRun].find((r): r is PromiseRejectedResult => r.status === 'rejected');
  cat = catRun.status === 'fulfilled' ? catRun.value : partialAnswers(catRun.reason);
  credit = creditRun.status === 'fulfilled' ? creditRun.value : partialAnswers(creditRun.reason);
  if (failed) {
    // A refused key is marked (by classify) so the next run routes to the model; any failure (refused, network,
    // timeout, 5xx, 422, 429) hands this batch to the model when one is set up, else every row waits for the next run.
    log.warn('categorise: jev failed', String(failed.reason).slice(0, 120));
    if (!Object.keys(cat).length && !Object.keys(credit).length) {
      if (await modelReady(db, 'categorise')) return categoriseWithModel(db, keys, opts);
      return { rulesCreated: 0, needsReview: 0, skipped: 'network' };
    }
    partial = true; // the answered merchants are kept, the others are asked again next run
  }

  const cats = await db.select({ id: categories.id, key: categories.key, kind: categories.kind }).from(categories);
  const out: CategoriseResult = { rulesCreated: 0, needsReview: 0, skipped: null };
  const apply = async (m: (typeof merchants)[number], categoryId: number, displayName: string, confidence: number, promptVersion: string) => {
    const open = m.mine.filter((r) => r.categoryId == null).map((r) => r.id);
    if (await followManualRule(db, m.key, open)) return;
    await upsertRule(db, { merchantKey: m.key, displayName, categoryId, confidence, source: 'llm', promptVersion });
    for (const id of open) await setCategory(db, id, categoryId, 'llm', promptVersion);
    if (open.length) await db.update(transactions).set({ displayName }).where(and(inArray(transactions.id, open), isNull(transactions.commitmentId)));
    out.rulesCreated++;
    if (bandOf(confidence) !== 'act') {
      await setNeedsReview(db, open, true);
      out.needsReview++;
    }
  };
  const openstaand = cats.find((c) => c.key === CATEGORY_KEY.outstanding);
  const low: typeof merchants = [];
  const filed: { m: (typeof merchants)[number]; category: string }[] = []; // M7: merchants whose category has subcategories
  for (const m of merchants) {
    const c = cat[m.id] as ChoiceAnswer | undefined;
    if (partial && !c) continue; // no answer (its request failed): not read as "no", asked again next run
    const yes = (credit[`${m.id}_credit`] as YesNoAnswer | undefined)?.yes ?? 0;
    const provider = ((credit[`${m.id}_provider`] as ChoiceAnswer | undefined)?.choice ?? 'none') as CreditProvider;
    // Pay-later: the yes/no, or the category Choice itself picking openstaand. The label names the liability. The
    // owner's No (Task 8b) rules it out for good.
    const guess = bandOf(yes) !== 'ignore' ? { confidence: yes, version: PAYLATER_JEV_VERSION } : c?.choice === CATEGORY_KEY.outstanding && bandOf(c.confidence) !== 'ignore' ? { confidence: c.confidence, version: CATEGORISE_JEV_VERSION } : null;
    const pay = guess && openstaand && (await payLaterAnswer(db, m.key)) !== 'no' ? guess : null;
    const label = PROVIDER_LABEL[provider] ?? m.name!;
    if (pay && PROVIDER_LABEL[provider]) await rememberPayLaterProvider(db, m.key, provider);
    if (pay && bandOf(pay.confidence) === 'act') {
      await apply(m, openstaand!.id, label, pay.confidence, pay.version);
      continue;
    }
    // Check band: ask the owner; the category answer (below) files the rows meanwhile, and they show the "?" chip.
    if (pay) {
      await raisePayLaterQuestion(db, { merchantKey: m.key, payee: m.name!, label }, getClock()());
      await setNeedsReview(db, m.mine.filter((r) => r.categoryId == null).map((r) => r.id), true);
    }
    const hit = c && c.choice !== 'unknown' && c.choice !== CATEGORY_KEY.outstanding ? cats.find((x) => x.key === c.choice) : undefined;
    // §27.2 post-rule, as for the model: a direct debit on a variable category is usually a fixed cost in disguise.
    const incasso = m.samples.some((s) => /SEPA Incasso/i.test(s));
    const confidence = hit && c ? (hit.kind === 'variable' && incasso ? c.confidence - 0.2 : c.confidence) : 0;
    if (!hit || bandOf(confidence) === 'ignore') {
      low.push(m);
      continue;
    }
    await apply(m, hit.id, m.name!, confidence, CATEGORISE_JEV_VERSION);
    if (SUBCATEGORY_OPTIONS[hit.key]) filed.push({ m, category: hit.key });
  }
  if (filed.length) await subcategoriesWithJev(db, filed.map(({ m, category }) => ({ key: m.key, id: m.id, state: catState(m), withheld: withheld(m), category, rows: m.mine.map((r) => r.id) })), opts);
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
 * M7 (Jev everywhere): one fan-out request for the merchants the classifier just filed under a category with
 * subcategories (eating out, transport), with the same state as their category question. At act it sets the
 * subcategory on the merchant rule (not an owner's manual one) and on the rows the rule filed; below, or on a failure,
 * none, as before.
 */
async function subcategoriesWithJev(db: Db, ms: { key: string; id: string; state: unknown; withheld: boolean; category: string; rows: number[] }[], opts: { fetchImpl?: typeof fetch }): Promise<void> {
  let answers: Record<string, ChoiceAnswer>;
  try {
    answers = await classifyBatched(db, { task: CATEGORISE_TASK, promptVersion: SUBCATEGORY_JEV_VERSION }, ms.map((m) => ({ id: m.id, state: m.state, questions: () => ({ [`${m.id}_sub`]: subcategoryQuestion(m.id, m.category, m.withheld) }) })), (m) => m.id, { fetch: opts.fetchImpl }) as Record<string, ChoiceAnswer>;
  } catch (e) {
    log.warn('subcategory: jev failed', String(e).slice(0, 120));
    return;
  }
  const subs = await db.select({ id: subcategories.id, name: subcategories.name, categoryId: subcategories.categoryId, key: categories.key }).from(subcategories).innerJoin(categories, eq(categories.id, subcategories.categoryId));
  for (const m of ms) {
    const a = answers[`${m.id}_sub`] as ChoiceAnswer | undefined;
    const option = a && bandOf(a.confidence) === 'act' ? SUBCATEGORY_OPTIONS[m.category][a.choice] : undefined;
    const sub = option && subs.find((s) => s.key === m.category && s.name === option.sub);
    if (!sub) continue;
    await db.update(merchantRules).set({ subcategoryId: sub.id }).where(and(eq(merchantRules.merchantKey, m.key), ne(merchantRules.source, 'manual')));
    await db.update(transactions).set({ subcategoryId: sub.id }).where(and(inArray(transactions.id, m.rows), eq(transactions.categorySource, 'llm'), eq(transactions.categoryId, sub.categoryId)));
  }
}

/**
 * A key the owner already named and filed by hand (a manual rule) is never re-filed or renamed by an AI answer:
 * its open rows take the manual rule. True when that happened, so the caller skips the answer.
 */
async function followManualRule(db: Db, key: string, openIds: number[]): Promise<boolean> {
  const rule = (await getRules(db, [key])).get(key);
  if (rule?.source !== 'manual') return false;
  for (const id of openIds) await setCategory(db, id, rule.categoryId, 'rule');
  if (openIds.length) await db.update(transactions).set({ displayName: rule.displayName }).where(and(inArray(transactions.id, openIds), isNull(transactions.commitmentId)));
  return true;
}

// Confidence bands (phone spec §10.2): below REVIEW nothing is stored and the rows ask the owner; between
// REVIEW and SURE the rule is kept but the rows still show the "?" chip once.
const REVIEW = 0.7;
const SURE = 0.85;
const SKIP: ModelError['code'][] = ['not-configured', 'network', 'auth', 'rate-limit'];


// Classifies merchant keys with the owner's LLM and caches each confident answer as an `llm` rule. Data
// minimisation (§4.2): the model sees the key, ≤ 2 PII-stripped samples, the typical amount and a count —
// and never an IBAN: a key built from a counterparty IBAN goes out under an opaque `ref:<n>` alias, and so does a
// transfer-named `name:` key whose name may be a private person's (maySendName).
export async function categoriseWithModel(db: Db, keys: string[], opts: { fetchImpl?: typeof fetch } = {}): Promise<CategoriseResult> {
  const rows = await db.select({ id: transactions.id, merchantKey: transactions.merchantKey, descriptionRaw: transactions.descriptionRaw, amountCents: transactions.amountCents, categoryId: transactions.categoryId, displayName: transactions.displayName }).from(transactions).where(inArray(transactions.merchantKey, keys));
  const transferNamed = await transferNamedKeys(db, keys);
  const hidden = (k: string) => k.startsWith('iban:') || !maySendName(k, k.slice(5), transferNamed);
  const alias = new Map(keys.map((k, i) => [hidden(k) ? `ref:${i + 1}` : k, k]));
  const outKey = new Map([...alias].map(([a, k]) => [k, a]));
  const merchants = keys.map((k) => {
    const mine = rows.filter((r) => r.merchantKey === k);
    const samples = descriptionSamples(k, mine, transferNamed);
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
  const today = amsterdamDay(getClock()());
  let rulesCreated = 0;
  let needsReview = 0;
  for (const a of answer) {
    const key = alias.get(a.merchant_key);
    if (!key) continue; // a key the model invented
    const mine = rows.filter((r) => r.merchantKey === key && r.categoryId == null).map((r) => r.id);
    // Winkels (stores spec §2.5.5): the model's clean name is one of the store's candidate names for Jev's best
    // name. The owner's own name and category (a manual rule) stay; its open rows follow that rule instead.
    if (a.display_name) await recordVariant(db, key, a.display_name, 'ai', today);
    if (await followManualRule(db, key, mine)) continue;
    const catKey = a.category === 'unknown' ? null : keyForCategoryName(a.category);
    let cat = catKey ? cats.find((c) => c.key === catKey) : undefined;
    // §27.2 post-rule: a recurring direct debit on a variable category is usually a fixed cost in disguise.
    const incasso = merchants.find((m) => m.merchant_key === a.merchant_key)?.samples.some((s) => /SEPA Incasso/i.test(s));
    const confidence = cat && cat.kind === 'variable' && incasso ? a.confidence - 0.2 : a.confidence;
    // Task 8b: Buy-now-pay-later below the act band asks the owner (Inbox) and the rows wait; after the owner's No
    // the answer is never Openstaand again.
    if (cat?.key === CATEGORY_KEY.outstanding) {
      if ((await payLaterAnswer(db, key)) === 'no') cat = undefined;
      else if (bandOf(confidence) !== 'act') {
        if (bandOf(confidence) === 'ask') {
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
