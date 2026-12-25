import { and, asc, eq, inArray, lt, ne, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { chunks } from '@/lib/chunk';
import { textTranslations } from '../schema';

// The translations of incoming texts (integrations/translate): one row per masked text, kind and language. What is kept here
// has placeholders for the names, numbers and dates that were held back; the caller puts them back from the received text.

export type TranslationRow = typeof textTranslations.$inferSelect;
export type TranslationKind = TranslationRow['kind'];
export type TranslationLang = TranslationRow['lang'];
export type NewTranslation = Omit<TranslationRow, 'id' | 'createdAt' | 'updatedAt'>;

const READ = 200;
const WRITE = 50;
const T = textTranslations;
const KEY = [T.kind, T.source, T.lang];
const keyIs = (v: Pick<TranslationRow, 'kind' | 'source' | 'lang'>) => and(eq(T.kind, v.kind), eq(T.source, v.source), eq(T.lang, v.lang));
/** What the owner's model may still improve. As text, not with parameters: only so the partial index is used. */
const OPEN = sql`origin = 'machine' and checked in ('flagged', 'left')`;
/** A model could not answer, and there is no translation either: the one row that is replaced. */
const EMPTY = sql`${T.origin} = 'none' and ${T.checked} = 'left'`;

/** The table as the flow uses it (its `Store`, integrations/translate/flow.ts, says what each call means). */
export function translationStore(db: Db) {
  /** The doubted ones among these rows, and what a model left. */
  const mark = async (ids: number[], set: Pick<TranslationRow, 'checked' | 'leftBy'>, now: Date) => {
    for (const part of chunks(ids, READ)) await db.update(T).set({ ...set, updatedAt: now.toISOString() }).where(and(inArray(T.id, part), inArray(T.checked, ['flagged', 'left'])));
  };
  return {
    get: async (kind: TranslationKind, sources: string[], lang: TranslationLang) => {
      const rows = [];
      for (const part of chunks([...new Set(sources)], READ)) {
        rows.push(...await db.select({ id: T.id, source: T.source, sourceLang: T.sourceLang, text: T.text, origin: T.origin, checked: T.checked, leftBy: T.leftBy, updatedAt: T.updatedAt }).from(T)
          .where(and(eq(T.kind, kind), inArray(T.source, part), eq(T.lang, lang))));
      }
      return new Map(rows.map(({ source, ...r }) => [source, r]));
    },
    add: async (rows: NewTranslation[], now: Date): Promise<number> => {
      const at = now.toISOString();
      let n = 0;
      for (const part of chunks(rows, WRITE)) {
        n += (await db.insert(T).values(part.map((r) => ({ ...r, createdAt: at, updatedAt: at }))).onConflictDoUpdate({
          target: KEY,
          set: { sourceLang: sql`excluded.source_lang`, text: sql`excluded.text`, origin: sql`excluded.origin`, checked: sql`excluded.checked`, leftBy: sql`excluded.left_by`, updatedAt: sql`excluded.updated_at` },
          setWhere: EMPTY,
        }).returning({ id: T.id })).length;
      }
      return n;
    },
    flagged: (lang: TranslationLang, limit: number, model: string) =>
      db.select({ id: T.id, kind: T.kind, source: T.source, text: T.text }).from(T)
        .where(and(eq(T.lang, lang), OPEN, sql`(${T.checked} = 'flagged' or ${T.leftBy} is not ${model})`)).orderBy(asc(T.id)).limit(limit),
    improve: async (id: number, text: string, now: Date): Promise<void> => {
      await db.update(T).set({ text, origin: 'ai', checked: 'polished', leftBy: null, updatedAt: now.toISOString() }).where(and(eq(T.id, id), ne(T.origin, 'user')));
    },
    settle: (ids: number[], now: Date): Promise<void> => mark(ids, { checked: 'ok', leftBy: null }, now),
    leave: (ids: number[], model: string, now: Date): Promise<void> => mark(ids, { checked: 'left', leftBy: model }, now),
  };
}

/** The owner's own text: it takes the place of what was there, and nothing automatic touches it any more. */
export async function setUserTranslation(db: Db, v: Pick<TranslationRow, 'kind' | 'source' | 'lang' | 'text'>, now: Date): Promise<void> {
  const mine = { text: v.text, origin: 'user', checked: 'ok', leftBy: null, updatedAt: now.toISOString() } as const;
  await db.insert(T).values({ ...v, ...mine, createdAt: mine.updatedAt }).onConflictDoUpdate({ target: KEY, set: mine });
}

/** "Restore automatic": the owner's text goes, and so does the word that there is no translation: the next run asks again. */
export async function restoreAutomatic(db: Db, v: Pick<TranslationRow, 'kind' | 'source' | 'lang'>): Promise<void> {
  await db.delete(T).where(and(keyIs(v), inArray(T.origin, ['user', 'none'])));
}

/**
 * Takes away what belongs to a text that is gone: bank texts no transaction has any more, and the other kinds when they were
 * last written before `cutoff` (without one they stay). Never the owner's own, except with `all`: then every row of the kinds
 * goes. How many went.
 */
export async function pruneTranslations(db: Db, o: { cutoff?: string; kinds?: TranslationKind[]; all?: boolean } = {}): Promise<number> {
  const kinds = o.kinds ?? T.kind.enumValues;
  const remove = async (what: SQL | undefined) => (await db.delete(T).where(what).returning({ id: T.id })).length;
  if (o.all) return remove(inArray(T.kind, kinds));
  let n = 0;
  if (kinds.includes('tx_text')) n += await remove(and(eq(T.kind, 'tx_text'), ne(T.origin, 'user'), sql`not exists (select 1 from transactions t where t.text_source = ${T.source})`));
  const lines = kinds.filter((k) => k !== 'tx_text');
  if (o.cutoff && lines.length) n += await remove(and(inArray(T.kind, lines), ne(T.origin, 'user'), lt(T.updatedAt, o.cutoff)));
  return n;
}

/** These masked texts in every language, the owner's own included: what the owner deletes leaves no text behind. */
export async function forgetTranslations(db: Db, kind: TranslationKind, sources: string[]): Promise<void> {
  for (const part of chunks(sources, READ)) await db.delete(T).where(and(eq(T.kind, kind), inArray(T.source, part)));
}
