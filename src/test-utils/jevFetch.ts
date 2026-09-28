// Test helper (not a test file): a fetch that answers TypeSafe Jev requests per question id, and hands every other
// request (the owner's model) to `model`. Each Jev body is kept in `sent`.
export type Pick = (id: string, q: { type: string; criteria?: Record<string, unknown> }, state: any) => { choice?: string; confidence?: number; noul?: number } | undefined;

const ok = (body: unknown) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });

export function jevFetch(pick: Pick, sent: any[], model?: (body: any) => object[]): typeof fetch {
  return (async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if (!String(url).includes('typesafe')) {
      if (!model) throw new Error('offline');
      return ok({ choices: [{ message: { content: JSON.stringify(model(body)) } }] });
    }
    sent.push(body);
    const answers: Record<string, unknown> = {};
    for (const [id, q] of Object.entries<any>(body.questions)) {
      const p = pick(id, q, body.state) ?? {};
      if (q.type === 'noul') answers[id] = { type: 'noul', noul: p.noul ?? 0.05 };
      else {
        const options = Object.keys(q.criteria);
        const choice = p.choice ?? options[options.length - 1];
        const confidence = p.confidence ?? 0.9;
        answers[id] = { type: 'choice', choice, confidence, probabilities: { [choice]: confidence } };
      }
    }
    return ok({ model: 'jev-1.13.0', answers, usage: { input_tokens: 10, output_tokens: 0 } });
  }) as unknown as typeof fetch;
}
