import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listLiabilities, listLiabilityPurchases, type LiabilityPurchaseRow, type LiabilityRow } from '@/data/repos/liabilities';
import { t, tr, trStored } from '@/i18n';
import { balanceUnknownNext, klarnaPlan, outstandingAtProvider } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { nextInstalmentDay } from '@/engine/paidWindow';
import { nextMonthlyOccurrence } from '@/lib/dateMath';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { shareView, type Marker } from '@/sharing/markers';
import { markerView, type MarkerView } from '@/sharing/markerView';
import { demoSharedPurchases } from '@/data/demo/shared';
import { DEMO_LIABILITY_UNKNOWN, DEMO_UNKNOWN_PURCHASES } from '@/data/demo/liabilities';
import { FORMATTED } from '@/lib/queryMeta';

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
  // Phase 4: a liability first seen on the bank has no balance yet; Saldo aanpassen edits these values.
  balanceUnknown: boolean;
  edit: { liabilityId: number; label: string; balanceSource: 'derived' | 'owner' | 'unknown'; currentBalanceCents: number; instalmentCents: number | null; dueDay: number | null; firstPaymentDate: string | null };
}

export interface LiabilityPurchaseModel {
  name: string;
  initials: string;
  categoryKey: string;
  amountCents: number;
  note: string;
  chip: 'e-mail' | 'unknown' | null;
  route: string | null;
  // The "(aankoop onbekend)" row: Sheet/PurchaseAssign's props (UI spec §5.40, §12 item 21).
  assign?: { liabilityId: number | null; label: string; amountCents: number; date: string } | null;
  // The receipt a mail order made (shared as `receipt`: who added it, or the lock when Private; it opens the sharing sheet), and the
  // liability_purchases row of a hand-added purchase (it opens Sheet/PurchaseEdit).
  receiptId?: number; liabilityPurchaseId?: number; plan?: 'pay_later_30' | 'in_3'; marker?: MarkerView; priv?: boolean;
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
  marks?: Map<number, Marker>;
}

function shareFields(id: number, m: Marker, now: Date, lang: Lang): Pick<LiabilityPurchaseModel, 'receiptId' | 'marker' | 'priv'> {
  const marker = markerView(m, now, lang);
  return m.private || marker ? { receiptId: id, ...(marker ? { marker } : {}), ...(m.private ? { priv: true } : {}) } : {};
}

/** The next instalment, as the card and the explanation show it: the purchases' table (Phase 6c) wins over the monthly due day. */
export const nextInstalmentOf = (l: LiabilityRow, now: Date): { date: string | null; cents: number | null } => ({
  date: l.nextDue?.date ?? (l.dueDay != null ? nextInstalmentDay(l.dueDay, l.lastPayment?.date, amsterdamDay(now)) : null),
  cents: l.nextDue?.cents ?? l.instalmentCents,
});

