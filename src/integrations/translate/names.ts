import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { memberNames } from '@/data/repos/shareMembers';

/** The setting with the names the owner added: whole names, in a list. */
export const NAMES_KEY = 'translate.names';

/**
 * The names that never leave the phone, in any text: everybody who is or was in the household, and what the owner added.
 * `gate.ts` reads them for every request, so no caller can leave them out; the flow masks with the same list.
 */
export async function privateNames(db: Db): Promise<string[]> {
  const added = await getSetting<unknown>(db, NAMES_KEY);
  const names = [...(await memberNames(db)), ...(Array.isArray(added) ? added : [])];
  return names.filter((n): n is string => typeof n === 'string' && n.trim() !== '');
}
