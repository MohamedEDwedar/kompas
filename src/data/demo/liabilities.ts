// PlanLiabilities' "Aankopen" list (prototype/parts/4b-extra-screens.html:224-228) — no `purchases` table
// exists yet (fixture.ts: "Phase 6c moves it"), so these three rows live here as a plain demo literal,
// same pattern as src/data/repos/candidates.ts's CANDIDATES (task-5-fix1.md ruling R5: demo-only literals
// live in src/data/demo/*, not inline in a hook).
import type { LiabilityRow } from '../repos/liabilities';

export interface LiabilityPurchaseRaw {
  name: string;
  // Row avatar (prototype/parts/4b-extra-screens.html:225-227's literal `.avatar` initials/--c): not
  // derivable from `name` by Avatar.tsx's own algorithm ("bol.com" has no space, so that gives "B", not
  // "BC") — task-9-brief.md's Step 2, added here since Screen/PlanLiabilities genuinely needs it (D2
  // screen-dispatch-common.md "hook is missing a field the prototype needs").
  // Nullable: a real (non-demo) purchase has no literal, so the hook falls back to initialsOf(name).
  initials: string | null;
  categoryKey: string;
  amountCents: number;
  // The second line, verbatim from the markup (English source) — for rows without an instalment plan.
  note: string;
  // A Klarna instalment plan: the hook composes the second line with compose.ts's klarnaPlan() from these
  // (parts × amount/parts · next due day), exactly as a pending transaction row does (useTransactions.ts).
  plan: { parts: number; dueDay: number } | null;
  chip: 'e-mail' | 'unknown' | null;
  // Only bol.com's row is a real link in the app (prototype's own `onclick="go('tx-detail-pending')"` is
  // demo-only wiring to the same pending-purchase transaction, now the real /purchases/:id route —
  // task-9-brief.md Step 2); Zalando and the unmatched Klarna row have nowhere to go yet.
  route: string | null;
  // The "(purchase unknown)" row only: what Sheet/PurchaseAssign needs — the provider's liability (null in
  // the demo), its name, and the first payment the bank showed (UI spec §5.40, §12 item 21).
  assign?: { liabilityId: number | null; label: string; amountCents: number; date: string } | null;
  // The receipt behind a pay-later purchase read from e-mail (shared as `receipt`), and the liability_purchases row (a hand-added one is editable).
  receiptId?: number; liabilityPurchaseId?: number;
}

export const LIABILITY_PURCHASES: LiabilityPurchaseRaw[] = [
  { name: 'bol.com', initials: 'BC', categoryKey: 'kleding', amountCents: 10300, note: '', plan: { parts: 3, dueDay: 5 }, chip: 'e-mail', route: '/purchases/demo-bol-103' },
  { name: 'Zalando', initials: 'ZA', categoryKey: 'overig', amountCents: 20600, note: 'Pay later · due 28 Sep', plan: null, chip: 'e-mail', route: null },
  { name: 'Klarna (purchase unknown)', initials: 'KL', categoryKey: 'openstaand', amountCents: 10300, note: 'seen on bank 5 Aug · assign a shop', plan: null, chip: 'unknown', route: null, assign: { liabilityId: null, label: 'Klarna', amountCents: 10300, date: '2026-08-05' } },
];

// Today's Openstaand tile (kompas-ui-spec.md §11.2 Liabilities): Klarna € 412 = Zalando € 103 + Coolblue
// € 309. The Plan → Openstaand purchase list above predates that spec line and keeps its own rows.
export const TODAY_LIABILITY_PARTS = [
  { name: 'Zalando', cents: 10300 },
  { name: 'Coolblue', cents: 30900 },
];

// Today's explain in the prototype (sh-explain): 3300 − 1830 − 165 − 250 − 642,70 − 103 = € 309,30, € 28 a day over 11 days.
export const DEMO_INSTALMENTS = [{ label: 'Klarna · bol.com', date: '2026-10-05', amountCents: 10300 }];

// The prototype's Outstanding frame with an unknown balance (s-plan-liabilities-unknown, s-today-outstanding-unknown): Riverty, seen on the bank only.
export const DEMO_LIABILITY_UNKNOWN: LiabilityRow = {
  id: 2, label: 'Riverty', initials: 'RV', openingBalanceCents: 0, currentBalanceCents: 0, instalmentCents: 4120, dueDay: 8, provider: 'riverty', balanceSource: 'unknown',
  lastPayment: { cents: 4120, date: '2026-09-08' }, nextDue: { date: '2026-10-08', cents: 4120 }, paths: { bank: true, mail: false },
};
export const DEMO_UNKNOWN_PURCHASES: LiabilityPurchaseRaw[] = [
  { name: 'Riverty (purchase unknown)', initials: 'RV', categoryKey: 'openstaand', amountCents: 4120, note: 'seen on bank 8 Sep', plan: null, chip: null, route: null, liabilityPurchaseId: 0 },
];
