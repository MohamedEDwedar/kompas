import type { Db } from '@/data/db';
import type { Stop } from './gate';
import type { Checked, Origin, Target, TextKind } from './types';

interface Item {
  raw: string;
  /** Names only the caller knows: of a bank row who was paid. The household's are read here. */
  known: readonly string[];
}
/**
 * A received text. Of a bank row the caller says whether the other party is a private person: then it is a fixed cost, any
 * other payment to a person is not offered here at all (P-2).
 */
export type FlowItem = (Item & { kind: 'tx_text'; person: boolean }) | (Item & { kind: Exclude<TextKind, 'tx_text'> });

export interface StoredRow { id: number; kind: TextKind; source: string; text: string; origin: Origin }
export interface NewRow { kind: TextKind; source: string; sourceLang: string | null; lang: Target; text: string; origin: Exclude<Origin, 'user'>; checked: Checked }
/** Where the translations are kept: one row per kind, masked text and language. The flow knows no table. */
export interface Store {
  /** The rows of these masked texts, by text. */
  get(kind: TextKind, sources: string[], lang: Target): Promise<ReadonlyMap<string, Pick<StoredRow, 'text' | 'origin'>>>;
  /** Adds the new ones; a row that is there stays as it is, the owner's edit above all. How many were added. */
  add(rows: NewRow[], now: Date): Promise<number>;
  /** Machine translations that were doubted, while no model was there to improve them. */
  flagged(lang: Target, limit: number): Promise<Pick<StoredRow, 'id' | 'kind' | 'source' | 'text'>[]>;
  /** The model's text for such a row; never over an edit of the owner. */
  improve(id: number, text: string, now: Date): Promise<void>;
  /** The model could not improve these: not doubted any more. */
  settle(ids: number[], now: Date): Promise<void>;
}

/** Why a run ended before its last text: the gate's reasons, no model for a text only the model may get, or the time was up. */
export type StopReason = Stop | 'no-model' | 'time';
export interface FlowOpts {
  store: Store;
  target: Target;
  /** Most requests to Google in this run (halves of a refused one not counted), or to the model for its own texts. */
  maxBatches: number;
  now: Date;
  /** The moment (Date.now()) after which nobody is asked any more; without it config `stepBudgetMs` from now. */
  until?: number;
  fetchImpl?: typeof fetch;
}
export interface Stored { text: string; origin: Origin }
export interface FlowResult {
  /** The leading items, in input order, that are done: stored, or not to be sent. */
  handled: number;
  stored: number;
  batches: number;
  stop: StopReason | null;
  /** What is stored for the masked texts of the items, by `keyOf`. */
  results: ReadonlyMap<string, Stored>;
}
export const keyOf = (kind: TextKind, source: string): string => `${kind}\u0000${source}`;

// Not built yet: the tests come first.
export const needsSending = (_kind: TextKind, _raw: string, _target: Target): boolean => true;
export const translateTexts = async (_db: Db, _items: readonly FlowItem[], _o: FlowOpts): Promise<FlowResult> => ({ handled: 0, stored: 0, batches: 0, stop: null, results: new Map() });
export const repolishFlagged = async (_db: Db, _o: Omit<FlowOpts, 'maxBatches'>): Promise<number> => 0;
