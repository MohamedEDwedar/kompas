import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { deleteSetting, setSetting } from '@/data/repos/settings';
import { settings } from '@/data/schema';

// What Settings → Sharing shows as a problem, from what actually happened: a file that could not be opened, and a carrier that
// needs the owner (sign in again, a folder that is gone). A phone that is offline is not a problem: changes wait, nothing is lost.
export type CarrierProblem = { id: string; error: 'auth' | 'folder-gone' };
export interface Problems { file: boolean; carrier: CarrierProblem | null }

const FILE = 'share.problem.file';
const CARRIER = 'share.problem.carrier';

export async function readProblems(db: Db): Promise<Problems> {
  // One statement for both: the screen that shows them has a budget.
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, [FILE, CARRIER]));
  const read = (key: string): unknown => { try { return JSON.parse(rows.find((r) => r.key === key)?.value ?? 'null'); } catch { return null; } };
  return { file: !!read(FILE), carrier: (read(CARRIER) as CarrierProblem | null) ?? null };| null>(db, CARRIER)) ?? null };
}

export async function noteProblem(db: Db, p: { file: true } | { carrier: CarrierProblem }): Promise<void> {
  if ('file' in p) await setSetting(db, FILE, true);
  else await setSetting(db, CARRIER, p.carrier);
}

export async function clearProblem(db: Db, which: 'file' | 'carrier'): Promise<void> {
  await deleteSetting(db, which === 'file' ? FILE : CARRIER);
}
