import { providerSettings } from '../config';
import type { Answer, OptionSpec, Question } from '../types';
import type { FakeRequest, FakeResponse, ProviderFake } from './fakes';

// Test support: a fake TypeSafe Jev server. It reads the adapter's request back into neutral questions (the reverse
// of jev.ts toWire) and answers neutral answers in Jev's documented response shape (docs/typesafe.md).

const endpoint = String(providerSettings('typesafe-jev').endpoint);

const response = (status: number, body: unknown, headers: Record<string, string> = {}): FakeResponse => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (h: string) => headers[h.toLowerCase()] ?? null },
  json: async () => body,
  text: async () => JSON.stringify(body),
});

const option = (c: unknown): OptionSpec => {
  if (c === null || typeof c === 'string') return c;
  const o = c as Record<string, unknown>;
  if (typeof o.what !== 'string') return { facts: o as never };
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k === 'not_for' ? 'notFor' : k, v])) as unknown as OptionSpec;
};

type YesNo = Extract<Question, { kind: 'yesno' }>['yes'];

function question(w: any): Question {
  switch (w.type) {
    case 'choice':
      return { kind: 'choice', prompt: w.instructions, options: Object.fromEntries(Object.entries(w.criteria).map(([id, c]) => [id, option(c)])) };
    case 'score':
      return { kind: 'score', prompt: w.instructions, levels: w.criteria };
    default:
      return w.criteria ? { kind: 'yesno', prompt: w.instructions, yes: option(w.criteria.true) as YesNo, no: option(w.criteria.false) as YesNo } : { kind: 'yesno', prompt: w.instructions };
  }
}

const wireAnswer = (a: Answer) =>
  a.kind === 'yesno'
    ? { type: 'noul', noul: a.yes }
    : a.kind === 'score'
      ? { type: 'score', score: a.score, confidence: a.confidence, legend: {}, probabilities: a.probabilities }
      : { type: 'choice', choice: a.choice, confidence: a.confidence, probabilities: a.probabilities };

const STATUS = { auth: 401, rateLimited: 429, unavailable: 500, invalid: 422 } as const;

export const jevFake: ProviderFake = {
  owns: (url) => url === endpoint,
  request(url, body): FakeRequest {
    const b = JSON.parse(body);
    return { url, state: b.state, questions: Object.fromEntries(Object.entries(b.questions).map(([id, w]) => [id, question(w)])) };
  },
  reply: (answers, model) =>
    response(200, { model, answers: Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, wireAnswer(a)])), usage: { input_tokens: 10, output_tokens: 0 } }),
  failure: (f, retryAfterS) =>
    f === 'badReply' ? response(200, { answers: 'none' }) : f === 'tooLarge' ? response(400, { detail: { error_type: 'max_tokens_exceeded', message: 'Request exceeds the token limit' } }) : response(STATUS[f as keyof typeof STATUS], { error: f }, retryAfterS === undefined ? {} : { 'retry-after': String(retryAfterS) }),
};
