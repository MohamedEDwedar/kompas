import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shoppingLists } from '@/data/schema';
import { updateList } from '@/data/repos/shopping';
import { getSetting, setSetting } from '@/data/repos/settings';
import { autoListName } from '@/services/shopping/listName';
import type { Lang } from '@/state/session';

// Shopping list owner report (Oct 2026): new lists were suggested Dutch names whatever the app language. Once, each open
// list still called by one of the four old Dutch defaults gets the auto name of its own period, in the app language
// (the settings language, English when unset). A list the owner named otherwise is not touched.
export const LIST_NAMES_MARKER = 'lists.names.v1';
const OLD_DEFAULTS = new Set(['Dagboodschappen', 'Weekboodschappen', 'Maandvoorraad', 'Boodschappen']);

export async function repairListNames(db: Db, now: Date): Promise<number> {
  if ((await getSetting<string>(db, LIST_NAMES_MARKER)) === 'done') return 0;
  const lang = (await getSetting<Lang>(db, 'lang')) ?? 'en';
  let fixed = 0;
  for (const l of await db.select().from(shoppingLists).where(eq(shoppingLists.status, 'open'))) {
    if (!OLD_DEFAULTS.has(l.name)) continue;
    await updateList(db, l.id, { name: autoListName(l.rhythm, l.startsOn, l.endsOn, lang) }, now);
    fixed++;
  }
  await setSetting(db, LIST_NAMES_MARKER, 'done');
  return fixed;
}
