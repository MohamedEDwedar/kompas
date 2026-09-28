// English first (Task 3): internal keys stay Dutch (spec §1 — never shown; renaming them would need migrations), but
// some screens showed a key's label with t(key), back when string ids were slugs of the Dutch text and a category key
// such as 'boodschappen' happened to be the id of "Boodschappen". Ids are slugs of the English now, so a key needs this
// table: key → the id t(key) reached before. A key that was never an id has no entry, and labelIdOf() hands it back
// unchanged, so t() shows it as it is, exactly as before.
export const KEY_LABEL_ID: Record<string, string> = {
  // category keys (src/data/seed/taxonomy.json)
  boodschappen: 'groceries', bezorgd: 'delivery', vervoer: 'transport', kleding: 'clothing', overig: 'other', inkomen: 'income',
  openstaand: 'outstanding', abonnementen: 'subscriptions', wonen: 'housing', verzekeringen: 'insurance', sparen: 'savings',
  energie: 'energy', telefoon: 'phone', zorgverzekering: 'health-insurance', sportschool: 'gym', kinderopvang: 'childcare',
  lening: 'loan', ov: 'public-transport', parkeren: 'parking', verzorging: 'personal-care', gezondheid: 'health',
  huishouden: 'household', vakantie: 'holiday', contant: 'cash', vakantiegeld: 'holiday-allowance', overboeking: 'transfer',
  // contract kinds (contracts.kind)
  zorg: 'health-2', internet: 'internet', verzekering: 'insurance-2', anders: 'other-2',
  // receipt item kinds as the insights donut keys them
  staple: 'staple', vers: 'fresh', snack: 'snack', drank: 'drink', 'kant-en-klaar': 'ready-made', 'non-food': 'non-food',
};
export const labelIdOf = (key: string): string => KEY_LABEL_ID[key] ?? key;
