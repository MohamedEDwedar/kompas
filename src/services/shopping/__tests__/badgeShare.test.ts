import { makeTestDb } from '@/data/__tests__/testDb';
import { priceVerdicts } from '@/data/schema';
import { parseOffer } from '@/engine/offers';
import type { Quote } from '@/engine/priceTypes';
import { parseSize, productSize } from '@/integrations/prices/providers/common';
import { fakeQuote } from '@/integrations/prices/testing';
import { extractQuantity } from '@/normalise/item';
import { classifierFetch } from '@/test-utils/classifierFetch';
import { byQuantity, costOfPack, take, untrue, type Cost, type Pack } from '@/test-utils/shoppingTruth';
import { judgeEquivalence, readVerdicts, type Judged, type Wanted } from '../equivalence';
import { buildPriceModel, type PriceModel } from '../prices';

// Clarity C11 (S-38): how often a list gets a best shop at all. A rule that is right and names nothing is of no use, so this measures it on
// ordinary lists of 12 products at Albert Heijn, Jumbo and Lidl, after one, two and three checks. What is named is held against the made-up
// world itself, not against the model (S-44): what every shop really sells, what is in the pack and what the ordinary product costs there.
// The lists are made up (a fixed seed); how a shop writes its sizes, how many products a search gives and what Lidl has come from the
// recordings of 4 October 2026 (docs/stores.md).
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? 'ts-key' : null)) }));

const WRONG = 10; // cents: less is rounding
const DAY = '2026-10-05', LISTS = 200, STORES = ['ah', 'jumbo', 'lidl'];
type Measure = 'kg' | 'l' | 'pc';
/** What is on the pack, and how much is in it. */
type Size = [text: string, amount: number];
/** The price of the first size, which is the one most people buy. `ah`: how Albert Heijn writes a size, where that is known to differ. */
type Good = [name: string, cents: number, measure: Measure, sizes: Size[], ah?: (amount: number, next: () => number) => string];
const each = () => 'per stuk';
const cut = (kg: number, next: () => number) => `ca. ${Math.round(kg * (950 + next() * 100))} g`;
const bunch = (_kg: number, next: () => number) => (next() < 0.5 ? 'Tros' : `${3 + Math.floor(next() * 4)} stuks`);
const GOODS: Good[] = [
  ['halfvolle melk', 119, 'l', [['1 l', 1], ['1,5 l', 1.5], ['2 l', 2], ['500 ml', 0.5]]], ['volkoren brood', 219, 'kg', [['800 g', 0.8], ['400 g', 0.4]], (kg, next) => (next() < 0.9 ? each() : '2 stuks')],
  ['bananen', 169, 'kg', [['1 kg', 1], ['5 Stuks', 0.9]], bunch], ['jong belegen kaas', 599, 'kg', [['500 g', 0.5], ['400 g', 0.4], ['1 kg', 1], ['190 g', 0.19]], cut],
  ['eieren', 289, 'pc', [['10 stuks', 10], ['12 stuks', 12], ['6 stuks', 6]]], ['kipfilet', 699, 'kg', [['600 g', 0.6], ['300 g', 0.3], ['800 g', 0.8], ['ca. 415 g', 0.415]], cut],
  ['rundergehakt', 499, 'kg', [['500 g', 0.5], ['300 g', 0.3], ['1 kg', 1]]], ['magere yoghurt', 129, 'l', [['1 l', 1], ['1 kg', 1], ['500 g', 0.5]]],
  ['roomboter', 259, 'kg', [['250 g', 0.25], ['225 g', 0.225]]], ['pindakaas', 279, 'kg', [['350 g', 0.35], ['600 g', 0.6]]], ['filterkoffie', 599, 'kg', [['500 g', 0.5], ['250 g', 0.25], ['1 kg', 1]]],
  ['koffiecups', 399, 'pc', [['20 stuks', 20], ['10 stuks', 10], ['36 cups', 36]]], ['groene thee', 149, 'pc', [['20 zakjes', 20], ['40 g', 20], ['25 stuks', 25]]],
  ['toiletpapier', 449, 'pc', [['8 rollen', 8], ['16 rollen', 16], ['6 rollen', 6], ['24 rollen', 24]]], ['keukenpapier', 299, 'pc', [['4 rollen', 4], ['2 rollen', 2], ['6 rollen', 6]]],
  ['wasmiddel', 999, 'pc', [['24 wasbeurten', 24], ['40 wasbeurten', 40], ['1 l', 20]]], ['vaatwastabletten', 899, 'pc', [['40 tabletten', 40], ['60 stuks', 60], ['22 stuks', 22]]],
  ['cola', 209, 'l', [['1,5 l', 1.5], ['1 l', 1], ['6 x 330 ml', 1.98], ['500 ml', 0.5]]], ['pils', 1399, 'l', [['24 x 300 ml', 7.2], ['6 x 300 ml', 1.8], ['12 x 330 ml', 3.96]]],
  ['rijst', 199, 'kg', [['1 kg', 1], ['400 g', 0.4], ['500 g', 0.5]]], ['spaghetti', 95, 'kg', [['500 g', 0.5], ['1 kg', 1]]], ['pastasaus', 189, 'kg', [['500 g', 0.5], ['400 g', 0.4], ['690 g', 0.69]]],
  ['tomatenblokjes', 75, 'kg', [['400 g', 0.4], ['3 x 400 g', 1.2]]], ['komkommer', 89, 'pc', [['per stuk', 1]]], ['paprika', 99, 'pc', [['per stuk', 1], ['3 stuks', 3]]],
  ['tomaten', 199, 'kg', [['500 g', 0.5], ['250 g', 0.25], ['1 kg', 1]]], ['appels', 259, 'kg', [['1,5 kg', 1.5], ['1 kg', 1], ['6 stuks', 1]]], ['aardappelen', 329, 'kg', [['3 kg', 3], ['1 kg', 1], ['5 kg', 5]]],
  ['uien', 99, 'kg', [['1 kg', 1], ['500 g', 0.5]]], ['broccoli', 129, 'kg', [['500 g', 0.5], ['per stuk', 0.5]]], ['kropsla', 99, 'pc', [['per stuk', 1], ['2 stuks', 2]]],
  ['achterham', 199, 'kg', [['150 g', 0.15], ['200 g', 0.2], ['12 plakjes', 0.15]]], ['chips', 159, 'kg', [['200 g', 0.2], ['300 g', 0.3], ['150 g', 0.15]]], ['chocolade', 229, 'kg', [['200 g', 0.2], ['100 g', 0.1]]],
  ['appelsap', 149, 'l', [['1 l', 1], ['1,5 l', 1.5], ['6 x 200 ml', 1.2]]], ['sinaasappelsap', 249, 'l', [['1 l', 1], ['1,5 l', 1.5], ['330 ml', 0.33]]], ['olijfolie', 699, 'l', [['500 ml', 0.5], ['750 ml', 0.75], ['1 l', 1]]],
  ['suiker', 115, 'kg', [['1 kg', 1]]], ['bloem', 85, 'kg', [['1 kg', 1]]], ['hagelslag', 199, 'kg', [['400 g', 0.4], ['600 g', 0.6]]], ['aardbeienjam', 179, 'kg', [['450 g', 0.45], ['340 g', 0.34]]],
  ['havermout', 119, 'kg', [['500 g', 0.5], ['1 kg', 1]]], ['kidneybonen', 89, 'kg', [['400 g', 0.4], ['800 g', 0.8]]], ['tandpasta', 199, 'l', [['75 ml', 0.075], ['2 x 75 ml', 0.15]]],
  ['shampoo', 299, 'l', [['300 ml', 0.3], ['250 ml', 0.25], ['400 ml', 0.4]]], ['afwasmiddel', 189, 'l', [['500 ml', 0.5], ['890 ml', 0.89]]], ['vuilniszakken', 199, 'pc', [['20 stuks', 20], ['10 stuks', 10], ['25 zakken', 25]]],
];

