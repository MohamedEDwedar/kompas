import { classifierConfig } from './config';
import { FAKES, type FakeFailure, type FakeRequest } from './providers/fakes';
import type { Answer, Question } from './types';

// Test support, never imported by app code: a fetch that plays the active provider's server, so a call site's test
// passes it where the app passes `fetch` and speaks only neutral questions and answers. The real adapter still builds
// and parses the wire in between. Requests the provider did not send go to `other` (the owner's model, say).

export type { FakeFailure, FakeRequest };

/** An answer to fill in; what is left out gets a default (see `answer`). */
export interface FakeAnswer { choice?: string; confidence?: number; yes?: number; score?: number }
/** A failure the provider sends, or `network`: the request never gets an answer (the fetch throws). */
export type FakeOutcome = FakeFailure | 'network';
/** Per call: an answer per question id (missing ones get defaults), or a failure. */
export type Respond = (req: FakeRequest) => Record<string, FakeAnswer | undefined> | { fail: FakeOutcome; retryAfterS?: number };

/** Defaults: a Choice picks its last option (the none-option by convention) at 0.9; yes/no says 0.05; a Score 0 at 0.9. */
export function answer(q: Question, a: FakeAnswer = {}): Answer {
  const confidence = a.confidence ?? 0.9;
  switch (q.kind) {
    case 'choice': {
      const options = Object.keys(q.options);
      const choice = a.choice ?? options[options.length - 1];
      return { kind: 'choice', choice, confidence, probabilities: { [choice]: confidence } };
    }
    case 'score': {
      const score = a.score ?? 0;
      return { kind: 'score', score, level: Math.round(score), confidence, probabilities: {} };
    }
    case 'yesno': {
      const yes = a.yes ?? 0.05;
      return { kind: 'yesno', yes, confidence: Math.abs(2 * yes - 1) };
    }
  }
}

const isFailure = (r: ReturnType<Respond>): r is { fail: FakeOutcome; retryAfterS?: number } => typeof (r as { fail?: unknown }).fail === 'string';

export const ANSWERING_MODEL = 'fake-model-1';

export function fakeClassifierFetch(respond: Respond, other?: typeof fetch): typeof fetch {
  const fake = FAKES[classifierConfig().provider];
  if (!fake) throw new Error(`no fake for classifier provider ${classifierConfig().provider}`);
  return (async (url: string, init: RequestInit) => {
    if (!fake.owns(String(url))) {
      if (!other) throw new Error('offline');
      return other(url, init);
    }
    const req = fake.request(String(url), String(init.body));
    const r = respond(req);
    if (isFailure(r)) {
      if (r.fail === 'network') throw new TypeError('Network request failed');
      return fake.failure(r.fail, r.retryAfterS);
    }
    const picks = r;
    return fake.reply(Object.fromEntries(Object.entries(req.questions).map(([id, q]) => [id, answer(q, picks[id])])), ANSWERING_MODEL);
  }) as unknown as typeof fetch;
}

/** Every classifier call fails with `outcome`; other requests go to `other`. */
export const failingClassifierFetch = (outcome: FakeOutcome, other?: typeof fetch): typeof fetch => fakeClassifierFetch(() => ({ fail: outcome, retryAfterS: 0 }), other);
