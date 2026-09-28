import type { Db } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { engineFor, jevKey } from '@/integrations/ai/route';
import { systemOne, TypeSafeAuthError, type Answer } from '@/integrations/typesafe/client';
import { log } from '@/lib/log';
import type { Lang } from '@/state/session';
import { ADVICE_QUESTION, GUARD_BLOCK, LANGUAGE_QUESTION, TONE_GUARD_VERSION } from './guardQuestions';

// M8 (Jev everywhere, spec §3): one Jev request per AI-written text — does it advise, guess causes or judge, and which
// language is it in. Blocked (the caller shows its template) when either says so at ≥ GUARD_BLOCK. Without a key, or
// when Jev fails, the text passes, as today.

export const TONE_GUARD_TASK = 'toneGuard';

export async function passesToneGuard(db: Db, text: string, lang: Lang, opts: { jevFetch?: typeof fetch } = {}): Promise<boolean> {
  if ((await engineFor(db, TONE_GUARD_TASK)) !== 'jev') return true;
  const key = await jevKey(db);
  if (!key) return true;
  let a: Record<string, Answer>;
  try {
    a = await systemOne(db, key, { state: { text }, questions: { advice: ADVICE_QUESTION, language: LANGUAGE_QUESTION } }, opts.jevFetch, { task: TONE_GUARD_TASK, promptVersion: TONE_GUARD_VERSION });
  } catch (e) {
    if (e instanceof TypeSafeAuthError) await setSetting(db, 'mailTriage.keyRefused', true);
    log.warn('toneGuard: jev failed', String(e).slice(0, 120));
    return true;
  }
  const advice = (a.advice as Extract<Answer, { type: 'noul' }>).noul;
  const language = a.language as Extract<Answer, { type: 'choice' }>;
  const wrongLanguage = language.choice !== lang && language.confidence >= GUARD_BLOCK;
  if (advice >= GUARD_BLOCK || wrongLanguage) {
    log.info('toneGuard: blocked', { advice, language: language.choice });
    return false;
  }
  return true;
}