/** A seeded generator (mulberry32): the same lists on every run. */
function random(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface World {
  items: { id: number; qty: number; unit: 'kg' | 'l' | null }[]; wanted: Map<number, Wanted>; found: Map<number, Quote[]>;
  /** The size most people buy, by which packs are held against each other when the owner has none. */
  base: Map<number, number>;
  /** The products that are what the list asks for, whatever the classifier says, and the shops that sell it at all. */
  right: Set<Quote>; sold: Set<string>;
  /** The answer about a product, by its title, and what is really in the pack. */
  yes: Map<string, number>; inside: Map<Quote, Pick<Quote, 'sizeNorm' | 'unit'>>;
  /** What the shop asks for the ordinary product, whether Kompas found it or not. */
  real: (id: number, store: string) => Quote;
}
function ordinaryList(next: () => number): World {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
  const level = { ah: 1.04, jumbo: 1, lidl: 0.9 } as Record<string, number>;
  for (const s of STORES) level[s] *= 0.97 + next() * 0.06;
  const goods = [...GOODS].map((g) => ({ g, at: next() })).sort((a, b) => a.at - b.at).slice(0, 12).map((x) => x.g);
  const w: World = { items: [], wanted: new Map(), found: new Map(), yes: new Map(), inside: new Map(), base: new Map(), right: new Set(), sold: new Set(), real: () => { throw new Error('not made yet'); } };
  const real = new Map<string, Quote>();
  goods.forEach(([name, cents, measure, sizes, ah], n) => {
    const id = n + 1, usual = sizes[0][1];
    // the size that is usually bought is known for what was bought before with a size on the receipt
    const known = next() < 0.35;
    // it is not always a size the shops have: 1 kg of what they sell in packs, or a pack that is gone
    const mine = next() < 0.75 ? usual : Math.round(usual * pick([0.8, 1.25, 1.5]) * 1000) / 1000;
    const weighs = measure !== 'pc' && next() < 0.2; // "1 kg", "2 l": a quantity, not a pack
    w.items.push(weighs ? { id, qty: Math.round(pick([1, usual * 2, usual * 3]) * 1000) / 1000, unit: measure as 'kg' | 'l' } : { id, qty: next() < 0.8 ? 1 : 2, unit: null });
    next(); // one product in ten was chosen by hand: that says nothing about a size (S-43), so the model is not told
    w.wanted.set(id, { name, ...(known ? { unit: measure, sizeNorm: mine } : { unit: null, sizeNorm: null }), ...(weighs ? { byQuantity: measure as 'kg' | 'l' } : {}) });
    w.base.set(id, usual);
    const quotes: Quote[] = [];
    const put = (q: Quote, amount: number, right = true) => { quotes.push(q); w.inside.set(q, { sizeNorm: measure !== 'pc' && q.unit === measure && q.sizeNorm != null ? q.sizeNorm : amount, unit: measure }); if (right) w.right.add(q); };
    const price = (store: string, amount: number, brand: number) => Math.max(15, Math.round(cents * (amount / usual) ** 0.9 * level[store] * brand * (0.94 + next() * 0.12)));
    for (const store of STORES) real.set(`${id}|${store}`, fakeQuote(store, `${store} ${name}`, { priceCents: price(store, usual, 1), sizeNorm: usual, unit: measure, sourceId: `real-${store}` }));
    for (const store of ['ah', 'jumbo']) {
      const has = next() > 0.04; // now and then a shop has only something like it
      if (has) w.sold.add(`${id}|${store}`);
      const ordinaryAt = Math.floor(next() * 11); // the ordinary product at the ordinary price: somewhere among the ten, or not found at all
      for (let k = 0; k < 10; k++) {
        const right = has && (k === ordinaryAt || next() < (k < 5 ? 0.8 : 0.5));
        const [text, amount] = k === ordinaryAt || next() < 0.55 ? sizes[0] : pick(sizes);
        const written = next() < 0.04 ? '' : store === 'ah' && ah ? ah(amount, next) : text;
        const title = `${store} merk${k} ${name}${right ? '' : ' anders'}`;
        const { sizeNorm, unit } = store === 'ah' ? parseSize(written) : productSize(`${title} ${written}`, '');
        const priceCents = k === ordinaryAt ? real.get(`${id}|${store}`)!.priceCents : price(store, amount, 1 + next());
        const offer = next() < 0.08 ? parseOffer(pick(['25% korting', '1+1 gratis', '2e halve prijs']), null, null) : undefined;
        put(fakeQuote(store, title, { priceCents, sizeNorm, unit, offer, sourceId: store }), amount, right);
        const fits = !known || (amount >= mine / 2 && amount <= mine * 2);
        w.yes.set(title, right && fits ? (next() < 0.88 ? 0.95 : 0.7) : next() < 0.85 ? 0.1 : 0.6);
      }
    }
    w.sold.add(`${id}|lidl`);
    if (next() < 0.08) { // one of this week's deals in the shop
      const [text, amount] = measure === 'kg' && next() < 0.5 ? (['Per kilo', 1] as Size) : next() < 0.4 ? (['Per stuk', usual] as Size) : sizes[0];
      const title = `lidl actie ${name}`, regular = price('lidl', amount, 1);
      put(fakeQuote('lidl', title, { priceCents: regular, ...parseSize(text), offer: { kind: 'fixed_price', priceCents: Math.round(regular * 0.75), validFrom: null, validUntil: '2026-10-11', text: '-25%' }, sourceId: 'lidl' }), amount);
      w.yes.set(title, 0.95);
    }
    if (next() < 0.7) { // bought there in the last 90 days; the name on the receipt seldom has the size
      const [text, amount] = next() < 0.85 ? sizes[0] : pick(sizes);
      const title = `${name.toUpperCase()}${next() < 0.25 ? ` ${text}` : ''}`, size = extractQuantity(title);
      put(fakeQuote('lidl', title, { priceCents: amount === usual ? real.get(`${id}|lidl`)!.priceCents : price('lidl', amount, 1), sizeNorm: size?.quantity ?? null, unit: size?.unit ?? null, kind: 'receipt', sourceId: 'receipts', fetchedAt: '2026-09-12' }), amount);
    }
    w.found.set(id, quotes);
  });
  w.real = (id, store) => real.get(`${id}|${store}`)!;
  return w;
}

const price = (w: World, judged: Map<number, Judged[]>): PriceModel => buildPriceModel(w.items, judged, 'ah', DAY, w.wanted, { complete: true });
const best = (m: PriceModel) => m.totals.find((t) => t.best)?.store ?? null;

/** What Kompas does not know, by the rule that then withholds a best shop. */
const UNKNOWN = {
  unjudged: 'products nobody judged (S-36)', receipts: 'receipts that count without a size (S-35)', uncounted: 'receipts that do not count: no size, and the usual one is known (S-5)',
  sizes: 'shop products without a size (S-35)', packs: 'only another unit or size found (P-16)', perhaps: 'only "perhaps" or another product found', absent: 'nothing found and no guess (P-6)', guesses: 'guesses (S-19)',
};
type Cause = keyof typeof UNKNOWN;
const CAUSES = Object.keys(UNKNOWN) as Cause[];
const noSize = (q: Quote, inside: Quote['unit']) => q.sizeNorm == null || (q.unit === 'pc' && q.sizeNorm === 1 && inside !== 'pc');
/** Why a shop is said not to have a product. */
const whyNot = (own: Judged[]): Cause =>
  own.some((j) => j.verdict === 'use') ? 'packs' : own.some((j) => j.quote.kind === 'receipt' && j.quote.sizeNorm == null) ? 'uncounted' : own.some((j) => j.verdict !== 'drop') ? 'perhaps' : 'absent';
/** The same list with some of that known after all: what is in a pack, whether it is the product, and what the shop asks for the ordinary product where Kompas has no price. */
function withKnown(w: World, m: PriceModel, judged: Map<number, Judged[]>, known: ReadonlySet<Cause>): PriceModel {
  return price(w, new Map([...judged].map(([id, rows]): [number, Judged[]] => {
    const why = (store: string): Cause | null => {
      const line = m.items.get(id)!.lines.find((l) => l.store === store);
      if (line) return line.estimated ? 'guesses' : null;
      return whyNot(rows.filter((j) => j.quote.store === store));
    };
    const real = STORES.filter((s) => { const c = why(s); return c && known.has(c); }).map((s): Judged => ({ quote: w.real(id, s), verdict: 'use', yes: null }));
    return [id, [...rows.map((j): Judged => {
      const inside = w.inside.get(j.quote)!;
      const quote = noSize(j.quote, inside.unit) && known.has(j.quote.kind === 'receipt' ? 'receipts' : 'sizes') ? { ...j.quote, ...inside } : j.quote;
      const yes = w.yes.get(j.quote.title) ?? 1;
      if (known.has('perhaps') && j.verdict === 'alternative' && !j.unjudged && j.quote.kind !== 'receipt') return { quote, yes: null, verdict: w.right.has(j.quote) ? 'use' : 'drop' };
      return j.unjudged && known.has('unjudged') ? { quote, yes, verdict: yes >= 0.9 ? 'use' : yes >= 0.5 ? 'alternative' : 'drop' } : { ...j, quote };
    }), ...real]];
  })));
}

/** How much of the world a claim is held against, each with the ones before it. The first is up to the rules, the second is known (S-41); the others are what Kompas cannot know. */
const AGAINST = ['the products judged right', 'a size in another unit, and the size most people buy where the owner has none', 'what a guess or a receipt stands for', 'products the classifier did not take for it', 'the ordinary product where the search did not give it'];
const ALL = AGAINST.length - 1;
/**
 * The size an item's packs are held against. Without a usual one nobody knows which is wanted: then in the world the one most people buy, and among
 * the products judged right the middle one, in the unit the item asks for, else in that of most of them.
 */
function sizeOf(w: World, judged: Map<number, Judged[]>, id: number, against: number): { unit: Quote['unit']; size: number } {
  const measure = w.real(id, 'ah').unit, usual = w.wanted.get(id)!.sizeNorm, unit = w.items[id - 1].unit;
  if (usual != null || against > 0) return { unit: measure, size: usual ?? w.base.get(id)! };
  const sized = judged.get(id)!.filter((j) => j.verdict === 'use' && !noSize(j.quote, measure)).map((j) => j.quote);
  const of = (u: Quote['unit']) => sized.filter((q) => q.unit === u).map((q) => q.sizeNorm!).sort((x, y) => x - y);
  const most = unit && of(unit).length ? unit : (['kg', 'l', 'pc'] as const).reduce((x, y) => (of(y).length > of(x).length ? y : x));
  return of(most).length ? { unit: most, size: of(most)[Math.floor(of(most).length / 2)] } : { unit: measure, size: w.base.get(id)! };
}
/** What a product really costs. When most right ones are sold by the number, what is in this one is counted so too. */
function costAt(w: World, judged: Map<number, Judged[]>, id: number, q: Quote, against: number): Pack<Quote> {
  const it = w.items[id - 1], near = sizeOf(w, judged, id, against), measure = w.real(id, 'ah').unit, inside = w.inside.get(q)?.sizeNorm ?? w.base.get(id)!;
  const size = near.unit === measure ? inside : q.unit === near.unit && !noSize(q, measure) ? q.sizeNorm! : (near.size * inside) / w.base.get(id)!;
  return { of: q, size, cost: costOfPack(q, size, near.unit === measure ? it : { ...it, unit: null }, near.size, DAY) };
}
/** What the shopper really takes for an item at a shop; null when the shop does not sell it. */
function really(w: World, m: PriceModel, judged: Map<number, Judged[]>, id: number, store: string, against: number): Pack<Quote> | null {
  const it = w.items[id - 1], measure = w.real(id, 'ah').unit, near = sizeOf(w, judged, id, against);
  const line = m.items.get(id)!.lines.find((l) => l.store === store), stands = line?.estimated || line?.chosen.kind === 'receipt';
  if (against < 2 && line && stands) return line.estimated ? { of: line.chosen, size: near.size, cost: { till: line.cents, much: line.cents } } : costAt(w, judged, id, line.chosen, against);
  const used = new Set(judged.get(id)!.filter((j) => j.verdict === 'use' && (against > 0 || j.quote.unit === near.unit || noSize(j.quote, measure))).map((j) => j.quote));
  // a receipt line is what was paid once; what the shop asks now is the ordinary price
  const sells = [...w.found.get(id)!.filter((q) => q.store === store && q.kind !== 'receipt' && w.right.has(q) && (against > 2 || used.has(q))), ...(w.sold.has(`${id}|${store}`) && (against > 3 || (against > 1 && stands)) ? [w.real(id, store)] : [])];
  return take(sells.map((q) => costAt(w, judged, id, q, against)), near.size, byQuantity(it) ? null : w.wanted.get(id)!.sizeNorm, byQuantity(it) && near.unit === measure);
}
interface Claim { /** `anyBadge`, `anyShop`: the cheapest found and "cheaper at two shops" once more, held also against a shop that the page says misses something, if it sells that after all. `item`: the cheapest found for one item (S-61); `anyItem`: held also against a shop where Kompas has no price for it, or a guess. */ what: 'badge' | 'anyBadge' | 'split' | 'anyShop' | 'saves' | 'item' | 'anyItem'; /** By how many cents it is untrue, at the till and for as much at once. */ short: number; why: string }
/** Everything the model names, held against the world: that it is cheaper, or (`toTheCent`) by the € 2 the rules ask for. */
function claims(w: World, m: PriceModel, judged: Map<number, Judged[]>, against = ALL, toTheCent = false): Claim[] {
  const line = (id: number, s: string) => m.items.get(id)!.lines.find((l) => l.store === s);
  /** What the model says to buy, at what it really costs; for a guess what the shop asks for the ordinary product. */
  const shown = (id: number, s: string): Cost => { const l = line(id, s)!; if (l.estimated && against < 2) return { till: l.cents, much: l.cents }; return costAt(w, judged, id, l.estimated ? w.real(id, s) : l.chosen, against).cost; };
  const euro = (c: Cost) => `${(c.till / 100).toFixed(2)}/${(c.much / 100).toFixed(2)}`;
  const claim = (what: Claim['what'], cents: number, rows: { id: number; to: string; from: string }[]): Claim => {
    const pairs = rows.map(({ id, to, from }) => {
      const plan = shown(id, to), there = really(w, m, judged, id, from, against);
      // what is not sold there would be bought where Kompas says it is cheapest
      const cheapest = m.items.get(id)!.best!;
      return { id, to, from, plan, there, base: there?.cost ?? (cheapest.cents < line(id, to)!.cents ? shown(id, cheapest.store) : plan) };
    });
    const short = untrue(cents, pairs.map((p) => p.base), pairs.map((p) => p.plan));
    const about = (id: number) => { const it = w.items[id - 1]; return `${w.wanted.get(id)!.name}${it.unit ? ` ${it.qty} ${it.unit}` : ''}`; };
    // the products that cost more than the list says, because the pack holds less than Kompas took it for
    const dearer = pairs.flatMap((p) => { const l = line(p.id, p.to)!; return (l.estimated || l.packs) && p.plan.till > l.cents + 1 ? [`${about(p.id)} at ${p.to} ${(l.cents / 100).toFixed(2)}, really ${euro(p.plan)} (${l.estimated ? 'guess' : `"${l.chosen.title}" ${l.chosen.sizeNorm} ${l.chosen.unit}`})`] : []; });
    // nothing may be wrong by the rules, so then every product of it is shown
    const all = pairs.map((p) => { const said = (s: string) => { const l = line(p.id, s); return l ? `${s} ${l.estimated ? 'guess' : `${l.chosen.sizeNorm} ${l.chosen.unit}`} ${(l.cents / 100).toFixed(2)}` : `${s} -`; }; return `[${about(p.id)} x${w.items[p.id - 1].qty}, size ${sizeOf(w, judged, p.id, against).size}: ${said(p.to)} is ${euro(p.plan)}, ${said(p.from)} is ${euro(p.base)}]`; });
    // the products of which the other shop has a cheaper pack than the model has for it, and what the model made of that pack
    const why = pairs.flatMap((p) => {
      const l = line(p.id, p.from), has = l ? shown(p.id, p.from) : null, q = p.there?.of;
      if (!q || (has && p.base.till >= has.till && p.base.much >= has.much)) return [];
      const j = judged.get(p.id)!.find((x) => x.quote === q);
      const state = !j ? 'not among what the search gave' : j.unjudged ? 'not judged' : j.verdict !== 'use' ? `judged "${j.verdict}"` : m.items.get(p.id)!.alternatives.includes(q) ? 'right, and not the price' : 'its price';
      return [`${about(p.id)} at ${p.from} ${l?.estimated ? 'guess ' : ''}${has ? euro(has) : '-'}, really ${euro(p.base)} (${state})`];
    });
    return { what, short, why: `${what} ${what === 'badge' ? `${rows[0]?.to}, ${rows[0]?.from}` : (cents / 100).toFixed(2)}: ${[...why, ...dearer, ...(against ? [] : all)].join('; ')}` };
  };
  const KINDS = ['one_store', 'two_stores', 'per_item'] as const;
  const out: Claim[] = [], bought = (kind: (typeof KINDS)[number]) => Object.entries(m.plans[kind].byStore).flatMap(([to, ids]) => ids.map((id) => ({ id, to })));
  const top = best(m), worst = (cs: Claim[]) => cs.sort((a, b) => b.short - a.short)[0];
  // among the shops that Kompas can price, as the page says it: the others stand there as incomplete
  if (top) out.push(worst(m.totals.filter((t) => t.missing === 0 && t.store !== top).map((t) => claim('badge', 0, bought('one_store').map((b) => ({ ...b, to: top, from: t.store }))))));
  if (top && against === ALL) out.push({ ...worst(m.totals.filter((t) => t.store !== top && bought('one_store').every((b) => really(w, m, judged, b.id, t.store, against))).map((t) => claim('badge', 0, bought('one_store').map((b) => ({ ...b, to: top, from: t.store }))))), what: 'anyBadge' });
  /** The products that are bought elsewhere than with another plan, or than at the usual shop. */
  const moved = (from: (typeof KINDS)[number] | null, to: (typeof KINDS)[number]) => { const at = new Map((from ? bought(from) : []).map((b) => [b.id, b.to])); return bought(to).map((b) => ({ ...b, from: from ? at.get(b.id)! : 'ah' })).filter((b) => b.from !== b.to); };
  const split = moved('one_store', 'two_stores');
  // the words are "cheaper"; by the rules it is € 2 at the least
  const by = toTheCent ? 200 : 0;
  // "at two shops" is said against every single shop that has all of it; as for the badge, a shop that the page says misses something is none of them,
  // but one that perhaps has it is (S-49)
  const mayHave = (id: number, s: string) => line(id, s) !== undefined || judged.get(id)!.some((j) => j.verdict === 'alternative' && j.quote.store === s && j.quote.kind !== 'receipt');
  const shops = (all = false) => STORES.flatMap((s) => {
    if (!all && !bought('two_stores').every((b) => mayHave(b.id, s))) return [];
    const rows = bought('two_stores').map((b) => ({ ...b, from: s }));
    if (!rows.every((r) => r.to === s || really(w, m, judged, r.id, s, against))) return [];
    // what a shop of the plan itself has for less than the list says, the owner buys there too
    const own = new Set(rows.map((b) => b.to)), less = (r: (typeof rows)[number]) => own.has(s) && (really(w, m, judged, r.id, s, against)?.cost.till ?? Infinity) <= shown(r.id, r.to).till;
    return [rows.filter((r) => s !== r.to && !less(r))];
  });
  if (m.cheaper.split) out.push(worst([split, ...shops()].map((rows) => claim('split', by, rows))));
  if (m.cheaper.split && against === ALL) out.push({ ...worst([split, ...shops(true)].map((rows) => claim('split', by, rows))), what: 'anyShop' });
  const saves = KINDS.filter((k) => m.cheaper.plans[k]);
  if (saves.length) out.push(worst(saves.map((k) => claim('saves', by, moved(null, k)))));
  // S-61: the same words in the sheet of one item, against the shops that have a price or a "perhaps" for it, and against every shop that sells it
  const right: Claim = { what: 'item', short: 0, why: '' };
  for (const x of m.items.values()) if (x.named) {
    const to = x.best!.store, sells = STORES.filter((s) => s !== to && really(w, m, judged, x.itemId, s, against)), held = (from: string[]) => from.map((s) => claim('item', 0, [{ id: x.itemId, to, from: s }]));
    out.push(worst([right, ...held(sells.filter((s) => mayHave(x.itemId, s) && !line(x.itemId, s)?.estimated))]));
    if (against === ALL) out.push({ ...worst([right, ...held(sells)]), what: 'anyItem' });
  }
  return out;
}
/** A change that is not built, to show what S-35 takes away: a product without a size is the pack most people buy. */
const ordinary = (w: World, judged: Map<number, Judged[]>): Map<number, Judged[]> => new Map([...judged].map(([id, rows]): [number, Judged[]] => {
  const { sizeNorm, unit } = w.real(id, 'lidl');
  return [id, rows.map((j): Judged => {
    if ((j.verdict !== 'use' && !j.unjudged) || !noSize(j.quote, unit)) return j;
    const quote = { ...j.quote, sizeNorm, unit };
    w.inside.set(quote, w.inside.get(j.quote)!);
    return { ...j, quote };
  })];
}));
/** Another one: a receipt that does not say its size, while the usual one is known (S-5), can be the shop's cheapest too. */
const doubted = (judged: Map<number, Judged[]>): Map<number, Judged[]> => new Map([...judged].map(([id, rows]): [number, Judged[]] => [id, rows.map((j): Judged => (j.verdict === 'alternative' && j.quote.kind === 'receipt' ? { ...j, unjudged: true } : j))]));
/** What could be asked better, not built. `perhaps`: each "perhaps" is settled, by the owner or a second question. `kind`: the question is only whether it is the product, and Kompas compares the sizes itself. */
const settled = (w: World, judged: Map<number, Judged[]>, how: 'perhaps' | 'kind'): Map<number, Judged[]> => new Map([...judged].map(([id, rows]): [number, Judged[]] => [id, rows.map((j): Judged => {
  if (j.unjudged || j.quote.kind === 'receipt') return j;
  if (how === 'perhaps') return j.verdict !== 'alternative' ? j : { ...j, verdict: w.right.has(j.quote) ? 'use' : 'drop' };
  return j.verdict === 'drop' && w.right.has(j.quote) ? { ...j, verdict: 'use' } : j;
})]));
/** Each shop with one pack per product, the one it is priced on, so that no other pack of it is a doubt. */
const onePack = (m: PriceModel, judged: Map<number, Judged[]>): Map<number, Judged[]> => new Map([...judged].map(([id, rows]): [number, Judged[]] => {
  const kept = new Map(m.items.get(id)!.lines.filter((l) => !l.estimated).map((l) => [l.store, l.chosen]));
  return [id, rows.map((j): Judged => (j.verdict !== 'drop' && kept.has(j.quote.store) && kept.get(j.quote.store) !== j.quote ? { ...j, verdict: 'drop', unjudged: undefined } : j))];
}));
/** The same prices and guesses as if every pack of a product held the same: what the till alone says. */
function tillOnly(w: World, m: PriceModel): PriceModel {
  const same = (quote: Quote): Quote => ({ ...quote, sizeNorm: 1, unit: 'pc' });
  return buildPriceModel(w.items, new Map([...m.items].map(([id, x]): [number, Judged[]] => [id, [
    ...x.lines.filter((l) => !l.estimated).map((l): Judged => ({ quote: same(l.chosen), verdict: 'use', yes: null })), ...x.alternatives.map((q): Judged => ({ quote: same(q), verdict: 'alternative', yes: null })),
  ]])), 'ah', DAY, undefined, { complete: true });
}

test('how often an ordinary list of 12 products at three shops gets a best shop, after one, two and three checks', async () => {
  const next = random(20261004);
  const { db } = makeTestDb();
  const none = () => Object.fromEntries(CAUSES.map((c) => [c, 0])) as Record<Cause, number>;
  const variant = () => ({ badge: 0, wrong: 0 }), VARIANTS = ['a product without a size taken as the ordinary pack', 'a receipt without a size taken as a doubt', 'each "perhaps" settled', 'asked about the kind only', 'both'];
  const count = [1, 2, 3].map(() => ({ badge: 0, split: 0, saves: 0, whole: [0, 0, 0, 0], questions: 0, two: 0, any: 0, claims: AGAINST.map(() => [] as (Claim & { list: number })[]), variants: VARIANTS.map(variant), perhaps: 0, byRules: [] as string[] }));
  const rest = { lists: 0, all: 0, alone: none(), without: none(), two: 0, till: 0, unit: 0, packs: 0 }; // the lists without a best shop after the third check
  const lacks = Object.fromEntries(STORES.map((s) => [s, none()])) as Record<string, Record<Cause, number>>;
  for (let n = 0; n < LISTS; n++) {
    const w = ordinaryList(next);
    await db.delete(priceVerdicts);
    for (const [check, c] of count.entries()) {
      const fetch = classifierFetch((id, _q, state) => { c.questions++; return { yes: w.yes.get(state[id].found.title)! }; }, []);
      await judgeEquivalence(db, w.wanted, w.found, { fetch });
      const judged = await readVerdicts(db, w.wanted, w.found);
      const m = price(w, judged);
      if (m.cheaper.split) c.split++;
      if (m.cheaper.plans.one_store) c.saves++;
      if (Object.values(m.cheaper.plans).some((x) => x)) c.any++;
      c.claims.forEach((held, against) => held.push(...claims(w, m, judged, against).map((x) => ({ ...x, list: n }))));
      for (const x of claims(w, m, judged, 0, true)) if (x.short > 1e-6) c.byRules.push(`list ${n}, ${(x.short / 100).toFixed(2)}: ${x.why}`);
      c.whole[m.totals.filter((t) => t.missing === 0).length]++;
      if (best(price(w, new Map([...judged].map(([id, rows]) => [id, rows.filter((j) => j.quote.store !== 'lidl')]))))) c.two++;
      [ordinary(w, judged), doubted(judged), settled(w, judged, 'perhaps'), settled(w, judged, 'kind'), settled(w, settled(w, judged, 'kind'), 'perhaps')].forEach((js, v) => {
        const other = price(w, js);
        for (const x of claims(w, other, js)) if (x.what === 'badge') { c.variants[v].badge++; c.variants[v].wrong += Number(x.short > WRONG); }
      });
      // the questions a second round would have: a "perhaps" that would be cheaper than the shop's price, or the only thing it has
      for (const it of w.items) for (const s of STORES) {
        const l = m.items.get(it.id)!.lines.find((x) => x.store === s && !x.estimated), has = l && costAt(w, judged, it.id, l.chosen, ALL).cost;
        c.perhaps += judged.get(it.id)!.filter((j) => j.verdict === 'alternative' && !j.unjudged && j.quote.store === s && j.quote.kind !== 'receipt').filter((j) => { const x = costAt(w, judged, it.id, j.quote, ALL).cost; return !has || (x.till < has.till && x.much < has.much); }).length;
      }
      const size = price(w, ordinary(w, judged));
      if (check === 2) for (const s of STORES) for (const i of w.items) if (!m.items.get(i.id)!.lines.some((l) => l.store === s)) lacks[s][whyNot(judged.get(i.id)!.filter((j) => j.quote.store === s))]++;
      if (best(m)) c.badge++; else if (check === 2) {
        rest.lists++;
        if (m.totals.filter((t) => t.missing === 0).length > 1) { rest.two++; if (best(tillOnly(w, m))) rest.till++; if (best(price(w, ordinary(w, onePack(m, judged))))) rest.unit++; if (best(size)) rest.packs++; }
        if (best(withKnown(w, m, judged, new Set(CAUSES)))) rest.all++;
        for (const x of CAUSES) {
          if (best(withKnown(w, m, judged, new Set([x])))) rest.alone[x]++;
          if (best(withKnown(w, m, judged, new Set(CAUSES.filter((y) => y !== x))))) rest.without[x]++;
        }
      }
    }
  }
  const share = (x: number) => Math.round((x * 1000) / LISTS) / 10;
  console.log([...count.flatMap((c, n) => [
    `S-38 after ${n + 1} check${n ? 's' : ''}: badge ${share(c.badge)} %, split ${share(c.split)} %, "saves" ${share(c.saves)} % (in any plan ${share(c.any)} %), ${Math.round(c.questions / LISTS)} questions; without Lidl on the list badge ${share(c.two)} %`,
    `S-38   shops with the whole list: none ${share(c.whole[0])} %, one ${share(c.whole[1])} %, two ${share(c.whole[2])} %, three ${share(c.whole[3])} %`,
    ...(['badge', 'split', 'saves', 'item'] as const).map((what) => {
      const wrong = c.claims.map((held) => held.filter((x) => x.what === what && x.short > WRONG).map((x) => x.short).sort((a, b) => b - a));
      const euros = (xs: number[]) => (xs.length ? ` (the worst € ${(xs[0] / 100).toFixed(2)}, on average € ${(xs.reduce((a, x) => a + x, 0) / xs.length / 100).toFixed(2)})` : '');
      return `S-44   ${what}: ${c.claims[ALL].filter((x) => x.what === what).length} ${what === 'item' ? 'items' : 'lists'}; wrong by more than € ${(WRONG / 100).toFixed(2)} ${wrong.map((xs, against) => `${against ? 'and' : 'held against'} ${AGAINST[against]} ${xs.length}${euros(xs)}`).join(', ')}`;
    }),
    `S-44   not built: ${VARIANTS.map((v, i) => `${v}: badge ${share(c.variants[i].badge)} %, ${c.variants[i].wrong} of ${c.variants[i].badge} wrong`).join('; ')}; ${(c.perhaps / LISTS).toFixed(1)} a list are "perhaps" and cheaper than the shop's price, or all it has`,
  ]), `S-38 ${rest.lists} lists without one after three checks, ${rest.all} of them would have one if everything were known; [if only this were known / if only this were not]:`,
  ...CAUSES.map((x) => `S-38   ${UNKNOWN[x]}: ${rest.alone[x]} / ${rest.without[x]}`),
  `S-38 ${rest.two} of them have two shops with the whole list: a best by the till alone ${rest.till}, for as much too (S-18) ${rest.unit}, with the shops' other packs that are cheaper both ways (S-27) ${rest.packs}, with sizes that are not known (S-35) 0`,
  ...count.flatMap((c, n) => [0, 1].flatMap((against) => c.claims[against].filter((x) => x.short > WRONG).map((x) => `S-44 wrong by ${['the rules', 'another size'][against]}, check ${n + 1}, list ${x.list}, € ${(x.short / 100).toFixed(2)}: ${x.why}`))),
  ...count[2].claims[ALL].filter((x) => x.what === 'badge' && x.short > WRONG).map((x) => `S-44 a dearer shop, list ${x.list}, € ${(x.short / 100).toFixed(2)}: ${x.why}`),
  ...count[2].claims[ALL].filter((x) => !['badge', 'anyBadge', 'anyShop', 'anyItem'].includes(x.what) && x.short > WRONG).slice(0, 25).map((x) => `S-44 wrong, list ${x.list}, € ${(x.short / 100).toFixed(2)}: ${x.why}`),
  ...STORES.map((s) => `S-38 products of twelve that ${s} is said not to have: ${CAUSES.filter((x) => lacks[s][x]).map((x) => `${UNKNOWN[x]} ${(lacks[s][x] / LISTS).toFixed(2)}`).join('; ')}`)].join('\n'));
  // by what Kompas had judged right no claim is wrong by a single cent, at the till and for as much at once, before it is rounded (S-48)
  expect(count.flatMap((c) => c.byRules)).toEqual([]);
  // a floor under what was measured (S-38) and a ceiling over what was wrong: a change that takes the best shop away from ordinary lists, or
  // gives it to a dearer one more often, has to be noticed
  expect(count.slice(1).map((c) => c.badge / LISTS >= 0.095)).toEqual([true, true]);
  expect(count.map((c) => c.claims[ALL].filter((x) => x.what === 'badge' && x.short > WRONG).length / LISTS <= 0.02)).toEqual([true, true, true]);
}, 180_000);

// 200 lists say too little about how often a claim is right: many more, with every question answered.
test('how far off the claims are, on many lists', async () => {
  const MANY = 3000, next = random(20261225), { db } = makeTestDb();
  const strict = { anyBadge: { named: 0, wrong: 0 }, anyShop: { named: 0, wrong: 0 } };
  const all: Claim[] = [], named = { badge: 0, anyBadge: 0, split: 0, anyShop: 0, saves: 0, item: 0, anyItem: 0 };
  let twoPrices = 0; // the items that have a price at two shops at the least: only of those one can be called the cheapest
  for (let n = 0; n < MANY; n++) {
    const w = ordinaryList(next);
    const judged = new Map([...await readVerdicts(db, w.wanted, w.found)].map(([id, rows]): [number, Judged[]] => [id, rows.map((j): Judged => {
      if (!j.unjudged) return j;
      const yes = w.yes.get(j.quote.title)!;
      return { quote: j.quote, yes, verdict: yes >= 0.9 ? 'use' : yes >= 0.5 ? 'alternative' : 'drop' };
    })]));
    const m = price(w, judged), mine = claims(w, m, judged);
    twoPrices += [...m.items.values()].filter((x) => x.lines.filter((l) => !l.estimated).length > 1).length;
    all.push(...mine);
    // a shop that misses something as a rival too: what it misses at 0,6 times the cheapest price elsewhere, as a guess is taken at its least
    const least = (s: string) => [...m.items.values()].reduce((a, x) => a + (x.best ? x.lines.find((l) => l.store === s)?.cents ?? 0.6 * x.best.cents : 0), 0);
    const kept = { badge: m.totals.every((t) => t.best || !t.missing || least(t.store) > (m.totals.find((x) => x.best)?.totalCents ?? 0)), split: m.totals.every((t) => !t.missing || least(t.store) >= m.plans.two_stores.totalCents + 200) };
    for (const x of mine) if ((x.what === 'anyBadge' && kept.badge) || (x.what === 'anyShop' && kept.split)) { const k = strict[x.what]; k.named++; k.wrong += Number(x.short > WRONG); }
    for (const what of ['badge', 'anyBadge', 'split', 'anyShop', 'saves', 'item', 'anyItem'] as const) if (mine.some((x) => x.what === what)) named[what]++;
  }
  const of = (what: Claim['what']) => all.filter((x) => x.what === what);
  const off = (xs: Claim[], by: number) => xs.filter((x) => x.short > by).map((x) => x.short).sort((a, b) => b - a);
  const percent = (x: number, y: number) => `${Math.round((x * 1000) / Math.max(1, y)) / 10} %`;
  console.log((['badge', 'anyBadge', 'split', 'anyShop', 'saves', 'item', 'anyItem'] as const).map((what) => {
    const xs = of(what), wrong = off(xs, WRONG);
    return `S-51 on ${MANY} lists, ${what}: ${xs.length} on ${percent(named[what], MANY)} of them; ${percent(wrong.length, xs.length)} really more than € 0.10 dearer, by € ${(wrong.reduce((a, x) => a + x, 0) / Math.max(1, wrong.length) / 100).toFixed(2)} on average, ${((wrong[0] ?? 0) / 100).toFixed(2)} at worst`;
  }).join('\n'));
  console.log(`S-61 on ${MANY} lists: a cheapest shop for ${of('item').length} of the ${twoPrices} items with a price at two shops, ${percent(of('item').length, twoPrices)}`);
  console.log(`on ${MANY} lists, a shop that misses something taken as a rival: ${JSON.stringify(strict)}`);
  // ceilings a little above what was measured: 7,5, 3,6, 1,8 and 2,3 %, and floors under 10,7 % of the lists and 42,8 % of the items
  const wrong = (what: Claim['what']) => off(of(what), WRONG).length / of(what).length;
  expect([of('badge').length > 200, wrong('badge') <= 0.09, wrong('split') <= 0.04, wrong('saves') <= 0.03, wrong('item') <= 0.03, of('item').length / twoPrices >= 0.4]).toEqual([true, true, true, true, true, true]);
}, 180_000);
