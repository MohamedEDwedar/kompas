import type { Db } from '@/data/db';
import { TRANSLATE_CHECK_VERSION, topicQuestion } from '@/integrations/ai/translateQuestions';
import { band, classifierReady, classifyBatched, type ChoiceAnswer } from '@/integrations/classifier';
import { log } from '@/lib/log';
import { PLACEHOLDER } from './mask';

export const MEANING_TASK = 'translateCheck';

/** The meaning survived: the same topic, a topic that says something, and both answers confident enough to act on. */
export function agree(a: ChoiceAnswer, b: ChoiceAnswer): boolean {
  return a.choice !== 'other' && a.choice === b.choice && band(MEANING_TASK, a.confidence) === 'act' && band(MEANING_TASK, b.confidence) === 'act';
}

/**
 * Whether each translation kept its meaning, in order. Null when the classifier is not set up, refused, paused or
 * unreachable: the caller then treats a borderline text as doubted. Only the two texts go, with the placeholders cut out.
 */
export async function checkMeaning(db: Db, pairs: { original: string; translated: string }[], opts: { fetch?: typeof fetch } = {}): Promise<boolean[] | null> {
  if (!pairs.length) return [];
  if (!(await classifierReady(db))) return null;
  const cut = (s: string) => s.replace(PLACEHOLDER, ' ').replace(/\s+/g, ' ').trim();
  const items = pairs.map((p) => ({
    state: { original: cut(p.original), translated: cut(p.translated) },
    questions: (path: string) => ({ [`${path}o`]: topicQuestion(`${path}.original`), [`${path}t`]: topicQuestion(`${path}.translated`) }),
  }));
  try {
    const answers = await classifyBatched(db, { task: MEANING_TASK, promptVersion: TRANSLATE_CHECK_VERSION }, items, (_item, i) => `t${i}`, { fetch: opts.fetch });
    return pairs.map((_p, i) => {
      const o = answers[`t${i}o`];
      const t = answers[`t${i}t`];
      return o?.kind === 'choice' && t?.kind === 'choice' && agree(o, t);
    });
  } catch (e) {
    log.warn('translate.meaning unavailable', e instanceof Error ? e.name : 'error'); // the kind of error only: its message may quote a text
    return null;
  }
}
