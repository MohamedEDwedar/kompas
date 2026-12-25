import { priceFor } from '@/engine/offers';
import type { Offer, Quote } from '@/engine/priceTypes';
import { fakeQuote } from '@/integrations/prices/testing';
import { byQuantity, costOfPack, take, untrue, type Cost } from '@/test-utils/shoppingTruth';
import type { Judged, Wanted } from '../equivalence';
import { buildPriceModel, type StoreLine } from '../prices';

// Clarity C11, fix rounds 1 and 2: made-up lists through the whole model, from the quotes to what is named: units, packs, quantities, offers
// with a condition or a last day, products a shop sells by the piece where another sells them by weight, or by the number in one bag and by weight in the next, sizes nobody can read (at one shop
// or at all), products a shop lacks, has another product for or was not asked about, and products nobody judged yet. What the model names
// is worked out again here, twice: once in a world where every doubt has been settled by chance, with a truth that knows nothing of the model
// (S-44), and once from the quotes in the plainest way there is, with every guess and every unknown size at its worst.
const DAY = '2026-10-05';
type Item = { id: number; qty: number; unit: Quote['unit'] };
interface Case { items: Item[]; judged: Map<number, Judged[]>; wanted: Map<number, Wanted>; blocked: Map<number, Set<string>>; complete: boolean; stores: string[] }

