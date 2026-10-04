import { and, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { accounts, commitments, incomeSources, merchantAliases, merchantRules, purchases, storePairDecisions, storeVariants, transactions } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { displayNameFrom, merchantKey } from '@/normalise/merchant';

// Shops repair (spec Part 3.1): rows keyed by the old card-line reader ("name:BEA GOOGLE PAY LIDL VEGHEL NR …") from any
// source — migration 0022 reopened only unfiled camt rows — get today's key and name. The owner's category stays;
// every reference to the old key (aliases, spellings, pair answers, rules, fixed costs, income, orders, store
// settings) moves to the new key, the owner's own (manual) choices winning. The references of an old key move before
// its rows do, so an interrupted run leaves rows on the old key and the next run finishes them. At most
// MAX_KEYS_PER_RUN old keys per call keep one sync step bounded; the marker is set once nothing is left.
export const REKEY_MARKER = 'stores.rekey.v1';
export const MAX_KEYS_PER_RUN = 500;
const LEGACY = /^name:(BEA|ECOM|GEA|BETAALPAS)\b|GOOGLE PAY|APPLE PAY|\bNR [0-9A-Z]+\b/;
export const isLegacyCardKey = (key: string) => LEGACY.test(key);

export async function rekeyCardRows(db: Db, opts: { maxKeys?: number } = {}): Promise<{ rows: number; keys: number }> {
  if ((await getSetting<string>(db, REKEY_MARKER)) === 'done') return { rows: 0, keys: 0 };
  const max = opts.maxKeys ?? MAX_KEYS_PER_RUN;
  const ownIbans = (await db.select({ iban: accounts.iban }).from(accounts)).map((a) => a.iban).filter((i): i is string => !!i);
  const k = transactions.merchantKey;
  // A deliberate full scan (no index serves these LIKEs): it runs only until the marker is set, once in practice.
  const candidates = await db.select({ id: transactions.id, key: k, iban: transactions.counterpartyIban, name: transactions.counterpartyName, desc: transactions.descriptionRaw })
    .from(transactions).where(or(like(k, 'name:%BEA %'), like(k, 'name:ECOM %'), like(k, 'name:GEA %'), like(k, '%GOOGLE PAY%'), like(k, '%APPLE PAY%'), like(k, 'name:BETAALPAS%'), like(k, '% NR %')));
  // Old key -> its rows. Every row gets its own new key, but the old key's references (aliases, rules, fixed costs …) move
  // to ONE key: the one most of its rows got, the alphabetically first on a tie, so the result never depends on row order.
  const rowsOf = new Map<string, [number, string, string][]>();
  for (const c of candidates) {
    if (!isLegacyCardKey(c.key)) continue;
    const input = { counterpartyIban: c.iban, counterpartyName: c.name, descriptionRaw: c.desc, ownIbans };
    const key = merchantKey(input);
    if (key === c.key || isLegacyCardKey(key)) continue;
    (rowsOf.get(c.key) ?? rowsOf.set(c.key, []).get(c.key)!).push([c.id, key, displayNameFrom(input)]);
  }
  const target = (ident: [number, string, string][]) => {
    const n = new Map<string, number>();
    for (const [, key] of ident) n.set(key, (n.get(key) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
  };
  const batch = [...rowsOf].slice(0, max);
  // A manual rule's name stays on its rows (as postProcess wrote it); a row a fixed cost or income claimed keeps its name too.
  const named = new Set((await db.select({ k: merchantRules.merchantKey }).from(merchantRules).where(and(eq(merchantRules.source, 'manual'), inArray(merchantRules.merchantKey, batch.map(([from]) => from))))).map((r) => r.k));
  for (const [from, ident] of batch) await moveKey(db, from, target(ident));
  // The rows in one statement (display names differ per row; UPDATE … FROM json_each, as in postProcess); a null name keeps the row's.
  const ident = batch.flatMap(([from, rows]) => rows.map(([id, key, name]) => [id, key, named.has(from) ? null : name]));
  if (ident.length) await db.run(sql`UPDATE transactions SET merchant_key = json_extract(j.value, '$[1]'),
    display_name = CASE WHEN commitment_id IS NOT NULL OR income_source_id IS NOT NULL OR json_extract(j.value, '$[2]') IS NULL THEN display_name ELSE json_extract(j.value, '$[2]') END
    FROM json_each(${JSON.stringify(ident)}) j WHERE transactions.id = json_extract(j.value, '$[0]')`);
  if (rowsOf.size <= max) await setSetting(db, REKEY_MARKER, 'done');
  return { rows: ident.length, keys: batch.length };
}

const ALIAS_RANK = { manual: 3, link: 2, ai: 1 } as const;

/**
 * Every reference to `from` now names `to`. Where `to` already has its own, the owner's (manual) one wins; between
 * equals `to` keeps its own. Safe to repeat: a second call finds nothing on `from`. Not wrapped in a transaction: the
 * native expo-sqlite driver cannot BEGIN through drizzle and web ignores it (see data/demo/seed.ts), so each statement
 * is idempotent and a run stopped halfway is finished by the next one (tested).
 */
export async function moveKey(db: Db, from: string, to: string): Promise<void> {
  // Aliases (manual > link > ai). An alias of `to` onto itself is dropped.
  await db.delete(merchantAliases).where(and(eq(merchantAliases.aliasKey, from), eq(merchantAliases.merchantKey, to)));
  const [fa] = await db.select().from(merchantAliases).where(eq(merchantAliases.aliasKey, from));
  const [ta] = await db.select().from(merchantAliases).where(eq(merchantAliases.aliasKey, to));
  if (fa && (!ta || ALIAS_RANK[fa.source] > ALIAS_RANK[ta.source])) {
    if (ta) await db.delete(merchantAliases).where(eq(merchantAliases.aliasKey, to));
    await db.update(merchantAliases).set({ aliasKey: to }).where(eq(merchantAliases.aliasKey, from));
  } else if (fa) await db.delete(merchantAliases).where(eq(merchantAliases.aliasKey, from));
  await db.update(merchantAliases).set({ merchantKey: to }).where(eq(merchantAliases.merchantKey, from));
  await db.delete(merchantAliases).where(and(eq(merchantAliases.aliasKey, to), eq(merchantAliases.merchantKey, to))); // `to` was aliased onto `from`
  await db.run(sql`UPDATE OR IGNORE store_variants SET alias_key = ${to} WHERE alias_key = ${from}`);
  await db.delete(storeVariants).where(eq(storeVariants.aliasKey, from));
  // Pair decisions (the owner's own answers): (from, x) becomes (to, x), re-ordered for a_key < b_key. If (to, x) already
  // exists it stays, unless the moved one is manual and it is not. A pair of `to` with itself is dropped.
  const onFrom = or(eq(storePairDecisions.aKey, from), eq(storePairDecisions.bKey, from));
  const moved = await db.select().from(storePairDecisions).where(onFrom);
  await db.delete(storePairDecisions).where(onFrom);
  for (const d of moved) {
    const other = d.aKey === from ? d.bKey : d.aKey;
    if (other === to) continue;
    const [aKey, bKey] = to < other ? [to, other] : [other, to];
    const [has] = await db.select().from(storePairDecisions).where(and(eq(storePairDecisions.aKey, aKey), eq(storePairDecisions.bKey, bKey)));
    if (has && !(d.source === 'manual' && has.source !== 'manual')) continue;
    await db.insert(storePairDecisions).values({ ...d, aKey, bKey }).onConflictDoUpdate({ target: [storePairDecisions.aKey, storePairDecisions.bKey], set: { same: d.same, source: d.source, confidence: d.confidence, answered: d.answered, createdAt: d.createdAt } });
  }
  // Rules: a manual old rule replaces a non-manual new one or takes the free key; any other old rule goes (the new key
  // is filed afresh). A fixed cost or income pointing at the dropped rule then points at the kept one.
  const [rule] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, from));
  if (rule) {
    const [has] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, to));
    const ruleWins = rule.source === 'manual' && has?.source !== 'manual';
    const [winner, loser] = ruleWins ? [rule, has] : [has, rule];
    if (loser) {
      await db.update(commitments).set({ merchantRuleId: winner?.id ?? null }).where(eq(commitments.merchantRuleId, loser.id));
      await db.update(incomeSources).set({ merchantRuleId: winner?.id ?? null }).where(eq(incomeSources.merchantRuleId, loser.id));
      await db.delete(merchantRules).where(eq(merchantRules.id, loser.id));
    }
    if (ruleWins) await db.update(merchantRules).set({ merchantKey: to }).where(eq(merchantRules.id, rule.id));
  }
  await db.update(commitments).set({ merchantKey: to }).where(eq(commitments.merchantKey, from));
  await db.update(incomeSources).set({ merchantKey: to }).where(eq(incomeSources.merchantKey, from));
  await db.update(purchases).set({ merchantKey: to }).where(eq(purchases.merchantKey, from));
  // Store settings are `store.<kind>.<key>` (excluded, payeeType, nameBy, nameAsked, …): the old key's suffix becomes
  // the new key; a setting the new key already has wins and the old one is dropped.
  const ofFrom = sql`key LIKE 'store.%' AND substr(key, -length(${from}) - 1) = '.' || ${from}`;
  await db.run(sql`UPDATE OR IGNORE settings SET key = substr(key, 1, length(key) - length(${from})) || ${to} WHERE ${ofFrom}`);
  await db.run(sql`DELETE FROM settings WHERE ${ofFrom}`);
  // Aliases never chain: `to` may now alias a store (its own, or the one `from` joined), and what pointed at `to` follows it.
  const [joined] = await db.select({ to: merchantAliases.merchantKey }).from(merchantAliases).where(eq(merchantAliases.aliasKey, to));
  if (joined) await db.update(merchantAliases).set({ merchantKey: joined.to }).where(eq(merchantAliases.merchantKey, to));
}
