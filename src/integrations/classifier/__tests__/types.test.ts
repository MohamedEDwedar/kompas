import { makeTestDb } from '@/data/__tests__/testDb';
import {
  classify,
  type AnswerFor,
  type Answers,
  type ChoiceAnswer,
  type ChoiceQuestion,
  type Question,
  type Questions,
  type ScoreAnswer,
  type ScoreQuestion,
  type YesNoAnswer,
  type YesNoQuestion,
} from '@/integrations/classifier';
import { fakeClassifierFetch } from '../testing';

// The neutral answer typing: each answer's type follows from its question's kind, and a Choice's answer names one of
// its own options. Checked by the compiler (`npx tsc --noEmit` covers this file) and at run time.

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'ts-key' }));

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const is = <T extends true>(): T | undefined => undefined;

const QUESTIONS = {
  payment: { kind: 'choice', prompt: 'Which kind of mail is `mail`?', options: { none: 'Not about money.', invoice: { what: 'A bill.', notFor: 'a receipt', examples: ['Je factuur'] }, p1: { facts: { merchant: 'bol.com', total: 12.5 } } } },
  urgency: { kind: 'score', prompt: 'By when must the recipient act on `mail`?', levels: ['never', 'soon', 'today'] },
  needs_action: { kind: 'yesno', prompt: 'Does `mail` ask for a step?', yes: 'It asks.', no: 'It informs.' },
} satisfies Questions;

test('the answer type follows the question kind (compile time)', () => {
  type A = Answers<typeof QUESTIONS>;
  is<Equal<A['payment'], ChoiceAnswer<'none' | 'invoice' | 'p1'>>>();
  is<Equal<A['payment']['choice'], 'none' | 'invoice' | 'p1'>>();
  is<Equal<A['urgency'], ScoreAnswer>>();
  is<Equal<A['needs_action'], YesNoAnswer>>();
  is<Equal<AnswerFor<ChoiceQuestion>, ChoiceAnswer<string>>>();
  is<Equal<AnswerFor<YesNoQuestion>, YesNoAnswer>>();
  is<Equal<AnswerFor<ScoreQuestion>, ScoreAnswer>>();
  // A mixed record answers with the union, which the call site narrows.
  is<Equal<AnswerFor<Question>, ChoiceAnswer | ScoreAnswer | YesNoAnswer>>();
  const wrong = (a: A) => {
    // @ts-expect-error a yes/no answer has no choice
    void a.needs_action.choice;
    // @ts-expect-error a Choice answer names one of its own options
    const x: ChoiceAnswer<'none' | 'invoice' | 'p1'>['choice'] = 'refund';
    // @ts-expect-error a score answer has no yes
    void a.urgency.yes;
    return x;
  };
  expect(typeof wrong).toBe('function');
});

test('questions are checked when written (compile time)', () => {
  // @ts-expect-error an option spec is text, a structured description, facts or nothing
  const badOption: ChoiceQuestion = { kind: 'choice', prompt: 'p', options: { a: 42 } };
  // @ts-expect-error a structured description needs `what`
  const noWhat: ChoiceQuestion = { kind: 'choice', prompt: 'p', options: { a: { notFor: 'b' } } };
  // @ts-expect-error a yes/no question has no options
  const yesNoOptions: YesNoQuestion = { kind: 'yesno', prompt: 'p', options: {} };
  expect([badOption, noWhat, yesNoOptions]).toHaveLength(3);
});

test('at run time the answers are what the types say', async () => {
  const { db } = makeTestDb();
  const f = fakeClassifierFetch(() => ({ payment: { choice: 'invoice', confidence: 0.86 }, urgency: { score: 1.6, confidence: 0.7 }, needs_action: { yes: 0.25 } }));
  const a = await classify(db, { task: 'mailTriage', promptVersion: 'types@v1', state: { mail: 'x' }, questions: QUESTIONS }, { fetch: f });
  const choice: 'none' | 'invoice' | 'p1' = a.payment.choice;
  expect(choice).toBe('invoice');
  expect(a.payment).toEqual({ kind: 'choice', choice: 'invoice', confidence: 0.86, probabilities: { invoice: 0.86 } });
  expect(a.urgency).toEqual({ kind: 'score', score: 1.6, level: 2, confidence: 0.7, probabilities: {} });
  expect(a.needs_action).toEqual({ kind: 'yesno', yes: 0.25, confidence: 0.5 });
});
