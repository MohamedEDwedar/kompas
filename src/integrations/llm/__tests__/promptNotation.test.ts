import { CHAT_PROMPT_VERSION, systemPrompt } from '../prompts/chat';
import { EXPLAIN_PROMPT_VERSION, explainPrompt } from '../prompts/explain';
import { MAIL_TASK_PROMPT } from '../prompts/mailTask';
import { NARRATION_PROMPT_VERSION, narrationPrompt } from '../narration';
import { amountsIn, validateNumbers } from '../validateNumbers';
import type { Digits, Lang } from '@/state/session';

// English first (Task 5): prompts that produce user-facing amounts show the model the owner's own notation, built by the
// formatter — never Dutch's "€ 123,45" in every language — and the validators accept exactly that notation back.
const CASES: [Lang, Digits, string, string][] = [
  ['en', 'latn', '€123.45', '€46'],
  ['nl', 'latn', '€ 123,45', '€ 46'],
  ['ar', 'arab', '\u061c١٢٣٫٤٥\u00a0يورو', '\u061c٤٦\u00a0يورو'],
  ['ar', 'latn', '\u061c123٫45\u00a0يورو', '\u061c46\u00a0يورو'],
];

describe.each(CASES)('%s (%s digits)', (lang, digits, cents12345, whole46) => {
  test('the chat prompt formats cents in the owner\'s notation', () => {
    const p = systemPrompt(lang, digits);
    expect(p).toContain(`12345 → ${cents12345}`);
    if (lang !== 'nl') expect(p).not.toContain('€ 123,45');
  });

  test('the narration prompt formats cents in the owner\'s notation', () => {
    const p = narrationPrompt(lang, digits);
    expect(p).toContain(`12345 cents → ${cents12345}`);
    if (lang !== 'nl') expect(p).not.toContain('€ 123,45');
  });

  test('the plan explanation prompt shows a whole amount in the owner\'s notation', () => {
    const p = explainPrompt(lang, digits);
    expect(p).toContain(`(${whole46})`);
    if (lang !== 'nl') expect(p).not.toContain('(€ 46)');
  });

  test('the validators accept the notation the prompts ask for', () => {
    expect(amountsIn(`x ${cents12345} y ${whole46}.`)).toEqual([12345, 4600]);
    expect(validateNumbers(`Total ${cents12345}, gap ${whole46}.`, { total_cents: 12345, gap_cents: 4600 })).toBe(true);
    expect(validateNumbers(`Total ${cents12345}.`, { total_cents: 12346 })).toBe(false);
  });
});

test('the mail task examples write an amount in each mail language\'s own notation', () => {
  expect(MAIL_TASK_PROMPT.system).toContain('"Pay €84.20"');
  expect(MAIL_TASK_PROMPT.system).toContain('"Betaal € 84,20"');
  expect(MAIL_TASK_PROMPT.system).not.toContain('"Pay € 84,20"');
});

test('each changed prompt has a new version', () => {
  expect(CHAT_PROMPT_VERSION).toBe('chat@v3');
  expect(NARRATION_PROMPT_VERSION).toBe('narration@v3');
  expect(EXPLAIN_PROMPT_VERSION).toBe('explain@v3');
  expect(MAIL_TASK_PROMPT.version).toBe('mailTask@v5');
});
