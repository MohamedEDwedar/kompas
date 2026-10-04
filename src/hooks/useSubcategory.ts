import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getGroceriesTree, getProducts, getSubcategoryExtras } from '@/data/repos/analytics';
import { getSetting } from '@/data/repos/settings';
import { demoAnalytics } from '@/data/demo/analytics';
import { tr, trStored, trName } from '@/i18n';
import { itemName } from '@/i18n/itemName';
import { cycleRange, shareOfParentVisits, vsPreviousPeriod, median6Periods } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { resolveBySlug, slugify, titleFromSlug } from '@/lib/slug';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { analyticsInput } from './analyticsInput';
import { FORMATTED } from '@/lib/queryMeta';

export interface SubcategoryProductRow {
  slug: string;
  name: string;
  // Latin abbreviation for the RankedRow avatar, sliced from the Dutch source name (never the
  // translated `name`) — matches the prototype's own PRODUCTS.map(p=>p[0].slice(0,2).toUpperCase())
  // (7b-extra-js.html:46), which stays Latin in every language, e.g. ar: BA/AP/DR/MA/AA.
  initials: string;
  buys: number;
  cents: number;
  delta: string;
  trend: 'up' | 'down' | 'flat';
}

export interface SubcategoryModel {
  sub: string;
  rangeLabel: string;
  amountCents: number;
  metaLabel: string;
  deltaChip: string;
  medianChip: string | null;
  products: SubcategoryProductRow[];
}

export interface SubcategoryInput {
  now: Date;
  lang: Lang;
  cycle: Cycle;
  products: (typeof demoAnalytics.products[number] & { nameEn?: string | null; nameAr?: string | null })[];
  // The matched row from the level-2 tree (name/cents/pct/delta) and its detail-only extras (visits,
  // 6-period median). Only Fruit has a subcategoryExtras entry — see that const's header comment in
  // src/data/demo/analytics.ts for why the other eight are Phase-4 gaps, not oversights here.
  subcatRow: (typeof demoAnalytics.subcats)[number] | undefined;
  extra: { visits: number; medianCents: number | null } | undefined;
}

export function buildSubcategory(i: SubcategoryInput, sub: string): SubcategoryModel {
  const row = i.subcatRow;
  const extra = i.extra ?? { visits: 0, medianCents: null };
  return {
    // delta is either a formatted amount (never mirrors per language, AGENTS.md §3) or the literal "nieuw"
    // (Aardbeien has no prior-period data) — tr() only actually translates the latter (task-5-fix1.md
    // ruling R7), same as name.
    sub: trStored(sub, i.lang),
    rangeLabel: cycleRange(formatDay(i.cycle.start, 'en'), formatDay(i.cycle.end, 'en'), i.lang),
    amountCents: row?.cents ?? 0,
    // lowercase "boodschappen" — the prototype's own mid-sentence text (4c-extra-screens.html:25 "13 %
    // van boodschappen"), distinct from the capitalised category title used elsewhere.
    metaLabel: shareOfParentVisits(row?.pct ?? 0, 'groceries', extra.visits, i.lang),
    deltaChip: vsPreviousPeriod(row?.delta ?? '± 0', i.lang),
    medianChip: extra.medianCents != null ? median6Periods(formatCents(extra.medianCents, { lang: i.lang, whole: true }), i.lang) : null,
    products: i.products.map((p) => ({ ...p, slug: slugify(p.name), initials: p.name.slice(0, 2).toUpperCase(), name: itemName({ name: p.name, canonicalName: p.name, nameEn: p.nameEn ?? null, nameAr: p.nameAr ?? null }, i.lang).main, delta: tr(p.delta, i.lang) })),
  };
}

export function useSubcategory(subSlug: string) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const client = useQueryClient();
  return useQuery({
    queryKey: [qk.subcategory, demo, state, lang, subSlug], meta: FORMATTED,
    queryFn: async (): Promise<SubcategoryModel> => {
      const db = getDb();
      const stored = await getSetting<number>(db, 'payday');
      const cycle = cycleFor(stored ?? 1, now);
      // One load of the analytics input for the three reads below (it was loaded three times).
      const input = demo ? undefined : await analyticsInput(client, db, cycle, { demo, state, payday: stored });
      const [products, subcats, extra] = await Promise.all([getProducts(db, subSlug, demo, cycle, input), getGroceriesTree(db, cycle, demo, input), getSubcategoryExtras(db, cycle, subSlug, demo, input)]);
      const subcatRow = resolveBySlug(subcats, subSlug);
      const sub = subcatRow?.name ?? titleFromSlug(subSlug);
      return buildSubcategory({ now, lang, cycle, products, subcatRow, extra }, sub);
    },
  });
}
