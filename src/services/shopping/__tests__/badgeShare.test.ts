import { makeTestDb } from '@/data/__tests__/testDb';
import { priceVerdicts } from '@/data/schema';
import { parseOffer, priceFor } from '@/engine/offers';
import type { Quote } from '@/engine/priceTypes';
import { parseSize, productSize } from '@/integrations/prices/providers/common';
import { fakeQuote } from '@/integrations/prices/testing';
import { extractQuantity } from '@/normalise/item';
import { classifierFetch } from '@/test-utils/classifierFetch';
import { judgeEquivalence, readVerdicts, type Judged, type Wanted } from '../equivalence';
import { buildPriceModel, type PriceModel } from '../prices';

// Clarity C11 (S-38): how often a list gets a best shop at all. A rule that is right and names nothing is of no use, so this measures it on
// ordinary lists of 12 products at Albert Heijn, Jumbo and Lidl, after one, two and three checks. The lists are made up (a fixed seed); how a
// shop writes its sizes, how many products a search gives and what Lidl has come from the recordings of 4 October 2026 (docs/stores.md).
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? 'ts-key' : null)) }));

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
  items: { id: number; qty: number; unit: null }[]; wanted: Map<number, Wanted>; found: Map<number, Quote[]>;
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
  const w: World = { items: [], wanted: new Map(), found: new Map(), yes: new Map(), inside: new Map(), real: () => { throw new Error('not made yet'); } };
  const real = new Map<string, Quote>();
  goods.forEach(([name, cents, measure, sizes, ah], n) => {
    const id = n + 1, usual = sizes[0][1];
    // the size that is usually bought is known for what was bought before with a size on the receipt
    const known = next() < 0.35;
    w.items.push({ id, qty: next() < 0.8 ? 1 : 2, unit: null });
    w.wanted.set(id, known ? { name, unit: measure, sizeNorm: usual } : { name, unit: null, sizeNorm: null });
    const quotes: Quote[] = [];
    const put = (q: Quote, amount: number) => { quotes.push(q); w.inside.set(q, { sizeNorm: amount, unit: measure }); };
    const price = (store: string, amount: number, brand: number) => Math.max(15, Math.round(cents * (amount / usual) ** 0.9 * level[store] * brand * (0.94 + next() * 0.12)));
    for (const store of STORES) real.set(`${id}|${store}`, fakeQuote(store, `${store} ${name}`, { priceCents: price(store, usual, 1), sizeNorm: usual, unit: measure, sourceId: `real-${store}` }));
    for (const store of ['ah', 'jumbo']) {
      const has = next() > 0.04; // now and then a shop has only something like it
      for (let k = 0; k < 10; k++) {
        const right = has && next() < (k < 5 ? 0.8 : 0.5);
        const [text, amount] = next() < 0.55 ? sizes[0] : pick(sizes);
        const written = next() < 0.04 ? '' : store === 'ah' && ah ? ah(amount, next) : text;
        const title = `${store} merk${k} ${name}${right ? '' : ' anders'}`;
        const { sizeNorm, unit } = store === 'ah' ? parseSize(written) : productSize(`${title} ${written}`, '');
        const priceCents = k === 0 ? Math.round(real.get(`${id}|${store}`)!.priceCents * (amount / usual) ** 0.9) : price(store, amount, 1 + next());
        const offer = next() < 0.08 ? parseOffer(pick(['25% korting', '1+1 gratis', '2e halve prijs']), null, null) : undefined;
        put(fakeQuote(store, title, { priceCents, sizeNorm, unit, offer, sourceId: store }), amount);
        const fits = !known || (amount >= usual / 2 && amount <= usual * 2);
        w.yes.set(title, right && fits ? (next() < 0.88 ? 0.95 : 0.7) : next() < 0.85 ? 0.1 : 0.6);
      }
    }
    if (next() < 0.08) { // one of this week's deals in the shop
      const [text, amount] = measure === 'kg' && next() < 0.5 ? (['Per kilo', 1] as Size) : next() < 0.4 ? (['Per stuk', usual] as Size) : sizes[0];
      const title = `lidl actie ${name}`, regular = price('lidl', amount, 1);
      put(fakeQuote('lidl', title, { priceCents: regular, ...parseSize(text), offer: { kind: 'fixed_price', priceCents: Math.round(regular * 0.75), validFrom: null, validUntil: '2026-10-11', text: '-25%' }, sourceId: 'lidl' }), amount);
      w.yes.set(title, 0.95);
    }
    if (next() < 0.7) { // bought there in the last 90 days; the name on the receipt seldom has the size
      const [text, amount] = next() < 0.85 ? sizes[0] : pick(sizes);
      const title = `${name.toUpperCase()}${next() < 0.25 ? ` ${text}` : ''}`, size = extractQuantity(title);
      put(fakeQuote('lidl', title, { priceCents: price('lidl', amount, 1), sizeNorm: size?.quantity ?? null, unit: size?.unit ?? null, kind: 'receipt', sourceId: 'receipts', fetchedAt: '2026-09-12' }), amount);
    }
    w.found.set(id, quotes);
  });
  w.real = (id, store) => real.get(`${id}|${store}`)!;
  return w;
}

