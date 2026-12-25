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

export const PROBLEM_KEYS: readonly string[] = [FILE, CARRIER];
/** The problems among rows of the settings (syncState.ts reads them with the rest of what the pages show). */
export function problemsIn(rows: readonly { key: string; value: string }[]): Problems {
  const read = (key: string): unknown => { try { return JSON.parse(rows.find((r) => r.key === key)?.value ?? 'null'); } catch { return null; } };
  return { file: !!read(FILE), carrier: (read(CARRIER) as CarrierProblem | null) ?? null };
}
export const readProblems = async (db: Db): Promise<Problems> => problemsIn(await db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, [...PROBLEM_KEYS])));

export async function noteProblem(db: Db, p: { file: true } | { carrier: CarrierProblem }): Promise<void> {
  if ('file' in p) await setSetting(db, FILE, true);
  else await setSetting(db, CARRIER, p.carrier);
}

export async function clearProblem(db: Db, which: 'file' | 'carrier'): Promise<void> {
  await deleteSetting(db, which === 'file' ? FILE : CARRIER);
}
