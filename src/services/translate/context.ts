import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { NAMES_KEY, namesIn, together } from '@/data/repos/privateNames';
import { memberNames } from '@/data/repos/shareMembers';
import { settings } from '@/data/schema';
import { MODE_KEY, type IncomingMode } from '@/integrations/translate';

export interface TextContext {
  mode: IncomingMode;
  /** The names that are held back, as the flow masks with them; null while the list of the setting cannot be read (S-32). */
  names: string[] | null;
}
/** What every reader of received texts starts with, in two statements; "As received" needs one. */
export async function textContext(db: Db): Promise<TextContext> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, [MODE_KEY, NAMES_KEY]));
  const value = (key: string) => rows.find((r) => r.key === key)?.value;
  if (value(MODE_KEY) === JSON.stringify('original')) return { mode: 'original', names: [] };
  const kept = namesIn(value(NAMES_KEY));
  return { mode: 'mine', names: kept && together(await memberNames(db), kept) };
}
