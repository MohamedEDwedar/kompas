import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { NAMES_KEY, namesIn, together } from '@/data/repos/privateNames';
import { MODE_KEY, type IncomingMode } from '@/integrations/translate';

export interface TextContext {
  mode: IncomingMode;
  /** The names that are held back, as the flow masks with them; null while the list of the setting cannot be read (S-32). */
  names: string[] | null;
}
/** What every reader of received texts starts with, in one statement: the setting, the list, and everybody who is or was in the household. */
export async function textContext(db: Db): Promise<TextContext> {
  const rows = await db.values<[key: string | null, value: string]>(sql`select key, value from settings where key in (${MODE_KEY}, ${NAMES_KEY}) union all select null, name from share_members`);
  const value = (key: string) => rows.find((r) => r[0] === key)?.[1];
  if (value(MODE_KEY) === JSON.stringify('original')) return { mode: 'original', names: [] };
  const kept = namesIn(value(NAMES_KEY));
  return { mode: 'mine', names: kept && together(rows.filter((r) => r[0] === null).map((r) => r[1]), kept) };
}
