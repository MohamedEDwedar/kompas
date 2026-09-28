// PlanProvisions' three cost rows (prototype/parts/3-scan-plan.html:146-148) each show a literal
// "<full month> · € X per jaar" second line and a literal "€ Y /mnd" amount — both already exist as
// full-sentence dictionary ids (no shared month-name/"per jaar" formula reproduces all three with the
// same fidelity, task-5-fix1.md ruling R4/R7). Demo-only, keyed by provision id (task-5-fix1.md ruling
// R5: demo literals live in src/data/demo/*, not inline in a hook).
export const PROVISION_TEXT_IDS: Record<number, { metaId: string; monthlyId: string }> = {
  1: { metaId: 'july-eur-1-200-per-year', monthlyId: 'eur-100-mo' }, // Vakantie
  2: { metaId: 'january-eur-385-per-year', monthlyId: 'eur-32-mo' }, // Eigen risico
  3: { metaId: 'april-eur-400-per-year', monthlyId: 'eur-33-mo' }, // APK & onderhoud
};

// The same list's one income row ("mei · inkomen"), keyed by calendarEvents.id — same reasoning as
// PROVISION_TEXT_IDS above.
export const CALENDAR_EVENT_META_IDS: Record<number, string> = {
  4: 'may-income', // Vakantiegeld
};
