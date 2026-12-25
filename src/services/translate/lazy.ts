import { and, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { translationStore } from '@/data/repos/textTranslations';
import { transactions } from '@/data/schema';
import { incomingMode, translateTexts, usableKey, type Target } from '@/integrations/translate';
import type { ReadItem } from './read';

// The texts a page shows without a translation: older than the step after a sync looks, or in a language the app was not in
// before. One request at a time, never for a text the step would not offer (the items come from the same functions), and
// nothing here decides what may leave the phone: that is integrations/translate.

const PAUSE_MS = 5 * 60_000;
/** Texts of which nothing is sent, so nothing is stored either: a page would name them each time it opens. */
const nothingToAsk = new Set<string>();
const MAX_KEPT = 2000;
let pausedUntil = 0;
const id = (i: ReadItem, lang: Target) => `${i.item!.kind}|${lang}|${i.raw}`;

/** The key, the names or the setting changed: ask again. */
export function resetLazy(): void { nothingToAsk.clear(); pausedUntil = 0; }

/** How many translations were stored. After a request that failed (offline, a cap, a refused key) nobody is asked for five minutes. */
export async function requestLazy(db: Db, missing: readonly ReadItem[], o: { lang: Target; now: Date; fetchImpl?: typeof fetch }): Promise<number> {
  const items = missing.filter((i) => i.item && !nothingToAsk.has(id(i, o.lang)));
  if (!items.length || o.now.getTime() < pausedUntil) return 0;
  if (!(await usableKey(db)) || (await incomingMode(db)) === 'original') return 0;
  const r = await translateTexts(db, items.map((i) => i.item!), { store: translationStore(db), target: o.lang, maxBatches: 1, now: o.now, fetchImpl: o.fetchImpl });
  if (r.stop) pausedUntil = o.now.getTime() + PAUSE_MS;
  if (nothingToAsk.size > MAX_KEPT) nothingToAsk.clear();
  for (const [n, i] of items.entries()) {
    const source = r.done[n];
    if (source === '') nothingToAsk.add(id(i, o.lang));
    // Only while the row still says what was read: an import can have replaced its text.
    if (source != null && i.row) await db.update(transactions).set({ textSource: source }).where(and(eq(transactions.id, i.row.id), eq(transactions.descriptionRaw, i.row.descriptionRaw)));
  }
  return r.stored;
}
