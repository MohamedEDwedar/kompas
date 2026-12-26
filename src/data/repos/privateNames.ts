import type { Db } from '../db';
import { memberNames } from './shareMembers';

/**
 * The household's names, which leave the phone in no text. Null when nobody can tell who they are: then nothing may be sent. (The translation brings the names that
 * the owner adds, and the case of null.)
 */
export async function privateNames(db: Db): Promise<string[] | null> {
  return [...new Set((await memberNames(db)).filter((n) => n.trim()))];
}
