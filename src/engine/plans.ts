export interface PlanItem { itemId: number; perStore: ReadonlyMap<string, number> }
export type PlanKind = 'per_item' | 'one_store' | 'two_stores';
export interface Plan { totalCents: number; priced: number; unpriced: number; savingCents: number | null; byStore: Record<string, number[]>; notHere: number[] }

// Each priced item bought at its cheapest store within `stores` (ties by store id); the rest are notHere.
function build(priced: PlanItem[], unpriced: number, stores: string[], usual: string | null): Plan {
  const byStore: Record<string, number[]> = {};
  const notHere: number[] = [];
  let total = 0, baseline = 0;
  for (const it of priced) {
    let pick: string | null = null;
    for (const s of [...stores].sort()) {
      const c = it.perStore.get(s);
      if (c !== undefined && (pick === null || c < it.perStore.get(pick)!)) pick = s;
    }
    if (pick === null) { notHere.push(it.itemId); continue; }
    total += it.perStore.get(pick)!;
    (byStore[pick] ??= []).push(it.itemId);
    baseline += (usual !== null ? it.perStore.get(usual) : undefined) ?? Math.min(...it.perStore.values());
  }
  return { totalCents: total, priced: priced.length, unpriced, savingCents: usual === null ? null : baseline - total, byStore, notHere };
}

// Among the candidate sets covering the most items: lowest total, then the set covering more, then the ids.
function best(priced: PlanItem[], unpriced: number, sets: string[][], usual: string | null): Plan {
  const cands = sets.map((s) => ({ key: s.join(','), p: build(priced, unpriced, s, usual) }));
  const covered = (p: Plan) => p.priced - p.notHere.length;
  const most = Math.max(...cands.map((x) => covered(x.p)));
  return cands.filter((x) => covered(x.p) === most)
    .sort((a, b) => a.p.totalCents - b.p.totalCents || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))[0].p;
}

export function plans(items: PlanItem[], usualStore: string | null): Record<PlanKind, Plan> {
  const priced = items.filter((i) => i.perStore.size > 0);
  const unpriced = items.length - priced.length;
  const stores = [...new Set(priced.flatMap((i) => [...i.perStore.keys()]))].sort();
  if (!stores.length) {
    const zero = build(priced, unpriced, [], usualStore);
    return { per_item: zero, one_store: zero, two_stores: zero };
  }
  const one = best(priced, unpriced, stores.map((s) => [s]), usualStore);
  const pairs = stores.flatMap((a, i) => stores.slice(i + 1).map((b) => [a, b]));
  return {
    per_item: build(priced, unpriced, stores, usualStore),
    one_store: one,
    two_stores: pairs.length ? best(priced, unpriced, pairs, usualStore) : one,
  };
}