/** A seeded generator (mulberry32): the same lists on every run. */
function random(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function anyCase(next: () => number): Case {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
  const stores = ['a', 'b', 'c', 'd'].slice(0, 2 + Math.floor(next() * 3));
  const level = new Map(stores.map((s) => [s, 0.8 + next() * 0.4]));
  const when = () => pick([{ validFrom: null, validUntil: null }, { validFrom: null, validUntil: '2026-10-05' }, { validFrom: null, validUntil: '2026-10-04' }, { validFrom: '2026-10-06', validUntil: null }]);
  const offer = (cents: number): Offer | undefined => (next() < 0.75 ? undefined : pick<Offer>([
    { kind: 'percent', percent: 25, text: '25% korting', ...when() }, { kind: 'x_for_y', x: 2, yCents: Math.round(cents * 1.6), text: '2 voor', ...when() },
    { kind: 'nth_half', text: '2e halve prijs', ...when() }, { kind: 'n_plus_m', n: 1, m: 1, text: '1+1 gratis', ...when() }, { kind: 'fixed_price', priceCents: Math.round(cents * 0.7), text: 'nu', ...when() },
  ]));
  const out: Case = { items: [], judged: new Map(), wanted: new Map(), blocked: new Map(), complete: next() > 0.1, stores };
  const count = 1 + Math.floor(next() * 9);
  for (let id = 1; id <= count; id++) {
    const unit = pick<Quote['unit']>([null, null, null, 'pc', 'kg', 'l']);
    const measure = unit === 'kg' || unit === 'l' ? unit : pick<Quote['unit']>(['kg', 'kg', 'l', 'l', 'pc', 'pc', 'pc', null]); // null: the size can be read at no shop
    const size = pick([0.25, 0.4, 0.5, 1, 1, 1.5]);
    const base = 80 + Math.floor(next() * 1200);
    out.items.push({ id, unit, qty: unit === 'kg' || unit === 'l' ? Math.round((0.2 + next() * 2.3) * 10) / 10 : 1 + Math.floor(next() * 4) });
    if (next() < 0.3 && measure) out.wanted.set(id, { name: 'x', unit: measure, sizeNorm: size });
    const bags = (measure === 'kg' || measure === 'l') && next() < 0.2; // also sold as "6 stuks": nobody knows what those weigh
    const quote = (store: string, over: Partial<Quote> = {}): Quote => {
      const own = next() < 0.8 ? size : pick([0.25, 0.4, 0.5, 1, 1.5, 2]);
      const priceCents = Math.max(10, Math.round((base * own * level.get(store)! * (0.9 + next() * 0.2)) / size));
      if ((measure === 'kg' || measure === 'l') && next() < 0.08) { // "per stuk": a loaf, or one banana
        const cents = next() < 0.7 ? priceCents : Math.max(10, Math.round(priceCents * 0.15));
        return fakeQuote(store, 'x', { priceCents: cents, sizeNorm: 1, unit: 'pc', offer: offer(cents) });
      }
      if (bags && next() < 0.6) return fakeQuote(store, 'x', { priceCents, sizeNorm: 6, unit: 'pc', offer: offer(priceCents) });
      return fakeQuote(store, 'x', { priceCents, sizeNorm: measure && own, unit: measure, offer: offer(priceCents), ...over });
    };
    const rows: Judged[] = [];
    for (const s of stores) {
      if (next() < 0.1) {
        if (next() < 0.3) rows.push({ quote: quote(s), verdict: 'alternative', yes: 0.6 });
        else if (next() < 0.5) rows.push({ quote: quote(s), verdict: 'alternative', yes: null, unjudged: true });
        else if (!out.complete && next() < 0.5) out.blocked.set(id, (out.blocked.get(id) ?? new Set()).add(s));
        continue;
      }
      rows.push({ quote: quote(s, next() < 0.03 ? { sizeNorm: null, unit: null } : {}), verdict: 'use', yes: null });
      if (next() < 0.3) rows.push({ quote: quote(s), verdict: 'use', yes: null });
      if (next() < 0.05) rows.push({ quote: { ...quote(s), kind: 'file', sourceId: 'file', title: next() < 0.5 ? 'x' : 'y' }, verdict: 'use', yes: null }); // the price file, with a pack the shop's app gave too or not
      if (next() < (s === 'a' ? 0.12 : 0.05)) rows.push({ quote: quote(s), verdict: 'alternative', yes: null, unjudged: true });
      if (next() < 0.05) rows.push({ quote: quote(s), verdict: 'alternative', yes: 0.6 });
    }
    out.judged.set(id, rows);
  }
  return out;
}

// ---- the same, worked out plainly -----------------------------------------------------------------------------------------

const byWeight = (q: Quote, it: Item) => (it.unit === 'kg' || it.unit === 'l') && q.unit === it.unit && q.sizeNorm != null;
/** `each`: what a pack is taken to hold when nobody knows, for an item in kilos or litres. */
const packs = (q: Quote, it: Item, each: number | undefined) => Math.ceil((byWeight(q, it) ? it.qty / q.sizeNorm! : it.qty / (each ?? 1)) - 1e-9);
/** What is paid at the till. */
const till = (q: Quote, it: Item, each: number | undefined) => priceFor(q, packs(q, it, each), DAY).cents;
/** What the line shows: goods by the kilo by weight, everything else at the till. */
const shown = (q: Quote, it: Item, each: number | undefined) => (byWeight(q, it) && it.unit === 'kg' && q.sizeNorm === 1 ? priceFor(q, it.qty, DAY, 'kg').cents : till(q, it, each));
const plain = (q: Quote): Quote => ({ ...q, offer: undefined });
const middle = (xs: number[]): number | undefined => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

type Way = 'shown' | 'till' | 'unit';
const WAYS = ['shown', 'till', 'unit'] as const;
interface Bound { low: number; mid: number; high: number }
interface Plain { /** The item, by the pack when it asks for kilos and nobody sells it so. */ item: Item; /** The size products are compared at; undefined when nobody can read one. */ size: number | undefined; /** The same for an item in kilos or litres: so much is in a pack of which nobody knows it. */ each: number | undefined; /** The owner's own size: usual, or in the words. Not for an item in kilos or litres, which asks for a quantity. */ own: number | null; /** Whether a product is one of those that are compared. */ counts: (q: Quote) => boolean; /** Of some products the one nearest to the size, then the cheapest on the shelf. */ nearest: (qs: Quote[]) => Quote; /** Whether a pack has the owner's own size, within 5 %; null when nobody knows what is in it. */ mine: (q: Quote) => boolean | null; loose: (q: Quote) => boolean; cost: (q: Quote, way: Way) => Bound }
/** An item's products: which are compared, and between which amounts as much as the list asks for costs. */
function plainly(c: Case, it: Item): Plain {
  const use = c.judged.get(it.id)!.filter((j) => j.verdict === 'use').map((j) => j.quote);
  const sized = use.filter((q) => q.sizeNorm != null), weighed = sized.some((q) => q.unit !== 'pc');
  const usual = c.wanted.get(it.id);
  // the size products are compared at: the usual one, else the middle one of what counts; one piece says nothing beside weights. The unit: what an
  // item in kilos or litres asks for, when anybody sells it so, else that of most products
  const told = sized.filter((q) => !(weighed && q.unit === 'pc' && q.sizeNorm === 1)), number = (u: Quote['unit']) => told.filter((q) => q.unit === u).length;
  const unit = (it.unit === 'kg' || it.unit === 'l') && number(it.unit) > 0 ? it.unit : usual?.unit ?? (['kg', 'l', 'pc'] as const).reduce((a, b) => (number(b) > number(a) ? b : a), number('kg') + number('l') + number('pc') ? 'kg' : 'pc');
  const size = (usual?.unit === unit ? usual.sizeNorm : null) ?? middle(told.filter((q) => q.unit === unit).map((q) => q.sizeNorm!));
  const each = it.unit === unit && unit !== 'pc' ? size : undefined;
  // for a quantity any size of pack will do
  const near = (q: Quote) => q.unit === unit && ((unit !== 'pc' && it.unit === unit) || (q.sizeNorm! >= size! / 2 && q.sizeNorm! <= size! * 2));
  const price = middle(use.filter((q) => size != null && q.sizeNorm != null && near(q)).map((q) => till(plain(q), it, each)));
  /** One piece that costs about what the packs by weight cost is such a pack, and the other way round; what is in it is not known. */
  const loose = (q: Quote) => (unit !== 'pc' ? q.unit === 'pc' && q.sizeNorm === 1 : size === 1 && (q.unit === 'kg' || q.unit === 'l')) && price != null && till(plain(q), it, each) >= price / 2 && till(plain(q), it, each) <= price * 2;
  const far = (q: Quote) => (size != null && q.sizeNorm != null && q.unit === unit ? Math.abs(q.sizeNorm - size) : q.sizeNorm != null ? 100 : 200);
  const own = usual?.sizeNorm != null && it.unit !== 'kg' && it.unit !== 'l' ? usual.sizeNorm : null;
  return {
    item: it.unit === unit ? it : { ...it, unit: null }, size, each, own, mine: (q) => (own == null || q.sizeNorm == null || q.unit !== unit ? null : Math.abs(q.sizeNorm - own) <= own * 0.05 + 1e-9),
    loose, nearest: (qs) => [...qs].sort((a, b) => far(a) - far(b) || a.priceCents - b.priceCents)[0], counts: (q) => size == null || q.sizeNorm == null || near(q) || loose(q),
    cost: (q, way) => {
      const paid = way === 'shown' ? shown(q, it, each) : till(q, it, each);
      const unknown = q.sizeNorm == null || (!byWeight(q, it) && (size == null || loose(q))); // then nobody knows either how many packs a kilo takes
      const about = way === 'unit' ? (paid * it.qty) / (packs(q, it, each) * (each ?? 1)) : paid;
      if (unknown && (it.unit === 'kg' || it.unit === 'l')) return { low: 0, mid: about, high: Infinity }; // any size is compared there, so it can hold anything (S-68)
      if (unknown && way === 'unit') return { low: about / 2, mid: about, high: about * 2 };
      if (way !== 'unit') return { low: paid, mid: paid, high: paid };
      const much = (paid * (byWeight(q, it) ? it.qty : it.qty * size!)) / (packs(q, it, each) * q.sizeNorm!);
      return { low: much, mid: much, high: much };
    },
  };
}

/** An older price of a pack that the shop's own app gave as well. */
const replaced = (q: Quote, all: Judged[]) => q.kind === 'file' && all.some((j) => j.verdict === 'use' && j.quote.kind === 'app' && j.quote.store === q.store && j.quote.title === q.title && j.quote.sizeNorm === q.sizeNorm && j.quote.unit === q.unit);
/** Between which amounts an item can cost at each shop, one way: a real price is what it is, or what another product of that shop costs that is cheaper at the till and for as much. `by`: by how many cents, because the model counts in whole cents. */
function bounds(c: Case, it: Item, p: Plain, lines: StoreLine[], way: Way, by = 1): Map<string, Bound> {
  const real = lines.filter((l) => !l.estimated);
  const out = new Map<string, Bound>();
  for (const l of real) {
    const own = p.cost(l.chosen, way);
    const less = c.judged.get(it.id)!.filter((j) => j.verdict !== 'drop' && j.quote.store === l.store && p.counts(j.quote) && !replaced(j.quote, c.judged.get(it.id)!) && !(p.mine(l.chosen) && p.mine(j.quote) === false) // where the shop has the owner's own size, another size is no doubt (S-43)
      && Math.round(p.cost(j.quote, 'till').low) < Math.round(p.cost(l.chosen, 'till').high) && Math.round(p.cost(j.quote, 'unit').low) < Math.round(p.cost(l.chosen, 'unit').high) - by);
    out.set(l.store, { ...own, low: Math.min(own.low, ...less.map((j) => p.cost(j.quote, way).low)) });
  }
  const lone = real.length === 1;
  const now = real.map((l) => p.cost(l.chosen, way).low), normal = real.map((l) => p.cost(plain(l.chosen), way).high);
  for (const l of lines) if (l.estimated) out.set(l.store, { low: Math.min(...now) * (lone ? 0.6 : 1), mid: l.cents, high: Math.max(...normal) * (lone ? 1.4 : 1) });
  return out;
}

test('through the whole model: the best shop is the cheapest at the till and for as much, and what is named is saved, whatever Kompas did not know', () => {
  const next = random(20261225), chance = random(44);
  const seen = { named: 0, namedOnGuess: 0, namedByWeight: 0, namedWithoutSize: 0, namedWithPiece: 0, withheld: 0, splits: 0, splitsWithGuess: 0, saves: 0, savesOnGuess: 0, savesWithWaiting: 0, notCheaper: 0, items: 0, itemsBySize: 0, itemsWithoutSize: 0, itemsByWeight: 0, itemsBesidePerhaps: 0, itemsWithheld: 0, clearItems: 0, unanswered: 0, perhaps: 0, pieces: 0, noSize: 0, cheaperPack: 0, keptSize: 0, clear: 0, trueBest: 0, trueSplit: 0, trueSaves: 0 };
  let namedOnOwnSize = 0; // although another shop has another size for less
  const failures = new Map<string, string[]>(); // by kind, so that one run shows them all
  for (let n = 0; n < 6000; n++) {
    const c = anyCase(next);
    const m = buildPriceModel(c.items, c.judged, 'a', DAY, c.wanted, { complete: c.complete, blocked: c.blocked });
    const fail = (what: string, items = '') => { const kind = what.replace(/[\d.]+/g, '#').replace(/\b[a-d]\b/g, 'x'); failures.set(kind, [...(failures.get(kind) ?? []), `list ${n}: ${what}${items}`]); };
    const priced = c.items.filter((it) => m.items.get(it.id)!.best);
    const line = (id: number, s: string) => m.items.get(id)!.lines.find((l) => l.store === s);
    const real = (id: number) => m.items.get(id)!.lines.filter((l) => !l.estimated);
    // each amount is rounded to a whole cent, and half or twice of it again
    const near = (way: Way) => (way === 'unit' ? 4 : 1) * priced.length + 1e-6;
    const plains = new Map(c.items.map((it) => [it.id, plainly(c, it)]));

    // no amount that nobody can pay, a total that is the sum of its lines, and a shop that has a product that is compared is not said to lack it
    for (const it of priced) for (const l of real(it.id)) if (l.cents !== shown(l.chosen, it, plains.get(it.id)!.each)) fail(`${l.store} shows ${l.cents}`);
    for (const t of m.totals) if (t.totalCents !== priced.reduce((a, it) => a + (line(it.id, t.store)?.cents ?? 0), 0)) fail(`${t.store} adds up to ${t.totalCents}`);
    for (const [id, shops] of c.blocked) for (const s of shops) if (line(id, s)) fail(`a guess for ${s} that was not asked about ${id}`);
    for (const it of c.items) {
      const p = plains.get(it.id)!, use = c.judged.get(it.id)!.filter((j) => j.verdict === 'use').map((j) => j.quote);
      for (const q of use) if (p.counts(q) && !real(it.id).some((l) => l.store === q.store)) fail(`${q.store} is said not to have ${it.id}`);
      for (const l of real(it.id)) if (!p.counts(l.chosen)) fail(`${l.store} counts a product of another size for ${it.id}`);
      // S-39: the pack nearest to the size, or one that is cheaper at the till and for as much; a size the owner chose stays
      for (const l of real(it.id)) {
        const own = use.filter((q) => q.store === l.store && q.sourceId === l.chosen.sourceId && p.counts(q)), first = p.nearest(own), kept = p.mine(first) === true;
        const less = (q: Quote, than: Quote, by: number) => WAYS.every((way) => { const x = p.cost(q, way), y = p.cost(than, way); return x.low === x.high && y.low === y.high && x.high < y.low - (way === 'unit' ? by : 0); });
        if (l.chosen !== first) { seen.cheaperPack++; if (!less(l.chosen, first, -1)) fail(`${l.store} is priced on a pack for ${it.id} that is not cheaper both ways`); }
        if (kept && !p.mine(l.chosen)) fail(`${l.store} is priced on another size than the usual one for ${it.id}`);
        const left = own.filter((q) => less(q, l.chosen, 1));
        if (left.some((q) => !kept || p.mine(q))) fail(`${l.store} has a pack for ${it.id} that is cheaper both ways`);
        if (kept && left.length) { seen.keptSize++; if (m.totals.some((t) => t.best && t.store !== l.store)) namedOnOwnSize++; }
      }
      if (real(it.id).some((l) => p.loose(l.chosen))) seen.pieces++;
      if (use.length > 1 && use.every((q) => q.sizeNorm == null)) seen.noSize++;
    }

    const top = m.totals.find((t) => t.best);
    const all = Object.fromEntries(WAYS.map((w) => [w, new Map(priced.map((it) => [it.id, bounds(c, it, plains.get(it.id)!, m.items.get(it.id)!.lines, w)]))])) as Record<Way, Map<number, Map<string, Bound>>>;
    // the truth: what nobody could read is somewhere between half and twice the size, or for an item in kilos or litres between a tenth and five times, half of what nobody judged or is "perhaps" the product is it, and a price
    // that is guessed is somewhere within its limits
    const luck = new Map<Quote, number>([...c.judged.values()].flat().map((j) => [j.quote, chance()]));
    const inside = (it: Item, q: Quote) => { const p = plains.get(it.id)!; return q.sizeNorm != null && !p.loose(q) && p.size != null ? q.sizeNorm : (p.size ?? 1) * (byQuantity(it) ? 0.1 + 4.9 * luck.get(q)! : 0.5 + 1.5 * luck.get(q)!); };
    const costly = (it: Item, q: Quote): Cost => costOfPack(q, inside(it, q), plains.get(it.id)!.item, plains.get(it.id)!.size ?? 1, DAY);
    const sells = new Map<string, Cost | null>(c.stores.flatMap((s) => c.items.map((it): [string, Cost | null] => {
      const p = plains.get(it.id)!, rows = c.judged.get(it.id)!;
      const right = rows.filter((j) => j.quote.store === s && p.counts(j.quote) && (j.verdict === 'use' || (j.verdict === 'alternative' && luck.get(j.quote)! < 0.5)) && !replaced(j.quote, rows)).map((j) => j.quote);
      const taken = take(right.map((q) => ({ of: q, size: inside(it, q), cost: costly(it, q) })), p.size ?? 1, p.own, byQuantity(p.item));
      const l = line(it.id, s);
      if (taken || !l?.estimated) return [`${it.id}|${s}`, taken?.cost ?? null];
      const at = chance(), within = (way: Way) => { const x = all[way].get(it.id)!.get(s)!; return x.low + (x.high - x.low) * at; };
      return [`${it.id}|${s}`, { till: within('till'), much: within('unit') }];
    })));
    /** The items of which a shop really asks something else than the model says. */
    const other = (rows: { it: Item; s: string | undefined; asks: Cost }[]) => rows.flatMap(({ it, s, asks }) => {
      const l = s && line(it.id, s), has = l && !l.estimated ? costly(it, l.chosen) : null, p = plains.get(it.id)!, euro = (x: Cost) => `${Math.round(x.till)}/${Math.round(x.much)}`;
      return has && has.till === asks.till && has.much === asks.much && !(l && (l.chosen.sizeNorm == null || p.loose(l.chosen))) ? [] : [`; ${it.id}: ${it.qty} ${it.unit}, size ${p.size}, own ${p.own}, ${s} ${l ? `${l.estimated ? 'guess ' : `${l.chosen.sizeNorm} ${l.chosen.unit} `}${l.cents}` : '-'}, really ${euro(asks)}`];
    }).join('');
    const shownAt = (it: Item, s: string): Cost => { const l = line(it.id, s)!; return l.estimated ? sells.get(`${it.id}|${s}`)! : costly(it, l.chosen); };
    const slack = 2 * priced.length + 1;
    if (top) {
      seen.trueBest++;
      for (const s of c.stores) if (s !== top.store) {
        const there = priced.map((it) => sells.get(`${it.id}|${s}`));
        if (there.some((x) => x == null)) continue; // it does not sell the whole list
        const short = untrue(0, there as Cost[], priced.map((it) => shownAt(it, top.store)));
        if (short > slack) fail(`${top.store} is called the best, and ${s} is really ${short} cheaper at the till and for as much`, `${other(priced.map((it, i) => ({ it, s, asks: there[i]! })))} | ${other(priced.map((it) => ({ it, s: top.store, asks: shownAt(it, top.store) })))}`);
      }
    }
    /** "Buying as in `ids` saves `cents`" on buying at `from`; what is not sold there would be bought where Kompas says it is cheapest. */
    const claim = (what: string, cents: number, ids: Record<string, number[]>, from: (id: number) => string | undefined) => {
      const rows = Object.entries(ids).flatMap(([s, its]) => its.map((id) => ({ it: c.items[id - 1], s }))).filter(({ it, s }) => from(it.id) !== s);
      const plan = rows.map(({ it, s }) => shownAt(it, s));
      const base = rows.map(({ it }, n) => sells.get(`${it.id}|${from(it.id)}`) ?? (real(it.id)[0].cents < line(it.id, rows[n].s)!.cents ? shownAt(it, real(it.id)[0].store) : plan[n]));
      const short = untrue(cents, base, plan);
      if (short > slack) fail(`${what} is said to save ${cents}, and that is ${short} too much`, `${other(rows.map(({ it }, i) => ({ it, s: from(it.id), asks: base[i] })))} | ${other(rows.map(({ it, s }, i) => ({ it, s, asks: plan[i] })))}`);
    };
    if (m.cheaper.split) { seen.trueSplit++; const one = new Map(Object.entries(m.plans.one_store.byStore).flatMap(([s, its]) => its.map((id): [number, string] => [id, s]))); claim('going to two shops', 200, m.plans.two_stores.byStore, (id) => one.get(id));
      // and on going to any single shop that really has all of it; what one of the two has for less than the list says, the owner buys there too
      const rows = Object.entries(m.plans.two_stores.byStore).flatMap(([at, ids]) => ids.map((id) => ({ it: c.items[id - 1], at })));
      for (const s of c.stores) {
        const there = rows.map(({ it }) => sells.get(`${it.id}|${s}`));
        if (there.some((x) => x == null)) continue;
        const plan = rows.map(({ it, at }, i): Cost => { const mine = shownAt(it, at), other = there[i]!; return at === s ? other : m.plans.two_stores.byStore[s] ? { till: Math.min(mine.till, other.till), much: Math.min(mine.much, other.much) } : mine; });
        const short = untrue(200, there as Cost[], plan);
        if (short > slack) fail(`two shops are called cheaper, and ${s} alone is ${short} too cheap for that`);
      } }
    for (const kind of ['one_store', 'two_stores', 'per_item'] as const) if (m.cheaper.plans[kind]) { seen.trueSaves++; claim(kind, 200, m.plans[kind].byStore, () => 'a'); }

    if (!c.complete) { seen.unanswered++; if (top || m.cheaper.split || Object.values(m.cheaper.plans).some((x) => x) || c.items.some((it) => m.items.get(it.id)!.named)) fail('named something with a question open'); }
    const sum = (way: Way, s: string, end: 'low' | 'high') => priced.reduce((a, it) => a + all[way].get(it.id)!.get(s)![end], 0);
    /** The least a shop can ask that has nothing for an item but products nobody judged yet. */
    const waiting = (way: Way, it: Item, s: string) => Math.min(Infinity, ...c.judged.get(it.id)!.filter((j) => j.verdict === 'alternative' && j.quote.store === s && plains.get(it.id)!.counts(j.quote)).map((j) => plains.get(it.id)!.cost(j.quote, way).low));
    const whole = c.stores.filter((s) => priced.length > 0 && priced.every((it) => line(it.id, s)));

    if (top) {
      seen.named++;
      if (top.estimated > 0) seen.namedOnGuess++;
      if (priced.some((it) => it.unit === 'kg' || it.unit === 'l')) seen.namedByWeight++;
      if (priced.some((it) => real(it.id).every((l) => l.chosen.sizeNorm == null))) seen.namedWithoutSize++;
      if (priced.some((it) => real(it.id).some((l) => plains.get(it.id)!.loose(l.chosen)))) seen.namedWithPiece++;
      if (whole.length < 2 || !whole.includes(top.store)) fail('the best has nothing beside it');
      for (const way of WAYS) {
        const mine = sum(way, top.store, 'high');
        for (const other of whole) if (other !== top.store && !(mine < sum(way, other, 'low') + near(way))) fail(`${top.store} is called the best and costs ${mine} (${way}), ${other} ${sum(way, other, 'low')}`);
        // a shop that lacks something only because nobody judged what it has there
        for (const s of c.stores.filter((x) => !whole.includes(x))) {
          const theirs = priced.reduce((a, it) => a + (line(it.id, s) ? all[way].get(it.id)!.get(s)!.low : waiting(way, it, s)), 0);
          if (theirs < Infinity) seen.perhaps++;
          if (!(mine < theirs + near(way))) fail(`${top.store} is called the best and costs ${mine} (${way}), ${s} perhaps ${theirs}`);
        }
      }
    } else if (c.complete && whole.length > 1 && m.totals[0].totalCents < m.totals[1].totalCents) seen.withheld++;
    // and it is not withheld without a reason: without a guess, a shop that is cheaper than every other one whatever is not known has to be named
    if (c.complete && whole.length > 1 && priced.length / c.items.length >= 0.7 && priced.every((it) => real(it.id).length === m.items.get(it.id)!.lines.length)) {
      const wide = Object.fromEntries(WAYS.map((w) => [w, new Map(priced.map((it) => [it.id, bounds(c, it, plains.get(it.id)!, m.items.get(it.id)!.lines, w, -1)]))])) as typeof all;
      const least = (way: Way, s: string) => priced.reduce((a, it) => a + (wide[way].get(it.id)!.get(s)?.low ?? waiting(way, it, s)), 0);
      const clear = whole.find((s) => WAYS.every((way) => c.stores.every((x) => x === s || sum(way, s, 'high') + 2 * near(way) < least(way, x))));
      if (clear) { seen.clear++; if (top?.store !== clear) fail(`${clear} is the cheapest whatever is not known, and is not named`); }
    }

    // S-61: the cheapest shop found for one item, by the truth and by the plain sums
    for (const it of priced) {
      const p = plains.get(it.id)!, x = m.items.get(it.id)!, at = x.best!.store, rows = c.judged.get(it.id)!, others = real(it.id).filter((l) => l.store !== at);
      const rivals = c.stores.filter((s) => s !== at && (others.some((l) => l.store === s) || (!line(it.id, s) && waiting('till', it, s) < Infinity)));
      const least = (by: typeof all, way: Way, s: string) => (line(it.id, s) ? by[way].get(it.id)!.get(s)!.low : waiting(way, it, s));
      const round = (way: Way) => (way === 'unit' ? 4 : 1) + 1e-6;
      /** An item in kilos or litres, and nobody knows how much a pack holds. */
      const vague = (q: Quote) => byQuantity(it) && p.counts(q) && p.cost(q, 'till').low < p.cost(q, 'till').high;
      if (x.named) {
        seen.items++;
        if (new Set(real(it.id).map((l) => l.chosen.sizeNorm)).size > 1) seen.itemsBySize++;
        if (x.best!.chosen.sizeNorm == null) seen.itemsWithoutSize++;
        if (byQuantity(it)) seen.itemsByWeight++;
        if (rivals.some((s) => rows.some((j) => j.verdict === 'alternative' && j.quote.store === s && p.counts(j.quote)))) seen.itemsBesidePerhaps++;
        if (real(it.id).some((l) => vague(l.chosen))) fail(`${at} is the cheapest found for ${it.id}, and nobody knows how much of it a pack holds`);
        if (!others.length) fail(`${at} is the cheapest found for ${it.id} beside nothing`);
        if (x.asks.some((a) => a.quote.store === at)) fail(`${at} is the cheapest found for ${it.id} beside its own question`);
        for (const s of rivals) {
          const there = sells.get(`${it.id}|${s}`), mine = shownAt(it, at), short = there ? untrue(0, [there], [mine]) : 0;
          if (short > 4) fail(`${at} is the cheapest found for ${it.id}, and ${s} is really ${short} cheaper`, other([{ it, s, asks: there! }, { it, s: at, asks: mine }]));
          for (const way of WAYS) if (all[way].get(it.id)!.get(at)!.high > least(all, way, s) + round(way)) fail(`${at} is the cheapest found for ${it.id} at ${all[way].get(it.id)!.get(at)!.high} (${way}), ${s} ${least(all, way, s)}`);
        }
      } else if (c.complete && others.length) {
        seen.itemsWithheld++;
        // and it is not withheld without a reason
        const strictly = Object.fromEntries(WAYS.map((w) => [w, new Map([[it.id, bounds(c, it, p, x.lines, w, -1)]])])) as typeof all;
        if (rows.some((j) => j.verdict !== 'drop' && vague(j.quote)) || rows.some((j) => j.verdict === 'alternative' && j.quote.store === at) || !WAYS.every((way) => rivals.every((s) => strictly[way].get(it.id)!.get(at)!.high + round(way) < least(strictly, way, s)))) continue;
        fail(`${at} is the cheapest for ${it.id} whatever is not known, and is not named`);
      }
      if (x.named && WAYS.every((way) => rivals.every((s) => all[way].get(it.id)!.get(at)!.high + round(way) < least(all, way, s)))) seen.clearItems++;
    }

    const buyer = (ids: Record<string, number[]>) => new Map(Object.entries(ids).flatMap(([s, its]) => its.map((id): [number, string] => [id, s])));
    const one = buyer(m.plans.one_store.byStore), two = buyer(m.plans.two_stores.byStore);
    /** What the second way to buy saves on the first at the least, for the products both buy. */
    const saved = (way: Way, from: Map<number, string>, to: Map<number, string>, by = all) => priced.reduce((a, it) => { const x = from.get(it.id), y = to.get(it.id); return x === undefined || y === undefined || x === y ? a : a + by[way].get(it.id)!.get(x)!.low - by[way].get(it.id)!.get(y)!.high; }, 0);
    /** The same on going to any one other shop, with what nobody judged or is "perhaps" the product; what the plan's own shops then have for less, it has too. */
    const lacks = (way: Way, to: Map<number, string>, x: string) => priced.some((it) => { const s = to.get(it.id); return s !== undefined && s !== x && !line(it.id, x) && waiting(way, it, x) === Infinity; });
    const savedOnAny = (way: Way, to: Map<number, string>, by = all) => Math.min(...c.stores.map((x) => (lacks(way, to, x) ? Infinity : priced.reduce((a, it) => {
      const s = to.get(it.id);
      if (s === undefined) return a;
      if (x === s) return a;
      const less = (line(it.id, x) ? by[way].get(it.id)!.get(x)!.low : waiting(way, it, x)) - by[way].get(it.id)!.get(s)!.high;
      const sure = line(it.id, x)?.estimated || line(it.id, s)!.estimated ? Math.min(0, less) : less;
      return a + (sure > -Infinity && [...to.values()].includes(x) ? Math.max(0, sure) : sure);
    }, 0))));
    if (m.cheaper.split) for (const way of WAYS) if (savedOnAny(way, two) < 200 - near(way)) fail(`two shops are called cheaper and save ${savedOnAny(way, two)} on one (${way})`);
    if (m.cheaper.split) {
      seen.splits++;
      if (priced.some((it) => line(it.id, one.get(it.id) ?? '')?.estimated || line(it.id, two.get(it.id) ?? '')?.estimated)) seen.splitsWithGuess++;
      for (const way of WAYS) if (saved(way, one, two) < 200 - near(way)) fail(`two shops are called cheaper and save ${saved(way, one, two)} (${way})`);
    }
    // and not withheld without a reason, when nothing is a guess; a product that is a cent short of a doubt counts as one here
    const strict = Object.fromEntries(WAYS.map((w) => [w, new Map(priced.map((it) => [it.id, bounds(c, it, plains.get(it.id)!, m.items.get(it.id)!.lines, w, -1)]))])) as typeof all;
    const sameItems = (x: Map<number, string>, y: Map<number, string>) => x.size === y.size && [...x.keys()].every((id) => y.has(id));
    const exact = (x: Map<number, string>, y: Map<number, string>) => sameItems(x, y) && [...x, ...y].every(([id, s]) => !line(id, s)!.estimated);
    if (c.complete && !m.cheaper.split && exact(one, two)) {
      if (WAYS.every((way) => Math.min(saved(way, one, two, strict), savedOnAny(way, two, strict)) >= 200 + 2 * near(way))) fail(`two shops save ${saved('unit', one, two, strict)} and are not called cheaper`);
      seen.notCheaper++;
    }
    for (const kind of ['one_store', 'two_stores', 'per_item'] as const) {
      const plan = m.plans[kind];
      if (m.cheaper.plans[kind]) {
        seen.saves++;
        if (plan.estimatedItems > 0) seen.savesOnGuess++;
        if (priced.some((it) => { const own = line(it.id, 'a'); return own && !own.estimated && all.till.get(it.id)!.get('a')!.low < all.till.get(it.id)!.get('a')!.mid; })) seen.savesWithWaiting++;
      }
      for (const way of WAYS) {
        // against the least the usual shop can ask; what it is not known to have would be bought where it is cheapest, or there after all
        const saves = [...buyer(plan.byStore)].reduce((a, [id, s]) => {
          if (s === 'a') return a;
          const at = all[way].get(id)!, pays = at.get(s)!.high, own = line(id, 'a');
          if (own && !own.estimated) return a + at.get('a')!.low - pays;
          const usual = Math.min(own ? at.get('a')!.low : Infinity, waiting(way, c.items[id - 1], 'a'));
          const cheapest = !line(id, s)!.estimated && real(id).every((l) => at.get(l.store)!.mid >= at.get(s)!.mid - 1);
          return a + Math.min(usual - pays, cheapest ? 0 : Math.min(...real(id).map((l) => at.get(l.store)!.low)) - pays);
        }, 0);
        if (m.cheaper.plans[kind] && saves < 200 - near(way)) fail(`${kind} is called cheaper than the usual shop and saves ${saves} (${way})`);
      }
    }
  }
  expect([...failures.values()].map((x) => `${x.length}x, ${x.slice(0, 6).join(' / ')}`)).toEqual([]);
  // the lists do put every claim to the test
  expect(Object.entries(seen).filter(([, count]) => count < 40)).toEqual([]);
  expect(namedOnOwnSize).toBeGreaterThan(0);
});
