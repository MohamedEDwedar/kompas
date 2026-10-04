import type { Db } from '@/data/db';
import type { SharedType } from '../records';

export type ShareArea = 'plan' | 'lists' | 'tasks' | 'receipts';
export interface AdapterCtx { author: string; now: Date }

/** One per shared type: how a local row is read, judged private, and written or removed when a member's change arrives. */
export interface Adapter {
  type: SharedType;
  read(db: Db, localId: number): Promise<Record<string, unknown> | null>;
  isPrivate(db: Db, localId: number): Promise<boolean>;
  apply(db: Db, shareId: string, fields: Record<string, unknown>, ctx: AdapterCtx): Promise<{ localId: number; area: ShareArea }>;
  remove(db: Db, localId: number, ctx: AdapterCtx): Promise<{ area: ShareArea }>;
  snapshot?(db: Db): AsyncIterable<number>;
}

// Empty until Task 4 registers the real adapters; tests register fakes.
const registry = new Map<SharedType, Adapter>();
export const registerAdapter = (a: Adapter): (() => void) => { registry.set(a.type, a); return () => { registry.delete(a.type); }; };
export const adapters = (): Adapter[] => [...registry.values()];
export const adapterFor = (type: SharedType): Adapter | undefined => registry.get(type);
