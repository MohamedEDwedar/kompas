import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';

/** Incoming texts in the owner's language, or as received (then nothing is sent to anyone). */
export type IncomingMode = 'mine' | 'original';
export const MODE_KEY = 'translate.mode';
export const incomingMode = async (db: Db): Promise<IncomingMode> => ((await getSetting<string>(db, MODE_KEY)) === 'original' ? 'original' : 'mine');
/** Step 10b, not built yet. */
export const permission = async (_db: Db): Promise<string> => 'not built';
