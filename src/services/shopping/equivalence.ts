import type { Db } from '@/data/db';
import { OWNER_VERDICT, saveVerdicts, verdictsFor, type VerdictRow } from '@/data/repos/shopping';
import { engineFor } from '@/integrations/ai/route';
import { band, classifyBatched, partialAnswers, type Answer, type YesNoAnswer } from '@/integrations/classifier';
import { log } from '@/lib/log';
import { itemNorm } from '@/normalise/item';
import type { Quote } from '@/engine/priceTypes';
import { basisOf, isPiece, lineSize, ownPack, sameSize, type Basis, type Pack, type Wanted } from './packs';
import { EQUIVALENCE_VERSION, MAX_EQUIVALENCE_PAIRS, PRODUCT_EQUIVALENCE_TASK, equivalenceQuestion } from './shoppingQuestions';

// Is what a shop sells the product on the list? Exact name and size need no question; the rest go to the classifier
// (names and sizes only), banded: act -> use, ask -> alternative, else drop. Without a classifier only the exact match counts,
// and the owner's own receipts, which are never asked about.

export type { Wanted };
export type Judged = { quote: Quote; verdict: 'use' | 'alternative' | 'drop'; yes: number | null; /** An alternative only because nobody has judged it yet (readVerdicts). */ unjudged?: true; /** The owner said so (answers.ts). */ owner?: true };

export const exact = (w: Wanted, q: Quote) => itemNorm(w.name) === itemNorm(q.title) && w.unit === q.unit && w.sizeNorm === q.sizeNorm;
/** A receipt line was found by the list's own product or name, so it is that product. Its size still has to fit, within 2 % ("Cola 1,5 L"
 * finds "COLA 0,5L" too, because a name is matched without its size). */
function paid(w: Wanted, q: Quote): Judged['verdict'] {
  const size = lineSize(w);
  return !size || (q.unit === size.unit && q.sizeNorm != null && Math.abs(q.sizeNorm - size.sizeNorm!) <= size.sizeNorm! * 0.02) ? 'use' : 'alternative';
}
/** What needs no question, or null. A receipt line never gets one: its text does not leave the phone, and no verdict is kept for it. */
const settled = (w: Wanted, q: Quote): Judged['verdict'] | null => (q.kind === 'receipt' ? paid(w, q) : exact(w, q) ? 'use' : null);

/** The one shape of a verdict's key (the table's primary key): '' and -1 stand for a missing unit and size. */
const verdictKey = (v: { wantedNorm: string; store: string; titleNorm: string; unit: string | null; sizeNorm: number | null }) => `${v.wantedNorm}|${v.store}|${v.titleNorm}|${v.unit ?? ''}|${v.sizeNorm ?? -1}`;
const keyOf = (w: Wanted, q: Quote) => verdictKey(pairOf(w.name, q));
/** A wanted product and one that was found for it, as their verdict is kept. */
export const pairOf = (wanted: string, q: Quote): Pick<VerdictRow, 'wantedNorm' | 'store' | 'titleNorm' | 'unit' | 'sizeNorm'> => ({ wantedNorm: itemNorm(wanted), store: q.store, titleNorm: itemNorm(q.title), unit: q.unit ?? '', sizeNorm: q.sizeNorm ?? -1 });

/** What is known of a pair without a question: what the owner said of it, before anything else; the rules; the classifier's verdict (a pair judged once is never asked again, whatever the app did since). */
async function known(db: Db, wanted: Map<number, Wanted>, found: Map<number, Quote[]>): Promise<(w: Wanted, q: Quote) => Pick<Judged, 'verdict' | 'owner'> | null> {
  const norms = [...new Set([...found.keys()].flatMap((id) => (wanted.has(id) ? [itemNorm(wanted.get(id)!.name)] : [])))];
  const rows = await verdictsFor(db, norms);
  const kept = new Map(rows.filter((r) => r.promptVersion === EQUIVALENCE_VERSION || r.promptVersion === OWNER_VERDICT).map((r) => [verdictKey(r), r]));
  return (w, q) => {
    const row = q.kind === 'receipt' ? undefined : kept.get(keyOf(w, q)); // a receipt line was never asked about, whatever a shop sells under its name
    if (row?.promptVersion === OWNER_VERDICT) return { verdict: row.verdict, owner: true };
    const verdict = settled(w, q) ?? row?.verdict;
    return verdict ? { verdict } : null;
  };
}

/** What a list's cached quotes count as, with no question asked: an exact product and a receipt line of the right size count, a pair judged before keeps its verdict, the rest is an alternative. */
export async function readVerdicts(db: Db, wanted: Map<number, Wanted>, found: Map<number, Quote[]>): Promise<Map<number, Judged[]>> {
  const kept = await known(db, wanted, found);
  const out = new Map<number, Judged[]>();
  for (const [id, quotes] of found) {
    const w = wanted.get(id);
    if (w) out.set(id, quotes.map((quote): Judged => {
      const k = kept(w, quote);
      return k ? { quote, yes: null, ...k } : { quote, verdict: 'alternative', yes: null, unjudged: true };
    }));
  }
  return out;
}

