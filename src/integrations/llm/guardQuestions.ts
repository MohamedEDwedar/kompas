import type { ChoiceQuestion, YesNoQuestion } from '@/integrations/classifier';

// M8 (Jev everywhere, spec §3): the classifier questions of the tone guard on AI-written text (the plan explanation,
// "Waar ging het geld heen?"). The state is the text alone: amounts and category names the owner's model already
// wrote from the app's own numbers. Blocked at band('toneGuard', ...) act, which config/classifier.json sets stricter
// than the default on purpose (spec §3 M8: from 0.50 up the template is shown instead).

export const TONE_GUARD_VERSION = 'toneGuard.jev@v1';

export const ADVICE_QUESTION: YesNoQuestion = {
  kind: 'yesno',
  prompt: 'Does `text` give the reader advice, guess why something happened, or judge the reader?',
  yes: 'It tells the reader what to do or avoid ("you should spend less on coffee"), suggests causes ("probably because of the holidays"), or praises or blames ("well done", "too much").',
  no: 'It only restates numbers, categories and changes as facts.',
};

export const LANGUAGE_OPTIONS = ['nl', 'en', 'ar', 'other'] as const;
export const LANGUAGE_QUESTION: ChoiceQuestion<(typeof LANGUAGE_OPTIONS)[number]> = {
  kind: 'choice',
  prompt: 'Which language is `text` written in? Amounts, names and category names do not count.',
  options: { nl: 'Dutch.', en: 'English.', ar: 'Arabic.', other: 'Another language, or a mix.' },
};
