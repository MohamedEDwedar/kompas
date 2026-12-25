import type { Db } from '@/data/db';
import { translationStore, type TranslationKind } from '@/data/repos/textTranslations';
import { trName } from '@/i18n';
import { keyOf, needsSending, prepare, restore, type FlowItem, type Prepared, type Target } from '@/integrations/translate';
import { textContext } from './context';

// What a page shows for a received text: its translation when there is one, with what was received beside it, always. Reading
// sends nothing. What has no translation yet is named in `missing`, and the page asks for it (lazy.ts); until it is there the
// app's own word list helps where it can.

export interface ReadItem {
  key: number;
  raw: string;
  /** What may be offered for it (bankText.ts, lineText.ts, agendaText.ts); null when nothing may: then only the word list is asked. */
  item: FlowItem | null;
  /** False: its translation shows when there is one, and nobody is asked for one. */
  offer?: boolean;
  /** The bank row it stands in, which remembers under which masked text its translation is (`text_source`). */
  row?: { id: number; descriptionRaw: string };
}
export interface ShownText {
  /** What shows: the translation, or the text as received. */
  text: string;
  /** What was received, when something else shows in its place. */
  original: string | null;
  /** Whose words `text` is: Google's (also when the owner's model improved them), only the model's, or the owner's own. Null: as received, or the word list. */
  by: 'google' | 'model' | 'owner' | null;
}
export interface Read {
  /** By `key`. */
  shown: Record<number, ShownText>;
  missing: ReadItem[];
  /** The owner wants every text as received. */
  asReceived: boolean;
}

const received = (raw: string): ShownText => ({ text: raw, original: null, by: null });
/** A text beside what was received; one of the two alone when they read the same ("1,5 L" and "1.5 L" too). */
const beside = (raw: string, text: string, by: ShownText['by']): ShownText =>
  plain(text) === plain(raw) ? received(raw) : words(text) === words(raw) ? { text, original: null, by: null } : { text, original: raw, by };
const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const words = (s: string) => plain(s).replace(/(\d)[.,](?=\d)/g, '$1.');

/** How many texts are masked before the screen gets its turn. */
const PIECE = 20;
/** What masking gave, with these names: a list is read again at every change, and most of its texts are the same. */
const kept = new Map<string, Prepared>();
let keptFor = '';
const MAX_KEPT = 2000;
async function maskAll(items: readonly (FlowItem | null)[], names: readonly string[]): Promise<(Prepared | null)[]> {
  const who = names.join('\n');
  if (who !== keptFor || kept.size > MAX_KEPT) { kept.clear(); keptFor = who; }
  const out: (Prepared | null)[] = [];
  let fresh = 0;
  for (const item of items) {
    const key = item && [item.kind, ...item.known, item.raw].join('\n');
    let p = key === null ? null : kept.get(key) ?? null;
    if (item && !p) {
      if (fresh && fresh % PIECE === 0) await new Promise<void>((r) => setTimeout(r, 0));
      fresh++;
      p = prepare(item.kind, item.raw, [...names, ...item.known]);
      if (who === keptFor) kept.set(key!, p); // another reader can have come with other names in between
    }
    out.push(p);
  }
  return out;
}

export async function readShown(db: Db, items: readonly ReadItem[], lang: Target): Promise<Read> {
  const out: Read = { shown: {}, missing: [], asReceived: false };
  if (!items.length) return out;
  const { mode, names } = await textContext(db);
  if (mode === 'original') return { ...out, shown: Object.fromEntries(items.map((i) => [i.key, received(i.raw)])), asReceived: true };

  const masks = await maskAll(items.map((i) => i.item), names ?? []);
  const sources = new Map<TranslationKind, string[]>();
  for (const [i, { item }] of items.entries()) if (item) { const of = sources.get(item.kind); if (of) of.push(masks[i]!.source); else sources.set(item.kind, [masks[i]!.source]); }
  const store = translationStore(db);
  const rows = new Map((await Promise.all([...sources].map(async ([kind, of]) => [...await store.get(kind, of, lang)].map(([source, r]) => [keyOf(kind, source), r] as const)))).flat());

  items.forEach((it, i) => {
    const p = masks[i];
    const row = it.item && p ? rows.get(keyOf(it.item.kind, p.source)) : undefined;
    if (row) out.shown[it.key] = row.origin === 'same' || row.origin === 'none' ? received(it.raw) : beside(it.raw, restore(row.text, p!.tokens, lang), row.origin === 'user' ? 'owner' : row.origin === 'ai' && row.sourceLang === null ? 'model' : 'google');
    else {
      out.shown[it.key] = beside(it.raw, trName(it.raw, lang), null);
      if (names && it.item && it.offer !== false && p!.sendable && needsSending(it.item.kind, it.raw, lang)) out.missing.push(it);
    }
  });
  return out;
}