export function buildLiabilities(i: LiabilitiesInput): LiabilitiesModel {
  const totalCents = i.liabilities.reduce((a, l) => a + l.currentBalanceCents, 0);
  let nextDay: string | null = null;
  const liabilities: LiabilityModel[] = i.liabilities.map((l) => {
    const { date: nextDate, cents: nextCents } = nextInstalmentOf(l, i.now);
    // The demo has no per-payment ledger yet (fixture: instalment is a fixed monthly amount) — "last
    // payment" is one cadence before `next`.
    const [ny, nm, nd] = (nextDate ?? '2026-01-01').split('-').map(Number);
    const lastDate = new Date(ny, nm - 2, nd);
    const lastIso = `${lastDate.getFullYear()}-${String(lastDate.getMonth() + 1).padStart(2, '0')}-${String(lastDate.getDate()).padStart(2, '0')}`;
    if (nextDate) nextDay = nextDay ?? formatDay(nextDate, 'en');
    return {
      id: l.id,
      label: l.label,
      initials: l.initials ?? initialsOf(l.label),
      // "bank ✓ · e-mail ✓ · live bank link –" (prototype/parts/4b-extra-screens.html:220) in demo. Real: the bank path is
      // always on (its instalments); e-mail when the provider's mail is read (Phase 6c); PSD2 is not offered.
      sourcesLabel: i.demo && l.balanceSource !== 'unknown' ? t('bank-e-mail-live-bank-link', i.lang) : t(l.paths.mail ? 'bank-e-mail' : 'bank-e-mail-2', i.lang),
      outstandingCents: l.currentBalanceCents,
      balanceUnknown: l.balanceSource === 'unknown',
      next: nextDate && nextCents != null ? { cents: nextCents, date: formatDay(nextDate, i.lang) } : null,
      // The demo has no payment ledger (one cadence before `next`); real rows read the latest bank instalment.
      last: i.demo
        ? nextDate && nextCents != null ? { cents: nextCents, date: formatDay(lastIso, i.lang) } : null
        : l.lastPayment ? { cents: l.lastPayment.cents, date: formatDay(l.lastPayment.date, i.lang) } : null,
      edit: { liabilityId: l.id, label: l.label, balanceSource: l.balanceSource, currentBalanceCents: l.currentBalanceCents, instalmentCents: l.instalmentCents, dueDay: l.dueDay, firstPaymentDate: l.lastPayment?.date ?? null },
    };
  });
  return {
    // Composer argument is Dutch-source (task-5-fix1.md ruling R3) — outstandingAtProvider itself tr()s.
    // Every provider's balance unknown (counted as 0): the meta line says so instead of "€ 0 at 1 provider".
    meta: nextDay && i.liabilities.length > 0 && i.liabilities.every((l) => l.balanceSource === 'unknown')
      ? balanceUnknownNext(nextDay, i.lang)
      : outstandingAtProvider(formatCents(totalCents, { lang: i.lang, whole: true }), i.liabilities.length, nextDay ?? '', i.lang),
    liabilities,
    purchases: i.purchases.map((p) => ({
      name: trStored(p.name, i.lang),
      initials: p.initials ?? initialsOf(p.name),
      categoryKey: p.categoryKey,
      amountCents: p.amountCents,
      // Composed like useTransactions.ts's pending row (klarnaPlan over the next due day), not a literal.
      note: p.plan
        ? klarnaPlan(p.plan.parts, Math.round(p.amountCents / p.plan.parts), formatDay(nextMonthlyOccurrence(p.plan.dueDay, i.now), 'en'), i.lang)
        : tr(p.note, i.lang), // app-made English source text (liabilities.ts), not data
      chip: p.chip,
      route: p.route,
      assign: p.assign ?? null,
      ...(p.liabilityPurchaseId != null && { liabilityPurchaseId: p.liabilityPurchaseId, plan: p.plan && p.plan.parts > 1 ? ('in_3' as const) : ('pay_later_30' as const) }),
      ...(p.receiptId != null && i.marks?.has(p.receiptId) ? shareFields(p.receiptId, i.marks.get(p.receiptId)!, i.now, i.lang) : {}),
    })),
  };
}

export function useLiabilities() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.liabilities, demo, state, lang, amsterdamDay(now)], meta: FORMATTED,
    queryFn: async (): Promise<LiabilitiesModel> => {
      const db = getDb();
      const [liabilities, purchases] = await Promise.all([listLiabilities(db), listLiabilityPurchases(db, demo)]);
      if (demo) {
        // The prototype's "balance unknown" frame (plan-liabilities-unknown): one provider with no purchase known and no balance typed.
        if (state === 'unknown') return buildLiabilities({ now, lang, demo, liabilities: [DEMO_LIABILITY_UNKNOWN], purchases: DEMO_UNKNOWN_PURCHASES });
        const m = buildLiabilities({ now, lang, demo, liabilities, purchases });
        return state === 'shared' ? { ...m, purchases: demoSharedPurchases(m.purchases) } : m;
      }
      // A mail order is a receipt and is shared as `receipt` (Lane R's share type). Without one there is nothing to ask, so no statement runs.
      const receiptIds = purchases.flatMap((p) => (p.receiptId != null ? [p.receiptId] : []));
      const { marks } = receiptIds.length ? await shareView(db, 'receipt', receiptIds) : { marks: undefined };
      return buildLiabilities({ now, lang, demo, liabilities, purchases, marks });
    },
  });
}
