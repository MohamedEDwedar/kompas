import { priceFor } from '@/engine/offers';
import type { Offer, Quote } from '@/engine/priceTypes';
import { fakeQuote } from '@/integrations/prices/testing';
import type { Judged, Wanted } from '../equivalence';
import { buildPriceModel, type StoreLine } from '../prices';

// Clarity C11, fix round 1: made-up lists through the whole model, from the quotes to what is named: units, packs, quantities, offers with
// a condition or a last day, products a shop lacks, has another product for or was not asked about, and products nobody judged yet. What the
// model names is worked out again here, from the quotes, in the plainest way there is, with every guess at its worst.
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
    const measure = unit === 'kg' || unit === 'l' ? unit : pick<Quote['unit']>(['kg', 'l', 'pc', null]);
    const size = pick([0.25, 0.4, 0.5, 1, 1, 1.5]);
    const base = 80 + Math.floor(next() * 1200);
    out.items.push({ id, unit, qty: unit === 'kg' || unit === 'l' ? Math.round((0.2 + next() * 2.3) * 10) / 10 : 1 + Math.floor(next() * 4) });
    if (next() < 0.3 && measure) out.wanted.set(id, { name: 'x', unit: measure, sizeNorm: size });
    const quote = (store: string, over: Partial<Quote> = {}): Quote => {
      const own = next() < 0.8 ? size : pick([0.25, 0.4, 0.5, 1, 1.5, 2]);
      const priceCents = Math.max(10, Math.round((base * own * level.get(store)! * (0.9 + next() * 0.2)) / size));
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
      if (next() < 0.15) rows.push({ quote: quote(s), verdict: 'use', yes: null });
      if (next() < 0.05) rows.push({ quote: quote(s), verdict: 'alternative', yes: null, unjudged: true });
    }
    out.judged.set(id, rows);
  }
  return out;
}

// ---- the same, worked out plainly -----------------------------------------------------------------------------------------

const byWeight = (q: Quote, it: Item) => (it.unit === 'kg' || it.unit === 'l') && q.unit === it.unit && q.sizeNorm != null;
const packs = (q: Quote, it: Item) => Math.ceil((byWeight(q, it) ? it.qty / q.sizeNorm! : it.qty) - 1e-9);
/** What is paid at the till. */
const till = (q: Quote, it: Item) => priceFor(q, packs(q, it), DAY).cents;
/** What the line shows: goods by the kilo by weight, everything else at the till. */
const shown = (q: Quote, it: Item) => (byWeight(q, it) && it.unit === 'kg' && q.sizeNorm === 1 ? priceFor(q, it.qty, DAY, 'kg').cents : till(q, it));
const plain = (q: Quote): Quote => ({ ...q, offer: undefined });
/** The size a product is compared at: the usual one, else the middle one of what counts. */
function sizeOf(c: Case, id: number): number | null {
  const usual = c.wanted.get(id)?.sizeNorm;
  if (usual) return usual;
  const sizes = c.judged.get(id)!.filter((j) => j.verdict === 'use' && j.quote.sizeNorm != null).map((j) => j.quote.sizeNorm!).sort((a, b) => a - b);
  return sizes.length ? sizes[Math.floor(sizes.length / 2)] : null;
}
/** The cost of as much as the list asks for; null when that cannot be told. */
function perUnit(q: Quote, it: Item, size: number | null, sized: boolean, paid = till(q, it)): number | null {
  if (q.sizeNorm == null) return sized ? null : paid;
  return (paid * (byWeight(q, it) ? it.qty : it.qty * size!)) / (packs(q, it) * q.sizeNorm);
}

type Way = 'shown' | 'till' | 'unit';
interface Bound { low: number; high: number }
/** Between which amounts an item can cost at each shop, one way: a real price is what it is, or what an unjudged product of that shop costs. */
function bounds(c: Case, it: Item, lines: StoreLine[], way: Way): Map<string, Bound> {
  const size = sizeOf(c, it.id);
  const real = lines.filter((l) => !l.estimated);
  const sized = real.some((l) => l.chosen.sizeNorm != null);
  const count = (q: Quote): number | null => (way === 'shown' ? shown(q, it) : way === 'till' ? till(q, it) : perUnit(q, it, size, sized));
  const out = new Map<string, Bound>();
  for (const l of real) {
    const cost = count(l.chosen);
    const waiting = c.judged.get(it.id)!.filter((j) => j.unjudged && j.quote.store === l.store && (size == null || j.quote.sizeNorm == null || (j.quote.sizeNorm >= size / 2 && j.quote.sizeNorm <= size * 2))).map((j) => count(j.quote) ?? till(j.quote, it));
    out.set(l.store, cost == null ? { low: 0, high: Infinity } : { low: Math.min(cost, ...waiting), high: cost });
  }
  const lone = real.length === 1;
  const others = real.map((l) => ({ now: count(l.chosen), normal: count(plain(l.chosen)) }));
  const unsure = others.some((o) => o.now == null);
  for (const l of lines) if (l.estimated) out.set(l.store, unsure ? { low: 0, high: Infinity } : { low: Math.min(...others.map((o) => o.now!)) * (lone ? 0.6 : 1), high: Math.max(...others.map((o) => o.normal!)) * (lone ? 1.4 : 1) });
  return out;
}

