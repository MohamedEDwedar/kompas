// PlanLiabilities' "Aankopen" list (prototype/parts/4b-extra-screens.html:224-228) — no `purchases` table
// exists yet (fixture.ts: "Phase 6c moves it"), so these three rows live here as a plain demo literal,
// same pattern as src/data/repos/candidates.ts's CANDIDATES (task-5-fix1.md ruling R5: demo-only literals
// live in src/data/demo/*, not inline in a hook).
export interface LiabilityPurchaseRaw {
  name: string;
  amountCents: number;
  // Dutch-source second line, verbatim from the markup.
  noteNl: string;
  chip: 'e-mail' | 'unknown' | null;
}

export const LIABILITY_PURCHASES: LiabilityPurchaseRaw[] = [
  { name: 'bol.com', amountCents: 10300, noteNl: '3 × € 34,33 · volgende 5 okt', chip: 'e-mail' },
  { name: 'Zalando', amountCents: 20600, noteNl: 'Betaal later · vervalt 28 sep', chip: 'e-mail' },
  { name: 'Klarna (aankoop onbekend)', amountCents: 10300, noteNl: 'gezien op bank 5 aug · wijs een winkel toe', chip: 'unknown' },
];
