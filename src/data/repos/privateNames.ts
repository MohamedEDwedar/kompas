import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../schema';
import { setSetting } from './settings';
import { memberNames } from './shareMembers';
import { log } from '@/lib/log';

// The names that never leave the phone in a text to be translated (integrations/translate/gate.ts reads them for every
// request): everybody in the household, and the setting below. The key of the translation service stays in the keystore
// when the household or the data goes, so a name must not be forgotten with them: a rename, leaving, a restore and a reset
// keep what was known. The owner adds names to the same setting.

/** The setting: whole names, in a list. */
export const NAMES_KEY = 'translate.names';

/**
 * The names of the setting; none when it is not set, or empty. A text is read as names too. Null when it is there and cannot
 * be read as names (S-32): nobody knows then who was in it, so it must not look like "no names".
 */
async function keptNames(db: Db): Promise<string[] | null> {
  // Not getSetting: that reads a value it cannot parse as "not set".
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, NAMES_KEY)).limit(1);
  if (!row) return [];
  let kept: unknown;
  try {
    kept = JSON.parse(row.value);
  } catch {
    return null;
  }
  const list: unknown = kept === null ? [] : typeof kept === 'string' ? kept.split(/[,;\n]/) : kept;
  return Array.isArray(list) && list.every((n) => typeof n === 'string') ? list.map((n: string) => n.trim()).filter(Boolean) : null;
}

/** Everybody whose name never leaves. Null when the setting cannot be read: then nothing may be sent. */
export async function privateNames(db: Db): Promise<string[] | null> {
  const kept = await keptNames(db);
  if (kept) return [...new Set([...(await memberNames(db)).filter((n) => n.trim()), ...kept])];
  log.error('translate.names unreadable'); // the code only: what a parser says can quote a name
  return null;
}

/**
 * Adds names to the setting, before the row they stand in goes or changes. A setting nobody can read stays as it is: a new
 * list in its place would hold a part of the names, and with it the sending would start again.
 */
export async function keepNames(db: Db, names: readonly string[]): Promise<void> {
  const had = await keptNames(db);
  if (!had) return;
  const fresh = names.map((n) => n.trim()).filter((n) => n && !had.includes(n));
  if (fresh.length) await setSetting(db, NAMES_KEY, [...new Set([...had, ...fresh])]);
}
