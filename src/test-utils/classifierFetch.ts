import type { Question } from '@/integrations/classifier';
import { fakeClassifierFetch, type FakeAnswer, type FakeRequest } from '@/integrations/classifier/testing';

// Test helper (not a test file): a fetch that answers the classifier's requests per question id, in neutral terms
// (classifier/testing.ts plays the active provider's server), and hands every other request (the owner's model) to
// `model`. Each classifier request, read back into neutral questions, is kept in `sent`.
export type Pick = (id: string, q: Question, state: any) => FakeAnswer | undefined;
export type Sent = FakeRequest;

const ok = (body: unknown) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });

export function classifierFetch(pick: Pick, sent: Sent[], model?: (body: any) => object[]): typeof fetch {
  const other = (async (_url: string, init: { body: string }) => {
    if (!model) throw new Error('offline');
    return ok({ choices: [{ message: { content: JSON.stringify(model(JSON.parse(init.body))) } }] });
  }) as unknown as typeof fetch;
  return fakeClassifierFetch((req) => {
    sent.push(req);
    return Object.fromEntries(Object.entries(req.questions).map(([id, q]) => [id, pick(id, q, req.state)]));
  }, other);
}
