// PlanFixedDetail's "Gezien" history and "Contract" row (prototype/parts/4b-extra-screens.html:196-206)
// for Huur — entirely static markup (no renderFixedDetail() JS function generates it), and the fixture
// carries only Huur's own current-cycle-adjacent transaction, not 2 more cycles of history or a lease
// contract row (Huur has no `contracts` fixture row the way Energie/Zorg/Telefoon/Internet/Auto do) — so
// these live here as a literal, demo-only, keyed by commitment id (task-5-fix2.md fix #5). Dates are
// Dutch-source ISO, translated the same way formatDay() translates any date (the generic day+month
// pattern rule, not a per-value dictionary literal).
export const FIXED_DETAIL_HISTORY: Record<number, { iso: string; amountCents: number }[]> = {
  1: [
    { iso: '2026-08-24', amountCents: 115000 },
    { iso: '2026-07-24', amountCents: 115000 },
    { iso: '2026-06-24', amountCents: 110000 },
  ],
};

// "HW" (4b-extra-screens.html:191): the prototype's own language-independent literal for Huur, the same
// one useTransaction.ts's DETAIL_AVATAR_INITIALS uses; any other commitment derives its initials.
export const FIXED_DETAIL_INITIALS: Record<number, string> = { 1: 'HW' };

export const FIXED_DETAIL_CONTRACT: Record<number, { labelId: string; subId: string }> = {
  1: { labelId: 'huurcontract', subId: 'onbepaalde-tijd-opzegtermijn-1-maand' },
};
