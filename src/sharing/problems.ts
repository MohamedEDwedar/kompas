import type { Db } from '@/data/db';
import { deleteSetting, getSetting, setSetting } from '@/data/repos/settings';

// What Settings → Sharing shows as a problem, from what actually happened: a file that could not be opened, and a carrier that
// needs the owner (sign in again, a folder that is gone). A phone that is offline is not a problem: changes wait, nothing is lost.
export type CarrierProblem = { id: string; error: 'auth' | 'folder-gone' };
export interface Problems { file: boolean; carrier: CarrierProblem | null }

const FILE = 'share.problem.file';
const CARRIER = 'share.problem.carrier';

export async function readProblems(db: Db): Promise<Problems> {
  return { file: !!(await getSetting<boolean>(db, FILE)), carrier: (await getSetting<CarrierProblem | null>(db, CARRIER)) ?? null };
}

export async function noteProblem(db: Db, p: { file: true } | { carrier: CarrierProblem }): Promise<void> {
  if ('file' in p) await setSetting(db, FILE, true);
  else await setSetting(db, CARRIER, p.carrier);
}

export async function clearProblem(db: Db, which: 'file' | 'carrier'): Promise<void> {
  await deleteSetting(db, which === 'file' ? FILE : CARRIER);
}
