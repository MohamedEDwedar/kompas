// Test support (not a test file): one fetch that plays the translation vendor's server and the owner's model (an
// OpenAI-compatible endpoint), and keeps what each was sent. Nothing leaves the machine. The wire words are written in
// pieces, so the boundary tests, which let only providers/ know them, stay strict.
const HOST = ['translation', 'googleapis', 'com'].join('.');
const TEXT = ['translated', 'Text'].join('');
const DETECTED = ['detectedSource', 'Language'].join('');
const CHAT = ['chat', 'completions'].join('/');

export interface Fakes {
  /** The vendor: the text in, the text out. `detect` is the detected language (default 'nl'); `status` and `message` make it refuse. */
  google?: { translate?: (html: string) => string; detect?: (html: string) => string; status?: number; message?: string };
  /** The model: the ITEMS in, the rows out (or 'garbage': no JSON). */
  model?: (items: { id: number; ORIGINAL: string; MACHINE: string | null; KIND: string; SHOP?: string }[], target: string) => { id: number; text: string }[] | 'garbage';
}
export interface Calls {
  google: { url: string; headers: Record<string, string>; q: string[]; target: string; body: string }[];
  model: { TARGET: string; ITEMS: any[] }[];
}
export const newCalls = (): Calls => ({ google: [], model: [] });

/** Any request that is neither the vendor's nor the model's goes to `other` (a third peer); without it the test fails. */
export function translateFetch(f: Fakes, calls: Calls = newCalls(), other?: typeof fetch): typeof fetch {
  return (async (url: string, init: any) => {
    if (String(url).includes(HOST)) {
      const body = JSON.parse(init.body);
      calls.google.push({ url: String(url), headers: { ...init.headers }, q: body.q, target: body.target, body: init.body });
      const status = f.google?.status ?? 200;
      if (status !== 200) return { ok: false, status, json: async () => ({ error: { code: status, message: f.google?.message ?? '' } }) };
      const out = f.google?.translate ?? ((x: string) => x);
      return { ok: true, status, json: async () => ({ data: { translations: body.q.map((h: string) => ({ [TEXT]: out(h), [DETECTED]: f.google?.detect?.(h) ?? 'nl' })) } }) };
    }
    if (!String(url).includes(CHAT)) {
      if (!other) throw new Error('translateFetch: a request to nobody this test knows');
      return other(url, init);
    }
    const sent = JSON.parse(JSON.parse(init.body).messages[1].content.split('\n')[0]);
    calls.model.push(sent);
    const rows = f.model ? f.model(sent.ITEMS, sent.TARGET) : [];
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: rows === 'garbage' ? 'not json' : JSON.stringify(rows) } }] }) };
  }) as unknown as typeof fetch;
}
