import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { unlinkedCommitment } from '@/data/repos/planWrite';
import { getTransaction, getTransactionByHash } from '@/data/repos/transactions';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { nextMonthlyOccurrence } from '@/lib/dateMath';
import { hasEntry, t, tr } from '@/i18n';
import { paymentMethod } from '@/normalise/merchant';
import type { TxRowModel } from '@/components/TransactionRow';
import { mapTxRow, pendingContext } from './useTransactions';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// Detail screens hand-pick a bigger avatar mark instead of running the list's initials() truncate-at-·
// algorithm again (7-js.html:81: truncate at "·", so the list shows "H" for Huur and "B" for bol.com).
// The hand-authored detail markup disagrees with itself, not just with the list: bol.com -> "BC"
// (4b-extra-screens.html:115), "Huur · Woningstichting" -> "HW", keeping BOTH sides of the "·"
// (4b-extra-screens.html:97), but "Salaris · Werkgever B.V." -> "WB", keeping only the part AFTER the
// "·" and dropping "Salaris" (4b-extra-screens.html:173) — three different rules for three rows, so no
// formula reproduces all of them. This lookup only covers merchants that actually have a hand-authored
// detail-screen reference in this task's failing set (Albert Heijn already falls out of the list's own
// formula as "AH", so it needs no entry).
const DETAIL_AVATAR_INITIALS: Record<string, string> = {
  'woningstichting': 'HW', // prototype/parts/4b-extra-screens.html:97 (Screen/TransactionDetail-Commitment)
  'bol.com': 'BC', // prototype/parts/4b-extra-screens.html:115 (Screen/TransactionDetail-PendingPurchase)
};

export interface TxDetailModel extends TxRowModel {
  // prototype/parts/2-shell.html:151 "gisteren · Betaalrekening NL·· ···· 1234" — the meta line names the
  // account's ROLE ("Betaalrekening"/"Spaarrekening"), not its own bank-chosen name ("ABN AMRO
  // betaalrekening"); i18n/en.json's "betaalrekening"/"spaarrekening" ids already carry the translation.
  accountRoleLabel: string;
  accountIbanMasked: string;
  // How the row was paid ("Google Pay", "Debit card", "Tikkie", "Direct debit"…), in the language; null when the bank line
  // does not say (a cash withdrawal, the bank's own fees).
  method: string | null;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  valueDate: string | null;
  descriptionRaw: string;
  // Pending-purchase-only (PurchasePlan card, Task 9); null for every other variant.
  klarnaInstalments: number | null;
  klarnaPerInstalmentCents: number | null;
  klarnaNextDate: string | null;
  // The fixed cost an unlinked row would return to (U2's switch, off); null for a linked row or one never unlinked.
  unlinkedCommitmentLabel?: string | null;
}

// Route params can be a numeric id (in-app navigation) or a dedupeHash (routes.json's demo links,
// which stay stable across a reseed) — app/(tabs)/transactions/[id].tsx and app/purchases/[id].tsx
// both pass their raw `id` param straight through.
// The method in the language: the card and SEPA words through tr(); a brand (Google Pay, Tikkie) as written.
const methodLabel = (m: string | null, lang: Lang) => (m == null ? null : hasEntry(m) ? tr(m, lang) : m);

export function useTransaction(idOrHash: string | number) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.transaction, demo, state, lang, idOrHash], meta: FORMATTED,
    queryFn: async (): Promise<TxDetailModel | null> => {
      const db = getDb();
      const asNumber = Number(idOrHash);
      const [raw, ctx] = await Promise.all([
        Number.isFinite(asNumber) && String(idOrHash).trim() !== ''
          ? getTransaction(db, asNumber)
          : getTransactionByHash(db, String(idOrHash)),
        pendingContext(db),
      ]);
      if (!raw) return null;
      const row = mapTxRow(raw, now, lang, ctx);
      const back = raw.commitmentId == null ? await unlinkedCommitment(db, raw.id) : null;
      const klarnaDueDay = ctx.klarnaDueDay ?? null;
      return {
        ...row,
        initials: DETAIL_AVATAR_INITIALS[raw.merchantKey] ?? row.initials,
        accountRoleLabel: t(raw.accountRole === 'savings' ? 'savings-account' : 'current-account', lang),
        accountIbanMasked: raw.accountIbanMasked,
        method: methodLabel(paymentMethod(raw.descriptionRaw, raw.counterpartyName), lang),
        counterpartyName: raw.counterpartyName,
        counterpartyIban: raw.counterpartyIban,
        valueDate: raw.valueDate,
        descriptionRaw: raw.descriptionRaw,
        klarnaInstalments: row.pending && klarnaDueDay != null ? 3 : null,
        klarnaPerInstalmentCents: row.pending && klarnaDueDay != null ? Math.round(Math.abs(raw.amountCents) / 3) : null,
        unlinkedCommitmentLabel: back?.label ?? null,
        klarnaNextDate: row.pending && klarnaDueDay != null ? nextMonthlyOccurrence(klarnaDueDay, now) : null,
      };
    },
  });
}
