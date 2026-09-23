import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listLiabilities, listLiabilityPurchases, type LiabilityPurchaseRow, type LiabilityRow } from '@/data/repos/liabilities';
import { t, tr } from '@/i18n';
import { klarnaPlan, outstandingAtProvider } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { nextMonthlyOccurrence } from '@/lib/dateMath';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

// prototype/parts/7-js.html initials(): the same split-on-"·"/"," rule used elsewhere, kept here only as
// a fallback for a liability without its own `initials` override (see src/data/schema.ts's comment —
// same nullable-override pattern as incomeSources' own `initials` column; a one-word label like "Klarna"
// gives only "K" here, so LiabilityCard's own literal "KL" (prototype/parts/4b-extra-screens.html:218)
// comes from the column instead, task-9 fix round 1 controller ruling 2).
function initialsOf(name: string): string {
  const words = name.replace(/[·,].*$/, '').split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
}

export interface LiabilityModel {
  id: number;
  label: string;
  initials: string;
  sourcesLabel: string | null;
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
  demo: boolean;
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
      initials: l.initials ?? initialsOf(l.label),
      // "bank ✓ · e-mail ✓ · PSD2 –" (prototype/parts/4b-extra-screens.html:220): a per-connection status
      // line with no source columns in the `liabilities` table yet — every demo liability (only Klarna
      // today) reads the same dictionary id (task-9-brief.md Step 2, missing-field ruling).
      // Demo-only: outside demo there is no source status to report, so the line is hidden (null).
      sourcesLabel: i.demo ? t('bank-e-mail-psd2', i.lang) : null,
      outstandingCents: l.currentBalanceCents,
      next: nextDate && l.instalmentCents != null ? { cents: l.instalmentCents, date: formatDay(nextDate, i.lang) } : null,
      // Also demo-only: with no payment ledger a real "last payment" would be invented.
      last: i.demo && nextDate && l.instalmentCents != null ? { cents: l.instalmentCents, date: formatDay(lastIso, i.lang) } : null,
    };
  });
  return {
    // Composer argument is Dutch-source (task-5-fix1.md ruling R3) — outstandingAtProvider itself tr()s.
    meta: outstandingAtProvider(formatCents(totalCents, { whole: true }), i.liabilities.length, nextDateNl ?? '', i.lang),
    liabilities,
    purchases: i.purchases.map((p) => ({
      name: tr(p.name, i.lang),
      initials: p.initials ?? initialsOf(p.name),
      categoryKey: p.categoryKey,
      amountCents: p.amountCents,
      // Composed like useTransactions.ts's pending row (klarnaPlan over the next due day), not a literal.
      note: p.plan
        ? klarnaPlan(p.plan.parts, Math.round(p.amountCents / p.plan.parts), formatDay(nextMonthlyOccurrence(p.plan.dueDay, i.now), 'nl'), i.lang)
        : tr(p.noteNl, i.lang),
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
      const [liabilities, purchases] = await Promise.all([listLiabilities(db), listLiabilityPurchases(db, demo)]);
      return buildLiabilities({ now, lang, demo, liabilities, purchases });
    },
  });
}