/**
 * Whether the answer about a product can change what a list costs (S-36). Not when its size is not compared with what is surely the product, nor
 * when that shop has the same size for no more, surely the product, nor when it has the owner's own pack and this is another size (S-43). A piece
 * beside packs by weight cannot be told before one of those has a price.
 */
function canMatter(q: Quote, right: Quote[], basis: Basis, own: Pack | null): boolean {
  if (own && sameSize(q, own) === false && right.some((r) => r.store === q.store && (r.sourceId === q.sourceId || r.kind === 'app') && sameSize(r, own))) return false;
  const open = !basis.pack || isPiece(basis.pack) || (isPiece(q) && basis.price == null);
  if (!open && !basis.counts(q)) return false;
  return q.offer != null || !right.some((r) => r.store === q.store && r.sourceId === q.sourceId && r.unit === q.unit && r.sizeNorm === q.sizeNorm && r.priceCents <= q.priceCents);
}

export async function judgeEquivalence(db: Db, wanted: Map<number, Wanted>, found: Map<number, Quote[]>, deps: { fetch?: typeof fetch } = {}): Promise<Map<number, Judged[]>> {
  const out = new Map<number, Judged[]>();
  const kept = await known(db, wanted, found);
  const asked: { w: Wanted; quote: Quote; slot: Judged[]; at: number; matters: boolean; nth: number }[] = [];
  const nthOf = new Map<string, number>();
  /** The how-manieth question this is about one product at one shop's source, from 0; those that change nothing are counted apart. */
  const nth = (id: number, q: Quote, matters: boolean) => { const k = `${id}|${q.store}|${q.sourceId}|${matters}`; const n = nthOf.get(k) ?? 0; nthOf.set(k, n + 1); return n; };
  for (const [id, quotes] of found) {
    const w = wanted.get(id);
    if (!w) continue;
    const list: Judged[] = quotes.map((quote) => ({ quote, verdict: 'drop', yes: null, ...kept(w, quote) }));
    out.set(id, list);
    const right = list.filter((j) => j.verdict === 'use').map((j) => j.quote);
    const basis = basisOf(w, right, (q) => q.priceCents, w.byQuantity), own = ownPack(w, !!w.byQuantity);
    quotes.forEach((q, at) => {
      if (kept(w, q)) return;
      const matters = canMatter(q, right, basis, own);
      asked.push({ w, quote: q, slot: list, at, matters, nth: nth(id, q, matters) });
    });
  }
  // First what can change something; of that the first quote of every product, shop and source, then every second one, and so on: asked product by
  // product, a list of 12 had its questions used up by the first three or four products, and the rest had no counted price. The surplus keeps its rule verdict.
  const pairs = asked.sort((a, b) => Number(b.matters) - Number(a.matters) || a.nth - b.nth).slice(0, MAX_EQUIVALENCE_PAIRS);
  if (!pairs.length || (await engineFor(db, PRODUCT_EQUIVALENCE_TASK)) !== 'classifier') return out;

  const side = (name: string, unit: string | null, size: number | null) => ({ name, unit, size });
  const items = pairs.map((p) => ({ state: { wanted: side(p.w.name, p.w.unit, p.w.sizeNorm), found: { title: p.quote.title, unit: p.quote.unit, size: p.quote.sizeNorm } }, questions: (path: string) => ({ [path]: equivalenceQuestion(path) }) }));
  const keep = async (answers: Record<string, Answer>) => {
    const fresh: Parameters<typeof saveVerdicts>[1] = [];
    const at = new Date().toISOString();
    for (const [path, a] of Object.entries(answers)) {
      const p = pairs[Number(path.slice(1))];
      const level = band(PRODUCT_EQUIVALENCE_TASK, (a as YesNoAnswer).yes);
      const verdict = level === 'act' ? 'use' : level === 'ask' ? 'alternative' : 'drop';
      p.slot[p.at] = { quote: p.quote, verdict, yes: (a as YesNoAnswer).yes };
      fresh.push({ ...pairOf(p.w.name, p.quote), verdict, yes: (a as YesNoAnswer).yes, promptVersion: EQUIVALENCE_VERSION, judgedAt: at });
    }
    // two quotes can be the same pair (two sources): the last answer is kept
    await saveVerdicts(db, [...new Map(fresh.map((r) => [verdictKey(r), r])).values()]);
  };
  try {
    await keep(await classifyBatched(db, { task: PRODUCT_EQUIVALENCE_TASK, promptVersion: EQUIVALENCE_VERSION }, items, (_, i) => `e${i}`, { fetch: deps.fetch }));
  } catch (e) {
    log.warn('shopping: classifier productEquivalence failed, using the rule', String(e).slice(0, 120)); // every pair without an answer keeps its rule verdict and no saved verdict, so it is asked again
    await keep(partialAnswers(e)).catch(() => undefined); // the requests that did answer are kept
  }
  return out;
}
