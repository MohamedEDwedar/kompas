// The only file under src/ that may contain Dutch literals. Every composed sentence
// the UI shows is a named function here, so the string audit can list them.
import { tr } from './index';
import type { Lang } from '@/state/session';

export const toConfirm = (n: number, lang?: Lang) => tr(`${n} te bevestigen`, lang);
export const seenTimes = (n: number, lastDay: string, lang?: Lang) => tr(`gezien ${n}×, laatste ${lastDay}`, lang);
