import type { SavingPlan } from '@/engine/afford';
import type { Db } from '../db';

export async function savePlannedWish(_db: Db, _w: { label: string; fullCents: number; yourCents: number; plan: SavingPlan }, _now: Date): Promise<number> { return 0; }
