import type { Db } from '@/data/db';
import type { SharedType } from '../records';
import { wishAdapter } from './wish';
import { listAdapter, listItemAdapter } from './list';
import { goalAdapter } from './goal';
import { purchaseAdapter } from './purchase';
import { receiptAdapter } from './receipt';
import { taskAdapter } from './task';
import { splitAdapter } from './split';
import { settleAdapter } from './settle';

export type ShareArea = 'plan' | 'lists' | 'tasks' | 'receipts';
/**
 * `author` is this phone's own member id; `createdBy` is the member whose `_created` clock made the row (who it came from); `changedBy` the members whose clocks
 * wrote the fields in this change (a deletion: who deleted). The consistency guards of splits and settles read them (records are self-declared, so this is a guard, not a boundary).
 */
export interface AdapterCtx { author: string; now: Date; createdBy?: string; changedBy?: readonly string[] }

/** One per shared type: how a local row is read, judged private, and written or removed when a member's change arrives. */
export interface Adapter {
  type: SharedType;
  read(db: Db, localId: number): Promise<Record<string, unknown> | null>;
  isPrivate(db: Db, localId: number): Promise<boolean>;
  apply(db: Db, shareId: string, fields: Record<string, unknown>, ctx: AdapterCtx): Promise<{ localId: number; area: ShareArea }>;
  remove(db: Db, localId: number, ctx: AdapterCtx): Promise<{ area: ShareArea }>;
  /** The local ids that are shareable today (not private); the switch-on backfill walks them. */
  snapshot?(db: Db): AsyncIterable<number>;
  /** The row this one cannot exist without (an item's list): it is sent as 'created' before the child. */
  parentOf?(db: Db, localId: number): Promise<{ type: SharedType; localId: number } | null>;
}

// Each shared type registers its adapter below; tests register fakes over them.
const registry = new Map<SharedType, Adapter>();
export const registerAdapter = (a: Adapter): (() => void) => { registry.set(a.type, a); return () => { registry.delete(a.type); }; };
export const adapters = (): Adapter[] => [...registry.values()];
export const adapterFor = (type: SharedType): Adapter | undefined => registry.get(type);

registerAdapter(wishAdapter);
registerAdapter(listAdapter);
registerAdapter(listItemAdapter);
registerAdapter(goalAdapter);
registerAdapter(purchaseAdapter);
registerAdapter(receiptAdapter);
registerAdapter(taskAdapter);
registerAdapter(splitAdapter);
registerAdapter(settleAdapter);