const price = (w: World, judged: Map<number, Judged[]>): PriceModel => buildPriceModel(w.items, judged, 'ah', DAY, w.wanted, { whole: true, complete: true });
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
      return j.unjudged && known.has('unjudged') ? { quote, yes, verdict: yes >= 0.9 ? 'use' : yes >= 0.5 ? 'alternative' : 'drop' } : { ...j, quote };
    }), ...real]];
  })));
}

/** What a best shop is worth: named again with everything known about the shops that were compared, the cheapest but not named then, or not the cheapest. */
function worth(w: World, m: PriceModel, judged: Map<number, Judged[]>): 'again' | 'open' | 'wrong' {
  const compared = m.totals.filter((t) => t.missing === 0).map((t) => t.store);
  const all = withKnown(w, m, judged, new Set<Cause>(['unjudged', 'receipts', 'sizes', 'guesses']));
  if (all.totals.find((t) => t.missing === 0 && compared.includes(t.store))?.store !== best(m)) return 'wrong';
  return best(all) === best(m) ? 'again' : 'open';
}
/** A change that is not built, to show what S-35 takes away: a product without a size is the pack most people buy. */
const ordinary = (w: World, judged: Map<number, Judged[]>): Map<number, Judged[]> => new Map([...judged].map(([id, rows]): [number, Judged[]] => {
  const { sizeNorm, unit } = w.real(id, 'lidl');
  return [id, rows.map((j): Judged => ((j.verdict === 'use' || j.unjudged) && noSize(j.quote, unit) ? { ...j, quote: { ...j.quote, sizeNorm, unit } } : j))];
}));
/**
 * Each shop with one pack per product: the one it is priced on, so that no other pack of it counts. With `better`, a change that is not built
 * either: the pack that is cheaper at the till and for as much than the one nearest to the size, when the shop has one.
 */
const onePack = (w: World, m: PriceModel, judged: Map<number, Judged[]>, better: boolean): Map<number, Judged[]> => new Map([...judged].map(([id, rows]): [number, Judged[]] => {
  const till = (q: Quote) => priceFor(q, w.items.find((i) => i.id === id)!.qty, DAY).cents, each = (q: Quote) => till(q) / q.sizeNorm!;
  const kept = new Map(m.items.get(id)!.lines.filter((l) => !l.estimated).map(({ store, chosen: c }): [string, Quote] => {
    const less = rows.map((j) => (j.verdict === 'use' ? j.quote : null)).filter((q) => q != null)
      .filter((q) => q.store === store && q.kind === c.kind && q.unit != null && q.unit === c.unit && q.sizeNorm! >= c.sizeNorm! / 2 && q.sizeNorm! <= c.sizeNorm! * 2 && till(q) < till(c) && each(q) < each(c));
    return [store, better && less.length ? less.reduce((a, b) => (each(b) < each(a) ? b : a)) : c];
  }));
  return [id, rows.map((j): Judged => (j.verdict === 'use' && kept.has(j.quote.store) && kept.get(j.quote.store) !== j.quote ? { ...j, verdict: 'drop' } : j))];
}));
/** The same prices and guesses as if every pack of a product held the same: what the till alone says. */
function tillOnly(w: World, m: PriceModel): PriceModel {
  const same = (quote: Quote): Quote => ({ ...quote, sizeNorm: 1, unit: 'pc' });
  return buildPriceModel(w.items, new Map([...m.items].map(([id, x]): [number, Judged[]] => [id, [
    ...x.lines.filter((l) => !l.estimated).map((l): Judged => ({ quote: same(l.chosen), verdict: 'use', yes: null })), ...x.alternatives.map((q): Judged => ({ quote: same(q), verdict: 'alternative', yes: null })),
  ]])), 'ah', DAY, undefined, { whole: true, complete: true });
}

