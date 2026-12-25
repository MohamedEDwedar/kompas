import type { Db } from '../db';
import { getSetting } from './settings';
import { memberNames } from './shareMembers';

/** The setting with the names that never leave the phone in a text to be translated: whole names, in a list. */
export const NAMES_KEY = 'translate.names';

export async function privateNames(db: Db): Promise<string[]> {
  const added = await getSetting<unknown>(db, NAMES_KEY);
  const names = [...(await memberNames(db)), ...(Array.isArray(added) ? added : [])];
  return names.filter((n): n is string => typeof n === 'string' && n.trim() !== '');
}

/** Not built yet: the tests come first. */
export async function keepNames(_db: Db, _names: readonly string[]): Promise<void> {}