test('through the whole model: the best shop is the cheapest at the till and for as much, and what is named is saved, whatever Kompas did not know', () => {
  const next = random(20261225);
  const seen = { named: 0, namedOnGuess: 0, namedByWeight: 0, withheld: 0, splits: 0, splitsWithGuess: 0, savesOnGuess: 0, unanswered: 0, perhaps: 0 };
  for (let n = 0; n < 4000; n++) {
    const c = anyCase(next);
    const m = buildPriceModel(c.items, c.judged, 'a', DAY, c.wanted, { whole: true, complete: c.complete, blocked: c.blocked });
    const fail = (what: string) => { throw new Error(`list ${n}: ${what}`); };
    const priced = c.items.filter((it) => m.items.get(it.id)!.best);
    const line = (id: number, s: string) => m.items.get(id)!.lines.find((l) => l.store === s);
    const near = 0.5 * priced.length + 1e-6; // each amount is rounded to a whole cent

    // no amount that nobody can pay, and a total that is the sum of its lines
    for (const it of priced) for (const l of m.items.get(it.id)!.lines) if (!l.estimated && l.cents !== shown(l.chosen, it)) fail(`${l.store} shows ${l.cents}`);
    for (const t of m.totals) if (t.totalCents !== priced.reduce((a, it) => a + (line(it.id, t.store)?.cents ?? 0), 0)) fail(`${t.store} adds up to ${t.totalCents}`);
    for (const [id, shops] of c.blocked) for (const s of shops) if (line(id, s)) fail(`a guess for ${s} that was not asked about ${id}`);

    const top = m.totals.find((t) => t.best);
    if (!c.complete) { seen.unanswered++; if (top || m.splitSavingCents != null) fail('named something with a question open'); }
    const all = Object.fromEntries((['shown', 'till', 'unit'] as const).map((w) => [w, new Map(priced.map((it) => [it.id, bounds(c, it, m.items.get(it.id)!.lines, w)]))])) as Record<Way, Map<number, Map<string, Bound>>>;
    const whole = c.stores.filter((s) => priced.length > 0 && priced.every((it) => line(it.id, s)));

    if (top) {
      seen.named++;
      if (top.estimated > 0) seen.namedOnGuess++;
      if (priced.some((it) => it.unit === 'kg' || it.unit === 'l')) seen.namedByWeight++;
      if (whole.length < 2 || !whole.includes(top.store)) fail('the best has nothing beside it');
      for (const way of ['till', 'unit'] as const) for (const other of whole) if (other !== top.store) {
        const mine = priced.reduce((a, it) => a + all[way].get(it.id)!.get(top.store)!.high, 0), theirs = priced.reduce((a, it) => a + all[way].get(it.id)!.get(other)!.low, 0);
        if (!(mine < theirs + near * 2)) fail(`${top.store} is called the best and costs ${mine} (${way}), ${other} ${theirs}`);
      }
      // a shop that lacks something only because nobody judged what it has there
      for (const s of c.stores.filter((x) => !whole.includes(x))) {
        const could = priced.map((it) => {
          if (line(it.id, s)) return all.till.get(it.id)!.get(s)!.low;
          const size = sizeOf(c, it.id);
          const waiting = c.judged.get(it.id)!.filter((j) => j.unjudged && j.quote.store === s && (size == null || j.quote.sizeNorm == null || (j.quote.sizeNorm >= size / 2 && j.quote.sizeNorm <= size * 2)));
          return waiting.length ? Math.min(...waiting.map((j) => till(j.quote, it))) : Infinity;
        });
        const mine = priced.reduce((a, it) => a + all.till.get(it.id)!.get(top.store)!.high, 0), theirs = could.reduce((a, x) => a + x, 0);
        if (theirs < Infinity) seen.perhaps++;
        if (!(mine < theirs)) fail(`${top.store} is called the best and costs ${mine}, ${s} perhaps ${theirs}`);
      }
    } else if (c.complete && whole.length > 1 && m.totals[0].totalCents < m.totals[1].totalCents) seen.withheld++;

    const buyer = (ids: Record<string, number[]>) => new Map(Object.entries(ids).flatMap(([s, its]) => its.map((id): [number, string] => [id, s])));
    if (m.splitSavingCents != null) {
      seen.splits++;
      const one = buyer(m.plans.one_store.byStore), two = buyer(m.plans.two_stores.byStore);
      if (priced.some((it) => line(it.id, one.get(it.id) ?? '')?.estimated || line(it.id, two.get(it.id) ?? '')?.estimated)) seen.splitsWithGuess++;
      const saved = (way: Way) => priced.reduce((a, it) => { const x = one.get(it.id), y = two.get(it.id); return x === undefined || y === undefined || x === y ? a : a + all[way].get(it.id)!.get(x)!.low - all[way].get(it.id)!.get(y)!.high; }, 0);
      if (saved('shown') < m.splitSavingCents - near) fail(`two shops are said to save ${m.splitSavingCents} and save ${saved('shown')}`);
      for (const way of ['till', 'unit'] as const) if (saved(way) < 200 - near) fail(`two shops save ${saved(way)} (${way})`);
    }
    for (const kind of ['one_store', 'two_stores', 'per_item'] as const) {
      const plan = m.plans[kind];
      if (plan.estimatedItems > 0 && plan.savingCents! > 0) seen.savesOnGuess++;
      const real = (id: number) => { const own = line(id, 'a'); return own && !own.estimated ? own.cents : m.items.get(id)!.best!.cents; };
      const saves = [...buyer(plan.byStore)].reduce((a, [id, s]) => a + real(id) - (line(id, s)!.estimated ? all.shown.get(id)!.get(s)!.high : line(id, s)!.cents), 0);
      if (saves < plan.savingCents! - near) fail(`${kind} is said to save ${plan.savingCents} and saves ${saves}`);
    }
  }
  // the lists do put every claim to the test
  expect(Object.entries(seen).filter(([, count]) => count < 40)).toEqual([]);
});
