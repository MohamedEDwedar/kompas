import { and, desc, eq, gte, inArray, isNull, like, lt, ne, sql } from 'drizzle-orm';
import { ownPurchases } from '@/data/repos/purchases';
import type { Db } from '@/data/db';
import { categories, merchantRules, purchaseItems, purchases, receiptItems, receipts, settings, storePairDecisions, storeVariants, transactions } from '@/data/schema';
import { applyRuleToRows, upsertRule } from '@/data/repos/rules';
import { getSetting, setSetting } from '@/data/repos/settings';
import { aliasesOf, decidePair, pairDecision, resolveStore, setAlias } from '@/data/repos/stores';
import { engineFor } from '@/integrations/ai/route';
import { band, bandsFor, classifierLimits, classifyBatched, partialAnswers, type Answer, type ChoiceAnswer, type Question, type YesNoAnswer } from '@/integrations/classifier';
import { amsterdamDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { isDirectDebit, normaliseName, storeKeyForName } from '@/normalise/merchant';
import { maySendName, personNamedKeys } from './identity';
import { jaroWinkler } from '@/normalise/similarity';
import { PAYEE_TYPE_PREFIX } from '@/data/repos/stores';
import { aliasMap } from './purchases';
import { excludedSettingKey, nameBySettingKey, payeeTypeSettingKey, storeCatalog, type CatalogRow, type PayeeType } from './queries';
import {
  LABEL_EXCLUDED, LABEL_ITEM_KINDS, LABEL_NONE, MATCH_SIMILARITY, MAX_MATCH_PAIRS, MAX_PAYEE_TYPES_PER_SYNC, MAX_QUESTIONS_PER_REQUEST, NAME_NONE, NAME_WITHHELD, NOT_A_STORE,
  PAYEE_PAYMENTS_SHOWN, PAYEE_TYPE_TASK, PAYEE_TYPE_VERSION, STORE_LABEL_TASK, STORE_LABEL_VERSION, STORE_MATCH_TASK, STORE_MATCH_VERSION, STORE_NAME_TASK, STORE_NAME_VERSION,
  labelQuestion, matchQuestion, nameQuestion, payeeTypeQuestion, findQuestion, FIND_NONE, MAX_FIND_PER_SYNC, STORE_FIND_VERSION,
} from './storeQuestions';

// Winkels (stores spec §2.5): the sync step `stores`. Code owns the flow and the classifier (classify(), docs/
// classifier.md) answers narrow questions from storeQuestions.ts: are two keys one store (§2.5.1), what kind of payee
// is an ambiguous key (§2.5.2), which of a store's own spellings is its name (§2.5.5) and which category it belongs
// to (§2.5.6). One request per kind per sync, each logged in llm_calls under its task. band() decides; the owner's
// choices (a manual alias, a manual "not the same", a manual name or category) always win. Without a usable key
// nothing is sent and the rules stand.

export interface RefineResult { merged: number; asked: number; named: number; labelled: number; excluded: number }
const NOTHING: RefineResult = { merged: 0, asked: 0, named: 0, labelled: 0, excluded: 0 };
const nameAskedKey = (store: string) => `store.nameAsked.${store}`;
const findAskedKey = (store: string) => `store.findAsked.${store}`;
const labelAskedKey = (store: string) => `store.labelAsked.${store}`;
const euros = (cents: number) => Math.round(cents) / 100;
const firstWord = (n: string) => n.split(' ')[0] ?? '';

/**
 * Spec §2.5.1: candidate pairs of keys that may be one store — normalised names sharing their first word or with a
 * Jaro-Winkler similarity ≥ 0.85, or a receipt or order and an unlinked bank row on the same day with the same
 * amount under another key. Each pair once, ordered (a < b), strongest first. The caller drops decided pairs.
 */
export function candidatePairs(stores: { key: string; name: string }[], docs: { key: string; date: string; cents: number }[], tx: { key: string; date: string; cents: number }[]): [string, string][] {
  const scored = new Map<string, { pair: [string, string]; score: number }>();
  const add = (x: string, y: string, score: number) => {
    if (x === y) return;
    const pair: [string, string] = x < y ? [x, y] : [y, x];
    const id = pair.join('\u0000');
    if ((scored.get(id)?.score ?? -1) < score) scored.set(id, { pair, score });
  };
  const norm = stores.map((s) => ({ key: s.key, n: normaliseName(s.name) })).filter((s) => s.n);
  for (let i = 0; i < norm.length; i++) {
    for (let j = i + 1; j < norm.length; j++) {
      const a = norm[i], b = norm[j];
      const jw = jaroWinkler(a.n, b.n);
      const w = firstWord(a.n);
      if (jw >= MATCH_SIMILARITY || (w.length >= 2 && w === firstWord(b.n))) add(a.key, b.key, jw);
      // One name written as the other's initials ("AH", "AH - Jan Linders", "AH to go" and "Albert Heijn").
      else if (initialsMatch(a.n, b.n) || initialsMatch(b.n, a.n)) add(a.key, b.key, 0.8);
    }
  }
  const byDay = new Map<string, string[]>();
  for (const t of tx) byDay.set(`${t.date}|${t.cents}`, [...(byDay.get(`${t.date}|${t.cents}`) ?? []), t.key]);
  for (const d of docs) for (const k of byDay.get(`${d.date}|${d.cents}`) ?? []) add(d.key, k, 1);
  return [...scored.values()].sort((a, b) => b.score - a.score).map((s) => s.pair);
}

// `short`'s first word (2–4 letters) is the initials of `long`'s first two or more words.
function initialsMatch(short: string, long: string): boolean {
  const w = firstWord(short);
  const words = long.split(' ').filter((x) => /^[A-Z]/.test(x));
  return /^[A-Z]{2,4}$/.test(w) && words.length >= w.length && words.slice(0, w.length).map((x) => x[0]).join('') === w;
}
type Kind = 'match' | 'find' | 'type' | 'name' | 'label';
const TASK: Record<Kind, { task: string; version: string }> = {
  match: { task: STORE_MATCH_TASK, version: STORE_MATCH_VERSION },
  find: { task: STORE_MATCH_TASK, version: STORE_FIND_VERSION },
  type: { task: PAYEE_TYPE_TASK, version: PAYEE_TYPE_VERSION },
  name: { task: STORE_NAME_TASK, version: STORE_NAME_VERSION },
  label: { task: STORE_LABEL_TASK, version: STORE_LABEL_VERSION },
};
type Asked = { id: string; question: Question; state: unknown };

/** Sends one kind's questions in batches (classifyBatched); null when the classifier could not answer. */
async function ask(db: Db, kind: Kind, qs: Asked[], f: typeof fetch | undefined): Promise<Record<string, Answer> | null> {
  try {
    return await classifyBatched(db, { task: TASK[kind].task, promptVersion: TASK[kind].version }, qs.map((q) => ({ id: q.id, state: q.state, questions: () => ({ [q.id]: q.question }) })), (q) => q.id, { fetch: f, maxQuestions: MAX_QUESTIONS_PER_REQUEST });
  } catch (e) {
    // classify() remembers a refused key itself (routing then skips the classifier); anything else waits for the next sync.
    // Batches that were answered before the failure are kept (their markers are written from answers); the rest waits.
    const got = partialAnswers(e);
    log.warn(`stores: classifier ${TASK[kind].task} failed, ${Object.keys(got).length ? 'kept the answers received' : 'nothing changed'}`, String(e).slice(0, 120));
    return Object.keys(got).length ? got : null;
  }
}

/** The sync step: one pass of every classifier check over the owner's stores. Never throws for the classifier. */
export async function refineStores(db: Db, now: Date, deps: { fetch?: typeof fetch } = {}): Promise<RefineResult> {
  if ((await engineFor(db, STORE_MATCH_TASK)) !== 'classifier') {
    log.info('stores: no classifier key, rules only');
    return { ...NOTHING };
  }
  const today = amsterdamDay(now);
  const catalog = await storeCatalog(db, { cycle: { start: today, end: today }, today });
  const { resolve, members } = await aliasMap(db);
  const cats = await db.select({ id: categories.id, key: categories.key, name: categories.name, kind: categories.kind }).from(categories);
  const catName = (k: string | null) => cats.find((c) => c.key === k)?.name ?? null;
  const live = catalog.filter((r) => !r.excluded);
  // A payee's name (an `iban:` key, or a `name:` key without a card payment or a direct debit) may be a private person's: it
  // leaves only when it is a business's, as a spelling, a match side, a payee type or a label question.
  const people = await personNamedKeys(db);
  const withheld = (key: string, name: string) => !maySendName(key, name, people);

  // Every spelling per store, the private ones left out.
  const spellings = new Map<string, { name: string; source: string; seen: number }[]>();
  for (const v of await db.select({ key: storeVariants.aliasKey, name: storeVariants.rawName, source: storeVariants.source, seen: storeVariants.seenCount }).from(storeVariants)) {
    if (withheld(v.key, v.name)) continue;
    const s = resolve(v.key);
    const list = spellings.get(s) ?? [];
    const same = list.find((x) => x.name === v.name && x.source === v.source);
    if (same) same.seen += v.seen;
    else list.push({ name: v.name, source: v.source, seen: v.seen });
    spellings.set(s, list);
  }
  const distinctNames = (store: string) => [...new Set((spellings.get(store) ?? []).map((v) => v.name))];

  const asked: Record<Kind, Asked[]> = { match: [], find: [], type: [], name: [], label: [] };

  // §2.5.1 name matching: undecided candidate pairs between stores whose names may be sent.
  const sendable = new Map(live.filter((r) => !withheld(r.key, r.name)).map((r) => [r.key, r]));
  const dates = new Set<string>();
  const docs: { key: string; date: string; cents: number }[] = [];
  for (const r of await db.select({ merchant: receipts.merchant, date: receipts.purchasedAt, cents: receipts.totalCents }).from(receipts).where(isNull(receipts.transactionId))) {
    if (r.merchant.trim()) docs.push({ key: resolve(storeKeyForName(r.merchant)), date: r.date.slice(0, 10), cents: r.cents });
  }
  for (const p of await db.select({ key: purchases.merchantKey, date: purchases.purchasedAt, cents: purchases.totalCents }).from(purchases).where(and(ownPurchases, inArray(purchases.status, ['pending', 'needs_review'])))) {
    docs.push({ key: resolve(p.key), date: p.date.slice(0, 10), cents: p.cents });
  }
  for (const d of docs) dates.add(d.date);
  const txs = dates.size
    ? (await db.select({ key: transactions.merchantKey, date: transactions.bookingDate, amount: transactions.amountCents }).from(transactions)
      .where(and(inArray(transactions.bookingDate, [...dates]), ne(transactions.source, 'manual'), lt(transactions.amountCents, 0), isNull(transactions.receiptId))))
      .map((t) => ({ key: resolve(t.key), date: t.date, cents: -t.amount }))
    : [];
  const pairs: [CatalogRow, CatalogRow][] = [];
  for (const [a, b] of candidatePairs([...sendable.values()].map((r) => ({ key: r.key, name: r.name })), docs, txs)) {
    if (pairs.length >= MAX_MATCH_PAIRS) break;
    const ra = sendable.get(a), rb = sendable.get(b);
    if (!ra || !rb || (await pairDecision(db, a, b))) continue;
    pairs.push([ra, rb]);
  }
  const side = (r: CatalogRow) => ({ name: r.name, sources: r.sources, category: catName(r.categoryKey), sample: r.sample && { date: r.sample.date, amount: euros(r.sample.cents) } });
  pairs.forEach(([a, b], i) => asked.match.push({ id: `match_${i}`, question: matchQuestion(`match_${i}`), state: { a: side(a), b: side(b) } }));

  // §2.5.1 find: each store not asked before picks, among every other store whose name may be sent, the one it is (or
  // none) — the classifier finds the spellings, no name rule has to guess them. A new store meets the old ones in its
  // own question. Past the option cap, the most similar names are offered.
  const pool = [...sendable.values()];
  const finds: { row: CatalogRow; options: CatalogRow[] }[] = [];
  const maxOptions = classifierLimits().maxOptions - 1;
  if (pool.length >= 2) for (const r of pool) {
    if (finds.length >= MAX_FIND_PER_SYNC) break;
    if (await getSetting<boolean>(db, findAskedKey(r.key))) continue;
    const others = pool.filter((o) => o.key !== r.key);
    const n = normaliseName(r.name);
    const options = others.length <= maxOptions ? others : [...others].sort((x, y) => jaroWinkler(n, normaliseName(y.name)) - jaroWinkler(n, normaliseName(x.name))).slice(0, maxOptions);
    finds.push({ row: r, options });
  }
  finds.forEach((f, i) => asked.find.push({ id: `find_${i}`, question: findQuestion(`find_${i}`, f.options.map((o) => o.name)), state: side(f.row) }));

  // §2.5.2 payee type, asked once per key and kept with its confidence (payeeTypeOf): every `iban:` key (Jev
  // everywhere reads the type of each) and every ambiguous store, oldest first, at most MAX_PAYEE_TYPES_PER_SYNC.
  // Only an ambiguous key's answer decides whether it is a store (the verdict); a type already known for an
  // ambiguous key without a verdict gives one without asking again.
  const typeKnown = new Map<string, PayeeType>();
  for (const s of await db.select({ key: settings.key, value: settings.value }).from(settings).where(like(settings.key, `${PAYEE_TYPE_PREFIX}%`))) {
    try { typeKnown.set(s.key.slice(PAYEE_TYPE_PREFIX.length), JSON.parse(s.value) as PayeeType); } catch { /* unreadable: asked again */ }
  }
  const firstSeen = new Map((await db.select({ key: transactions.merchantKey, first: sql<string>`min(${transactions.bookingDate})` }).from(transactions).groupBy(transactions.merchantKey)).map((r) => [r.key, r.first]));
  const ambiguous = new Map(catalog.filter((r) => r.ambiguous && r.verdict == null).map((r) => [r.key, r]));
  const verdictOf = (t: PayeeType) => NOT_A_STORE.has(t.type) && band(PAYEE_TYPE_TASK, t.confidence) === 'act';
  for (const [k, r] of ambiguous) {
    const known = typeKnown.get(k);
    if (!known) continue;
    await setSetting(db, excludedSettingKey(r.key), verdictOf(known));
    ambiguous.delete(k);
  }
  type Payee = { key: string; name: string | null; categoryKey: string | null; first: string };
  const payees = new Map<string, Payee>();
  for (const r of ambiguous.values()) payees.set(r.key, { key: r.key, name: r.name, categoryKey: r.categoryKey, first: members(r.key).map((k) => firstSeen.get(k) ?? '9999').sort()[0] });
  const ibanKeys = [...firstSeen.keys()].filter((k) => k.startsWith('iban:') && !typeKnown.has(k) && !payees.has(k));
  if (ibanKeys.length) {
    const ibanRules = new Map((await db.select({ key: merchantRules.merchantKey, name: merchantRules.displayName, categoryId: merchantRules.categoryId }).from(merchantRules).where(like(merchantRules.merchantKey, 'iban:%'))).map((r) => [r.key, r]));
    // The latest row's name and category (SQLite takes the bare columns from the max() row).
    const latestRows = new Map((await db.select({ key: transactions.merchantKey, last: sql<string>`max(${transactions.bookingDate})`, name: transactions.displayName, categoryId: transactions.categoryId }).from(transactions).where(like(transactions.merchantKey, 'iban:%')).groupBy(transactions.merchantKey)).map((r) => [r.key, r]));
    for (const k of ibanKeys) {
      const rule = ibanRules.get(k);
      const row = latestRows.get(k);
      const catId = rule?.categoryId ?? row?.categoryId ?? null;
      payees.set(k, { key: k, name: rule?.name ?? row?.name?.trim() ?? null, categoryKey: cats.find((c) => c.id === catId)?.key ?? null, first: firstSeen.get(k)! });
    }
  }
  const typed = [...payees.values()].sort((a, b) => a.first.localeCompare(b.first) || a.key.localeCompare(b.key)).slice(0, MAX_PAYEE_TYPES_PER_SYNC);
  for (const [i, r] of typed.entries()) {
    const latest = await db.select({ date: transactions.bookingDate, amount: transactions.amountCents, text: transactions.descriptionRaw }).from(transactions).where(inArray(transactions.merchantKey, members(r.key))).orderBy(desc(transactions.bookingDate)).limit(PAYEE_PAYMENTS_SHOWN);
    const byBank = r.key.startsWith('iban:') || people.has(r.key) || latest.some((t) => isDirectDebit(t.text));
    asked.type.push({
      id: `type_${i}`, question: payeeTypeQuestion(`type_${i}`),
      state: { name: r.name && !withheld(r.key, r.name) ? r.name : NAME_WITHHELD, paid_by: byBank ? 'bank transfer or direct debit' : 'card or named payment', category: catName(r.categoryKey), payments: latest.map((t) => ({ date: t.date, amount: euros(t.amount) })) },
    });
  }

  // §2.5.5 best name: stores with a rule the owner did not set, two or more spellings, and a spelling not yet judged.
  const rules = async () => new Map((await db.select({ key: merchantRules.merchantKey, name: merchantRules.displayName, categoryId: merchantRules.categoryId, confidence: merchantRules.confidence, source: merchantRules.source }).from(merchantRules)).map((r) => [r.key, r]));
  let ruleOf = await rules();
  const naming: { store: string; names: string[]; signature: string }[] = [];
  for (const r of live) {
    const rule = ruleOf.get(r.key);
    const names = distinctNames(r.key);
    if (!rule || rule.source === 'manual' || names.length < 2) continue;
    const signature = [...names].sort().join('\n');
    if ((await getSetting<string>(db, nameAskedKey(r.key))) === signature) continue;
    const i = naming.length;
    naming.push({ store: r.key, names, signature });
    const seen = spellings.get(r.key) ?? [];
    asked.name.push({ id: `name_${i}`, question: nameQuestion(`name_${i}`, names), state: { candidates: names.map((n) => ({ name: n, seen_in: seen.filter((v) => v.name === n).map((v) => v.source), times: seen.filter((v) => v.name === n).reduce((a, v) => a + v.seen, 0) })) } });
  }

  // §2.5.6 best label: stores whose spellings or item kinds changed, unless the owner chose the category.
  const kinds = await itemKindsByStore(db, resolve);
  const options = cats.filter((c) => (c.kind === 'variable' || c.kind === 'fixed') && !LABEL_EXCLUDED.has(c.key)).map((c) => ({ key: c.key, label: c.name }));
  const labelling: { store: string; signature: string }[] = [];
  for (const r of live) {
    if (ruleOf.get(r.key)?.source === 'manual') continue;
    const names = distinctNames(r.key);
    if (!names.length && !withheld(r.key, r.name)) names.push(r.name);
    if (!names.length) continue;
    const itemKinds = kinds.get(r.key) ?? [];
    const signature = JSON.stringify([[...names].sort(), itemKinds]);
    if ((await getSetting<string>(db, labelAskedKey(r.key))) === signature) continue;
    const i = labelling.length;
    labelling.push({ store: r.key, signature });
    asked.label.push({ id: `label_${i}`, question: labelQuestion(`label_${i}`, options), state: itemKinds.length ? { names, item_kinds: itemKinds } : { names } });
  }

  // One request per kind, in parallel; a kind the classifier could not answer changes nothing.
  const kindsAsked = (Object.keys(asked) as Kind[]).filter((k) => asked[k].length);
  const answers = Object.fromEntries(await Promise.all(kindsAsked.map(async (k) => [k, await ask(db, k, asked[k], deps.fetch)] as const))) as Partial<Record<Kind, Record<string, Answer> | null>>;
  const out: RefineResult = { ...NOTHING };
  for (const k of kindsAsked) if (answers[k]) out.asked += asked[k].length;

  // Matches (the yes value): act one store; ask a suggestion for the owner; below, not the same. The larger store stays.
  const m = answers.match;
  if (m) for (const [i, [a, b]] of pairs.entries()) {
    const p = (m[`match_${i}`] as YesNoAnswer | undefined)?.yes;
    if (p == null) continue;
    const verdict = band(STORE_MATCH_TASK, p);
    if (verdict === 'ignore') { await decidePair(db, a.key, b.key, false, 'ai', now, p); continue; }
    await decidePair(db, a.key, b.key, true, 'ai', now, p);
    if (verdict !== 'act') continue;
    const [ka, kb] = [await resolveStore(db, a.key), await resolveStore(db, b.key)];
    if (ka === kb) continue;
    const bigger = a.count > b.count || (a.count === b.count && (!!ruleOf.get(a.key) || !ruleOf.get(b.key)));
    const [keep, join] = bigger ? [ka, kb] : [kb, ka];
    if (await setAlias(db, join, keep, 'ai', p, now)) out.merged++;
  }

  // Finds (the chosen store): act one store; ask a suggestion for the owner; none or below, nothing. A pair the owner
  // decided (by hand, or by answering a suggestion) is never overruled; an earlier AI answer is. Each store asked is not asked again.
  const fa = answers.find;
  if (fa) for (const [i, f] of finds.entries()) {
    const a = fa[`find_${i}`] as ChoiceAnswer | undefined;
    if (!a) continue;
    await setSetting(db, findAskedKey(f.row.key), true);
    const other = a.choice !== FIND_NONE ? f.options[Number(a.choice.slice(1))] : undefined;
    const verdict = band(STORE_MATCH_TASK, a.confidence);
    const decided = other && (await pairDecision(db, f.row.key, other.key));
    if (!other || verdict === 'ignore' || (decided && (decided.source === 'manual' || decided.answered))) continue;
    await decidePair(db, f.row.key, other.key, true, 'ai', now, a.confidence);
    if (verdict !== 'act') continue;
    const [ka, kb] = [await resolveStore(db, f.row.key), await resolveStore(db, other.key)];
    if (ka === kb) continue;
    const bigger = f.row.count > other.count || (f.row.count === other.count && (!!ruleOf.get(f.row.key) || !ruleOf.get(other.key)));
    const [keep, join] = bigger ? [ka, kb] : [kb, ka];
    if (await setAlias(db, join, keep, 'ai', a.confidence, now)) out.merged++;
  }

  // Payee type: kept for every key asked. For an ambiguous key, only a confident person, bill or own money takes it
  // out of Winkels; any other answer keeps it a store.
  const t = answers.type;
  if (t) for (const [i, r] of typed.entries()) {
    const a = t[`type_${i}`] as ChoiceAnswer | undefined;
    if (!a) continue;
    const type: PayeeType = { type: a.choice, confidence: a.confidence };
    await setSetting(db, payeeTypeSettingKey(r.key), type);
    if (!ambiguous.has(r.key)) continue;
    const exclude = verdictOf(type);
    await setSetting(db, excludedSettingKey(r.key), exclude);
    if (exclude) out.excluded++;
  }

  // Names: the classifier's winner at act; below, the store app's or a receipt's spelling, then the most seen one.
  const n = answers.name;
  if (n) for (const [i, s] of naming.entries()) {
    const a = n[`name_${i}`] as ChoiceAnswer | undefined;
    if (!a) continue;
    const pick = a.choice !== NAME_NONE && band(STORE_NAME_TASK, a.confidence) === 'act' ? s.names[Number(a.choice.slice(1))] : undefined;
    const name = pick ?? tieBreak(spellings.get(s.store) ?? []);
    const rule = ruleOf.get(s.store);
    await setSetting(db, nameAskedKey(s.store), s.signature);
    if (!name || !rule || rule.source === 'manual') continue;
    const by = pick ? 'ai' : 'tiebreak';
    if (name !== rule.name) {
      await upsertRule(db, { merchantKey: s.store, displayName: name, categoryId: rule.categoryId, confidence: rule.confidence, source: 'llm', promptVersion: STORE_NAME_VERSION });
      out.named++;
    }
    await setSetting(db, nameBySettingKey(s.store), by);
  }
  ruleOf = await rules();

  // Labels: the winner at act becomes the category of the store's keys and their rows; never over the owner's.
  const l = answers.label;
  if (l) for (const [i, s] of labelling.entries()) {
    const a = l[`label_${i}`] as ChoiceAnswer | undefined;
    if (!a) continue;
    await setSetting(db, labelAskedKey(s.store), s.signature);
    const cat = a.choice !== LABEL_NONE && band(STORE_LABEL_TASK, a.confidence) === 'act' ? cats.find((c) => c.key === a.choice) : undefined;
    const current = ruleOf.get(s.store);
    if (!cat || current?.source === 'manual' || current?.categoryId === cat.id) continue;
    const name = current?.name ?? catalog.find((r) => r.key === s.store)?.name ?? s.store;
    for (const k of members(s.store)) {
      const own = ruleOf.get(k);
      if (own?.source === 'manual') continue;
      await upsertRule(db, { merchantKey: k, displayName: own?.name ?? name, categoryId: cat.id, confidence: a.confidence, source: 'llm', promptVersion: STORE_LABEL_VERSION });
      await applyRuleToRows(db, k, cat.id, { overwriteManual: false });
    }
    out.labelled++;
  }
  log.info('stores: refined', out);
  return out;
}

// The spelling the owner sees on the shop's own paper: a store app's, then a receipt photo's; else the most seen.
function tieBreak(spellings: { name: string; source: string; seen: number }[]): string | undefined {
  const most = (xs: typeof spellings) => [...xs].sort((a, b) => b.seen - a.seen || a.name.localeCompare(b.name))[0]?.name;
  return most(spellings.filter((v) => v.source === 'app')) ?? most(spellings.filter((v) => v.source === 'photo')) ?? most(spellings);
}

// The kinds of things bought at each store (receipt and order lines' item kinds, never the lines), most first.
async function itemKindsByStore(db: Db, resolve: (k: string) => string): Promise<Map<string, string[]>> {
  const tally = new Map<string, Map<string, number>>();
  const count = (store: string, kind: string | null) => {
    if (!kind) return;
    const m = tally.get(store) ?? new Map<string, number>();
    m.set(kind, (m.get(kind) ?? 0) + 1);
    tally.set(store, m);
  };
  const rc = new Map((await db.select({ id: receipts.id, merchant: receipts.merchant }).from(receipts)).map((r) => [r.id, resolve(storeKeyForName(r.merchant))]));
  for (const i of await db.select({ id: receiptItems.receiptId, kind: receiptItems.itemKind }).from(receiptItems)) count(rc.get(i.id) ?? '', i.kind);
  const pu = new Map((await db.select({ id: purchases.id, key: purchases.merchantKey }).from(purchases).where(ownPurchases)).map((p) => [p.id, resolve(p.key)]));
  for (const i of await db.select({ id: purchaseItems.purchaseId, kind: purchaseItems.itemKind }).from(purchaseItems)) count(pu.get(i.id) ?? '', i.kind);
  return new Map([...tally].map(([s, m]) => [s, [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, LABEL_ITEM_KINDS).map(([k]) => k)]));
}

/**
 * The store detail's suggestion card (spec §3.2): the classifier's "same store?" answers in the ask band that the owner
 * has not answered, involving any key of this store and a key of another store.
 */
export async function pendingSuggestions(db: Db, storeKey: string): Promise<{ otherKey: string; otherName: string; confidence: number }[]> {
  const store = await resolveStore(db, storeKey);
  const mine = new Set([store, ...(await aliasesOf(db, store)).map((a) => a.aliasKey)]);
  const bands = bandsFor(STORE_MATCH_TASK);
  const rows = await db.select().from(storePairDecisions).where(and(eq(storePairDecisions.source, 'ai'), eq(storePairDecisions.same, 1), eq(storePairDecisions.answered, 0), gte(storePairDecisions.confidence, bands.ask), lt(storePairDecisions.confidence, bands.act)));
  const out: { otherKey: string; otherName: string; confidence: number }[] = [];
  for (const r of rows) {
    const other = mine.has(r.aKey) && !mine.has(r.bKey) ? r.bKey : mine.has(r.bKey) && !mine.has(r.aKey) ? r.aKey : null;
    if (!other || (await resolveStore(db, other)) === store) continue;
    out.push({ otherKey: other, otherName: await displayName(db, other), confidence: r.confidence ?? 0 });
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}

/**
 * The owner's Ja / Nee on a suggestion: Ja joins the other key's store into this one with a manual alias; Nee keeps
 * them apart for good (a manual "not the same"). Either way the question is answered and never asked again.
 */
export async function answerSuggestion(db: Db, storeKey: string, otherKey: string, same: boolean, now: Date): Promise<void> {
  const store = await resolveStore(db, storeKey);
  const mine = [store, ...(await aliasesOf(db, store)).map((a) => a.aliasKey)];
  const judged = (await Promise.all(mine.map(async (k) => ((await pairDecision(db, k, otherKey)) ? k : null)))).filter((k): k is string => !!k);
  for (const k of judged.length ? judged : [store]) await decidePair(db, k, otherKey, same, 'manual', now);
  if (same) {
    const theirs = await resolveStore(db, otherKey);
    if (theirs !== store) await setAlias(db, theirs, store, 'manual', null, now);
  }
}

// A key's store name for the suggestion card: its rule's name, else its most seen spelling.
async function displayName(db: Db, key: string): Promise<string> {
  const store = await resolveStore(db, key);
  const [rule] = await db.select({ name: merchantRules.displayName }).from(merchantRules).where(inArray(merchantRules.merchantKey, [store, key]));
  if (rule) return rule.name;
  const [v] = await db.select({ name: storeVariants.rawName }).from(storeVariants).where(eq(storeVariants.aliasKey, key)).orderBy(desc(storeVariants.seenCount)).limit(1);
  return v?.name ?? key.replace(/^(name|iban):/, '');
}
