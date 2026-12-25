import type { Db } from '../db';
import { amsterdamDay } from '@/lib/dateMath';
import { currentCycle } from './engineInputs';

/**
 * The day an entry of a shared purchase counts when its own `day` lay in a period that is closed by now: today; null while its own day does (D-2, P-10). Written once,
 * when I share a purchase or when what a member sent arrives, so that a closed period stays as this phone saw it. It belongs to this phone: no record has it.
 */
export async function countedOn(db: Db, day: string | null, now: Date): Promise<string | null> {
  const today = amsterdamDay(now);
  if (!day || day >= today) return null;
  return day < (await currentCycle(db, now)).cycle.start ? today : null;
}
