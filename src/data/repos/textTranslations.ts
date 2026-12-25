import type { Db } from '../db';
import { textTranslations } from '../schema';

export type TranslationRow = typeof textTranslations.$inferSelect;
export type TranslationKind = TranslationRow['kind'];
export type TranslationLang = TranslationRow['lang'];
export type NewTranslation = Omit<TranslationRow, 'id' | 'createdAt' | 'updatedAt'>;
type Stored = Pick<TranslationRow, 'id' | 'text' | 'origin' | 'checked' | 'leftBy' | 'updatedAt'>;
type Open = Pick<TranslationRow, 'id' | 'kind' | 'source' | 'text'>;

// Typed only: not built yet.
export const translationStore = (_db: Db) => ({
  get: async (_kind: TranslationKind, _sources: string[], _lang: TranslationLang): Promise<Map<string, Stored>> => new Map(),
  add: async (_rows: NewTranslation[], _now: Date): Promise<number> => 0,
  flagged: async (_lang: TranslationLang, _limit: number, _model: string): Promise<Open[]> => [],
  improve: async (_id: number, _text: string, _now: Date): Promise<void> => undefined,
  settle: async (_ids: number[], _now: Date): Promise<void> => undefined,
  leave: async (_ids: number[], _model: string, _now: Date): Promise<void> => undefined,
});
export async function setUserTranslation(_db: Db, _v: Pick<TranslationRow, 'kind' | 'source' | 'lang' | 'text'>, _now: Date): Promise<void> {}
export async function restoreAutomatic(_db: Db, _v: Pick<TranslationRow, 'kind' | 'source' | 'lang'>): Promise<void> {}
export async function pruneTranslations(_db: Db, _o: { cutoff?: string; kinds?: TranslationKind[]; all?: boolean } = {}): Promise<number> { return 0; }
export async function forgetTranslations(_db: Db, _kind: TranslationKind, _sources: string[]): Promise<void> {}
