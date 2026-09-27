import type { Db } from '../db';
import { getSetting, setSetting } from './settings';
import { seedReferenceBudgets } from '../seed/nibud';

// Decision #7: the Nibud reference follows the owner's household type and net income band (Sheet/NibudProfile,
// opened from Plan → Budgetten). `householdType` is Phase 3's own key (reference_budgets.household_type).
export type Household = 'single' | 'couple' | 'family-2';
export type IncomeBand = 'tot-2000' | '2000-2750' | '2750-3500' | 'meer-3500';
export interface NibudProfile { household: Household; band: IncomeBand }

export const HOUSEHOLDS: Household[] = ['single', 'couple', 'family-2'];
export const INCOME_BANDS: IncomeBand[] = ['tot-2000', '2000-2750', '2750-3500', 'meer-3500'];
export const DEFAULT_PROFILE: NibudProfile = { household: 'single', band: '2000-2750' };

export async function getNibudProfile(db: Db): Promise<NibudProfile> {
  const household = await getSetting<string>(db, 'householdType');
  const band = await getSetting<string>(db, 'nibud.incomeBand');
  return {
    household: HOUSEHOLDS.includes(household as Household) ? (household as Household) : DEFAULT_PROFILE.household,
    band: INCOME_BANDS.includes(band as IncomeBand) ? (band as IncomeBand) : DEFAULT_PROFILE.band,
  };
}

/** Stores the profile and seeds that household's reference rows, so the Nibud column follows at once. */
export async function saveNibudProfile(db: Db, p: NibudProfile): Promise<void> {
  await setSetting(db, 'householdType', p.household);
  await setSetting(db, 'nibud.incomeBand', p.band);
  await seedReferenceBudgets(db, p.household);
}
