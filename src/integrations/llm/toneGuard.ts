import type { Db } from '@/data/db';
import { engineFor } from '@/integrations/ai/route';
import { band, classify, type Answers } from '@/integrations/classifier';
import { log } from '@/lib/log';
import type { Lang } from '@/state/session';
import { ADVICE_QUESTION, LANGUAGE_QUESTION, TONE_GUARD_VERSION } from './guardQuestions';

// M8 (Jev everywhere, spec §3): one classifier request per AI-written text — does it advise, guess causes or judge,
// and which language is it in. Blocked (the caller shows its template) when either says so at the toneGuard act band,
// which config/classifier.json sets stricter than the default (0.50). Without a key, or when the classifier fails,
// the text passes, as today.

export const TONE_GUARD_TASK = 'toneGuard';

const QUESTIONS = { advice: ADVICE_QUESTION, language: LANGUAGE_QUESTION };

export async function passesToneGuard(db: Db, text: string, lang: Lang, opts: { classifierFetch?: typeof fetch } = {}): Promise<boolean> {
  if ((await engineFor(db, TONE_GUARD_TASK)) !== 'classifier') return true;
  let a: Answers<typeof QUESTIONS>;
  try {
    a = await classify(db, { task: TONE_GUARD_TASK, promptVersion: TONE_GUARD_VERSION, state: { text }, questions: QUESTIONS }, { fetch: opts.classifierFetch });
  } catch (e) {
    log.warn('toneGuard: jev failed', String(e).slice(0, 120));
    return true;
  }
  const advice = a.advice.yes;
  const language = a.language;
  const blocks = (x: number) => band(TONE_GUARD_TASK, x) === 'act';
  const wrongLanguage = language.choice !== lang && blocks(language.confidence);
  if (blocks(advice) || wrongLanguage) {
    log.info('toneGuard: blocked', { advice, language: language.choice });
    return false;
  }
  return true;
}
