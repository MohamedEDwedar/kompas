import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { setWordLink, wordLink } from '@/data/repos/shopping';
import { chainOf, storeLabel } from '@/data/repos/products';
import { engineFor } from '@/integrations/ai/route';
import { band, classify } from '@/integrations/classifier';
import { log } from '@/lib/log';
import { nameNorm } from '@/normalise/item';
import { jaroWinkler } from '@/normalise/similarity';
import { LIST_WORD_NONE, LIST_WORD_TASK, LIST_WORD_VERSION, MAX_CANDIDATES, PICK_SHOWN, RULE_LINK_SIMILARITY, listWordQuestion } from './shoppingQuestions';

// Smart adding: what the owner types is matched against their own products, in SQL first (a bounded pre-filter, never
// every product in JS), then by similarity; the classifier decides only among the few that remain.

export interface Candidate { productId: number; canonicalName: string; nameEn: string | null; nameAr: string | null; unit: 'kg' | 'l' | 'pc' | null; lastStore: string | null; lastBought: string | null; score: number }
export type AddResult = { kind: 'linked'; productId: number } | { kind: 'pick'; options: Candidate[] } | { kind: 'free' };

const PREFILTER_LIMIT = 50;
const MAX_TOKENS = 4;
const RECENCY_MAX = 0.03; // a purchase today adds this much to the similarity, fading to nothing over RECENCY_DAYS
const RECENCY_DAYS = 180;

// nameNorm strips non-Latin letters (Arabic): fall back to the plain lowercase text then.
const norm = (s: string) => nameNorm(s) || s.trim().toLowerCase();
const likeOf = (tok: string) => `%${tok.replace(/[\\%_]/g, '\\$&')}%`;

/** Up to `max` of the owner's products that the typed word may mean, best first. Two statements: pre-filter and history. */
export async function productCandidates(db: Db, typed: string, max = MAX_CANDIDATES): Promise<Candidate[]> {
  const typedNorm = norm(typed);
  if (!typedNorm) return [];
  const tokens = typedNorm.split(' ').filter((t) => t.length >= 2).slice(0, MAX_TOKENS);
  const likes = (tokens.length ? tokens : [typedNorm]).map(likeOf);
  // ponytail: a contains-LIKE cannot use an index, so SQLite scans products (thousands, inside SQL); FTS5 if it ever shows.
  // An accented Dutch name ("crème") matches its unaccented token only through the alias table (already normalised).
  const anyLike = (col: string): SQL => sql.join(likes.map((l) => sql`${sql.raw(col)} like ${l} escape '\\'`), sql` or `);
  type V = [number, string, string | null, string | null, 'kg' | 'l' | 'pc' | null, string | null];
  const rows = (await db.values<V>(sql`
    select p.id, p.canonical_name, p.name_en, p.name_ar, p.unit, null from products p
      where ${anyLike('lower(p.canonical_name)')} or ${anyLike('lower(p.name_en)')} or ${anyLike('p.name_ar')}
    union all
    select p.id, p.canonical_name, p.name_en, p.name_ar, p.unit, a.name_norm from product_aliases a join products p on p.id = a.product_id
      where ${anyLike('a.name_norm')}
    limit ${PREFILTER_LIMIT}`)) as unknown as V[];

  const best = new Map<number, Candidate>();
  for (const [productId, canonicalName, nameEn, nameAr, unit, alias] of rows) {
    const names = [canonicalName, nameEn, nameAr, alias].filter((n): n is string => !!n);
    const score = Math.max(...names.map((n) => jaroWinkler(typedNorm, norm(n))));
    const have = best.get(productId);
    if (!have || score > have.score) best.set(productId, { productId, canonicalName, nameEn, nameAr, unit, lastStore: null, lastBought: null, score });
  }
  if (!best.size) return [];

  // Recency: one grouped statement over receipt_items_product_idx, only for the 2 x max most similar (a product's lines
  // are many); the bare columns come from the latest row.
  const top = new Map([...best].sort((a, b) => b[1].score - a[1].score).slice(0, max * 2));
  type H = [number, string, string, string];
  const hist = (await db.values<H>(sql`
    select ri.product_id, max(r.purchased_at), r.source, r.merchant from receipt_items ri join receipts r on r.id = ri.receipt_id
      where ri.product_id in (${sql.join([...top.keys()].map((i) => sql`${i}`), sql`, `)}) group by ri.product_id`)) as unknown as H[];
  const now = Date.now();
  for (const [productId, at, source, merchant] of hist) {
    const c = top.get(productId)!;
    c.lastBought = at.slice(0, 10);
    c.lastStore = storeLabel(chainOf(source, merchant));
    c.score += RECENCY_MAX * Math.max(0, 1 - Math.max(0, now - Date.parse(at)) / 86_400_000 / RECENCY_DAYS);
  }
  return [...top.values()].sort((a, b) => b.score - a.score || a.productId - b.productId).slice(0, max);
}

/** Without a classifier: one candidate this close is the product; several, or less close, are the owner's pick. */
function byRule(cands: Candidate[]): AddResult {
  const close = cands.filter((c) => c.score >= RULE_LINK_SIMILARITY);
  return close.length === 1 ? { kind: 'linked', productId: close[0].productId } : { kind: 'pick', options: cands.slice(0, PICK_SHOWN) };
}

/**
 * A typed word -> its product. A remembered link first; else the candidates, decided by the classifier
 * (band('listWord')) or, without one, by similarity. Never throws for the classifier: a failure falls back to the rule.
 */
export async function resolveTyped(db: Db, typed: string, deps: { fetch?: typeof fetch } = {}): Promise<AddResult> {
  const word = norm(typed);
  if (!word) return { kind: 'free' };
  const link = await wordLink(db, word);
  if (link) return { kind: 'linked', productId: link.productId };
  const cands = await productCandidates(db, typed);
  if (!cands.length) return { kind: 'free' };
  if ((await engineFor(db, LIST_WORD_TASK)) !== 'classifier') return byRule(cands);

  const id = 'word_0';
  try {
    const facts = cands.map((c) => ({ name: c.canonicalName, unit: c.unit, lastStore: c.lastStore, lastBought: c.lastBought }));
    const answers = await classify(db, { task: LIST_WORD_TASK, promptVersion: LIST_WORD_VERSION, state: { [id]: { typed: typed.trim(), candidates: facts } }, questions: { [id]: listWordQuestion(id, facts) } }, { fetch: deps.fetch });
    const a = answers[id];
    const picked = a.choice === LIST_WORD_NONE ? -1 : Number(a.choice.slice(1));
    const level = band(LIST_WORD_TASK, a.confidence);
    if (picked < 0 || level === 'ignore') return { kind: 'free' };
    if (level === 'act') {
      await setWordLink(db, word, cands[picked].productId, 'ai', a.confidence);
      return { kind: 'linked', productId: cands[picked].productId };
    }
    return { kind: 'pick', options: [cands[picked], ...cands.filter((_, i) => i !== picked)].slice(0, PICK_SHOWN) };
  } catch (e) {
    log.warn('shopping: classifier listWord failed, using the rule', String(e).slice(0, 120));
    return byRule(cands);
  }
}
