import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listLiabilities, listLiabilityPurchases, type LiabilityPurchaseRow, type LiabilityRow } from '@/data/repos/liabilities';
import { t, tr } from '@/i18n';
import { outstandingAtProvider } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { nextMonthlyOccurrence } from '@/lib/dateMath';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

// prototype/parts/4b-extra-screens.html:218's own LiabilityCard avatar is static markup, literally "KL"
// for Klarna — not run through prototype/parts/7-js.html's shared `initials()` (which, for a one-word
// name like "Klarna", would give just "K": `.slice(0,2)` of a 1-element word array is still 1 word). A
// single-word label instead takes that word's own first two letters, which reproduces "KL" here without
// changing multi-word behaviour (task-9 fix).
function initialsOf(name: string): string {
  const words = name.replace(/[·,].*$/, '').split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
}

export interface LiabilityModel {
  id: number;
  label: string;
  initials: string;
  sourcesLabel: string;
  outstandingCents: number;
  next: { cents: number; date: string } | null;
  last: { cents: number; date: string } | null;
}

export interface LiabilityPurchaseModel {
  name: string;
  initials: string;
  categoryKey: string;
  amountCents: number;
  note: string;
  chip: 'e-mail' | 'unknown' | null;
  route: string | null;
}

export interface LiabilitiesModel {
  meta: string;
  liabilities: LiabilityModel[];
  purchases: LiabilityPurchaseModel[];
}

export interface LiabilitiesInput {
  now: Date;
  lang: Lang;
  liabilities: LiabilityRow[];
  purchases: LiabilityPurchaseRow[];
}

export function buildLiabilities(i: LiabilitiesInput): LiabilitiesModel {
  const totalCents = i.liabilities.reduce((a, l) => a + l.currentBalanceCents, 0);
  let nextDateNl: string | null = null;
  const liabilities: LiabilityModel[] = i.liabilities.map((l) => {
    const nextDate = l.dueDay != null ? nextMonthlyOccurrence(l.dueDay, i.now) : null;
    // The demo has no per-payment ledger yet (fixture: instalment is a fixed monthly amount) — "last
    // payment" is one cadence before `next`.
    const [ny, nm, nd] = (nextDate ?? '2026-01-01').split('-').map(Number);
    const lastDate = new Date(ny, nm - 2, nd);
    const lastIso = `${lastDate.getFullYear()}-${String(lastDate.getMonth() + 1).padStart(2, '0')}-${String(lastDate.getDate()).padStart(2, '0')}`;
    if (nextDate) nextDateNl = nextDateNl ?? formatDay(nextDate, 'nl');
    return {
      id: l.id,
      label: l.label,
      initials: initialsOf(l.label),
      // "bank ✓ · e-mail ✓ · PSD2 –" (prototype/parts/4b-extra-screens.html:220): a per-connection status
      // line with no source columns in the `liabilities` table yet — every demo liability (only Klarna
      // today) reads the same dictionary id (task-9-brief.md Step 2, missing-field ruling).
      sourcesLabel: t('bank-e-mail-psd2', i.lang),
      outstandingCents: l.currentBalanceCents,
      next: nextDate && l.instalmentCents != null ? { cents: l.instalmentCents, date: formatDay(nextDate, i.lang) } : null,
      last: nextDate && l.instalmentCents != null ? { cents: l.instalmentCents, date: formatDay(lastIso, i.lang) } : null,
    };
  });
  return {
    // Composer argument is Dutch-source (task-5-fix1.md ruling R3) — outstandingAtProvider itself tr()s.
    meta: outstandingAtProvider(formatCents(totalCents, { whole: true }), i.liabilities.length, nextDateNl ?? '', i.lang),
    liabilities,
    purchases: i.purchases.map((p) => ({
      name: tr(p.name, i.lang),
      initials: p.initials,
      categoryKey: p.categoryKey,
      amountCents: p.amountCents,
      note: tr(p.noteNl, i.lang),
      chip: p.chip,
      route: p.route,
    })),
  };
}

export function useLiabilities() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['liabilities', demo, state, lang],
    queryFn: async (): Promise<LiabilitiesModel> => {
      const db = getDb();
      const [liabilities, purchases] = await Promise.all([listLiabilities(db), listLiabilityPurchases(db)]);
      return buildLiabilities({ now, lang, liabilities, purchases });
    },
  });
}