test('how often an ordinary list of 12 products at three shops gets a best shop, after one, two and three checks', async () => {
  const next = random(20261004);
  const { db } = makeTestDb();
  const none = () => Object.fromEntries(CAUSES.map((c) => [c, 0])) as Record<Cause, number>;
  const count = [1, 2, 3].map(() => ({ badge: 0, split: 0, saves: 0, whole: [0, 0, 0, 0], questions: 0, two: 0, again: 0, open: 0, wrong: 0, options: [0, 1, 2].map(() => ({ badge: 0, wrong: 0 })) }));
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
      if (m.splitSavingCents != null) c.split++;
      if (m.plans.one_store.savingCents! > 0) c.saves++;
      c.whole[m.totals.filter((t) => t.missing === 0).length]++;
      if (best(price(w, new Map([...judged].map(([id, rows]) => [id, rows.filter((j) => j.quote.store !== 'lidl')]))))) c.two++;
      const cheaper = onePack(w, m, judged, true), size = price(w, ordinary(w, judged));
      ([[size, judged], [price(w, cheaper), cheaper], [price(w, ordinary(w, cheaper)), cheaper]] as const).forEach(([x, by], i) => { if (best(x)) { c.options[i].badge++; if (worth(w, x, by) === 'wrong') c.options[i].wrong++; } });
      if (check === 2) for (const s of STORES) for (const i of w.items) if (!m.items.get(i.id)!.lines.some((l) => l.store === s)) lacks[s][whyNot(judged.get(i.id)!.filter((j) => j.quote.store === s))]++;
      if (best(m)) { c.badge++; c[worth(w, m, judged)]++; } else if (check === 2) {
        rest.lists++;
        if (m.totals.filter((t) => t.missing === 0).length > 1) { rest.two++; if (best(tillOnly(w, m))) rest.till++; if (best(price(w, ordinary(w, onePack(w, m, judged, false))))) rest.unit++; if (best(size)) rest.packs++; }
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
    `S-38 after ${n + 1} check${n ? 's' : ''}: badge ${share(c.badge)} %, split ${share(c.split)} %, "saves" ${share(c.saves)} %, ${Math.round(c.questions / LISTS)} questions; without Lidl on the list badge ${share(c.two)} %`,
    `S-38   shops with the whole list: none ${share(c.whole[0])} %, one ${share(c.whole[1])} %, two ${share(c.whole[2])} %, three ${share(c.whole[3])} %`,
    `S-38   ${c.badge} badges; with everything known about the shops compared ${c.again} are named again, ${c.open} are the cheapest but not named, ${c.wrong} are not the cheapest`,
    `S-38   not built: ${['a product without a size taken as the ordinary pack', 'a shop priced on a pack that is cheaper both ways', 'both'].map((x, i) => `${x}: badge ${share(c.options[i].badge)} %, ${c.options[i].wrong} of ${c.options[i].badge} not the cheapest`).join('; ')}`,
  ]), `S-38 ${rest.lists} lists without one after three checks, ${rest.all} of them would have one if everything were known; [if only this were known / if only this were not]:`,
  ...CAUSES.map((x) => `S-38   ${UNKNOWN[x]}: ${rest.alone[x]} / ${rest.without[x]}`),
  `S-38 ${rest.two} of them have two shops with the whole list: a best by the till alone ${rest.till}, for as much too (S-18) ${rest.unit}, with the shops' other packs that are cheaper both ways (S-27) ${rest.packs}, with sizes that are not known (S-35) 0`,
  ...STORES.map((s) => `S-38 products of twelve that ${s} is said not to have: ${CAUSES.filter((x) => lacks[s][x]).map((x) => `${UNKNOWN[x]} ${(lacks[s][x] / LISTS).toFixed(2)}`).join('; ')}`)].join('\n'));
  // a floor under what was measured (S-38): a change that takes the best shop away from ordinary lists has to be noticed
  expect(count.map((c, n) => c.badge / LISTS >= [0.01, 0.05, 0.05][n])).toEqual([true, true, true]);
}, 180_000);
