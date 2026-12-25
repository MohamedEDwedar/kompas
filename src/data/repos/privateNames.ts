import type { Db } from '../db';
import { getSetting, setSetting } from './settings';
import { memberNames } from './shareMembers';

// The names that never leave the phone in a text to be translated (integrations/translate/gate.ts reads them for every
// request): everybody in the household, and the setting below. The key of the translation service stays in the keystore
// when the household or the data goes, so a name must not be forgotten with them: a rename, leaving, a restore and a reset
// keep what was known. The owner adds names to the same setting.

/** The setting: whole names, in a list. */
export const NAMES_KEY = 'translate.names';

/** A text is read as names too: a setting written by hand must not switch the protection off without a word. */
async function keptNames(db: Db): Promise<string[]> {
  const kept = await getSetting<unknown>(db, NAMES_KEY);
  const list: unknown[] = Array.isArray(kept) ? kept : typeof kept === 'string' ? kept.split(/[,;\n]/) : [];
  return list.filter((n): n is string => typeof n === 'string').map((n) => n.trim()).filter(Boolean);
}

export async function privateNames(db: Db): Promise<string[] | null> {
  return [...new Set([...(await memberNames(db)).filter((n) => n.trim()), ...(await keptNames(db))])];
}

/** Adds names to the setting, before the row they stand in goes or changes. */
export async function keepNames(db: Db, names: readonly string[]): Promise<void> {
  const had = await keptNames(db);
  const fresh = names.map((n) => n.trim()).filter((n) => n && !had.includes(n));
  if (fresh.length) await setSetting(db, NAMES_KEY, [...new Set([...had, ...fresh])]);
}
