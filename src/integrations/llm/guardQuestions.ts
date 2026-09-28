import cfg from '../../../config/typesafe.json';
import type { Question } from '@/integrations/typesafe/client';

// M8 (Jev everywhere, spec §3): the TypeSafe Jev questions of the tone guard on AI-written text (the plan explanation,
// "Waar ging het geld heen?"), and the threshold their answers are judged by. The state is the text alone: amounts
// and category names the owner's model already wrote from the app's own numbers.

/** Stricter than the act band on purpose (spec §3 M8): from BAND_CHECK up the template is shown instead. */
export const GUARD_BLOCK: number = cfg.bands.check;

export const TONE_GUARD_VERSION = 'toneGuard.jev@v1';

export const ADVICE_QUESTION: Question = {
  type: 'noul',
  instructions: 'Does `text` give the reader advice, guess why something happened, or judge the reader?',
  criteria: {
    true: 'It tells the reader what to do or avoid ("you should spend less on coffee"), suggests causes ("probably because of the holidays"), or praises or blames ("well done", "too much").',
    false: 'It only restates numbers, categories and changes as facts.',
  },
};

export const LANGUAGE_OPTIONS = ['nl', 'en', 'ar', 'other'] as const;
export const LANGUAGE_QUESTION: Question = {
  type: 'choice',
  instructions: 'Which language is `text` written in? Amounts, names and category names do not count.',
  criteria: { nl: 'Dutch.', en: 'English.', ar: 'Arabic.', other: 'Another language, or a mix.' },
};
