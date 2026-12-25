import type { Db } from '@/data/db';
import type { ChoiceAnswer } from '@/integrations/classifier';

// Stubs: the tests come first.
export const MEANING_TASK = 'translateCheck';
export const agree = (_a: ChoiceAnswer, _b: ChoiceAnswer): boolean => true;
export const checkMeaning = async (_db: Db, pairs: { original: string; translated: string }[], _opts: { fetch?: typeof fetch } = {}): Promise<boolean[] | null> => pairs.map(() => true);
