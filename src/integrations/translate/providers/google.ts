import { providerSettings } from '../config';
import { TranslateError, type Engine, type TranslateErrorCode } from '../types';

// Google Cloud Translation, Basic (v2): the only code that knows its address, fields and errors. One POST per call; `html`
// format, so a span marked translate="no" is kept as written. The key is the owner's own and travels in a header, never in
// the address (an address ends up in logs). Google's error text is read here to tell errors apart and goes no further.
const s = providerSettings('google') as { baseUrl: string; maxPerRequest: number; maxCharsPerRequest: number; timeoutMs: number };

type Refusal = { error?: { message?: string; status?: string; errors?: { reason?: string }[] } } | null | undefined;
type Reply = { data?: { translations?: { translatedText?: unknown; detectedSourceLanguage?: string }[] } } | null | undefined;

// 403 is a refused key, but also a daily or per-minute cap ("Daily Limit Exceeded", "User Rate Limit Exceeded", "Quota
// exceeded …"): that passes by itself, and the key must not count as refused. No billing is a 403 as well and stays `auth`:
// it lasts until the owner does something, and a successful "Test translation" lifts it.
const CAP = /limit ?exceeded|rate ?limit|quota|resource_exhausted/i;
function meaning(status: number, body: Refusal): TranslateErrorCode {
  const e = body?.error;
  const why = [e?.message, e?.status, ...(Array.isArray(e?.errors) ? e.errors.map((x) => x?.reason) : [])].join(' ');
  if (status === 429) return 'rate-limit';
  if (status === 403) return CAP.test(why) ? 'rate-limit' : 'auth';
  if (status === 401 || (status === 400 && /API[ _]key/i.test(why))) return 'auth';
  return status === 400 || status === 413 ? 'bad-reply' : 'network';
}

export const google: Engine = {
  id: 'google',
  maxPerRequest: s.maxPerRequest,
  maxCharsPerRequest: s.maxCharsPerRequest,
  async translate(texts, target, key, fetchImpl = fetch) {
    if (!key) throw new TranslateError('auth');
    if (!texts.length) return [];
    if (texts.length > s.maxPerRequest || texts.reduce((n, t) => n + t.length, 0) > s.maxCharsPerRequest) throw new TranslateError('bad-reply');
    // The timeout covers the reply body too.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), s.timeoutMs);
    let res: Response;
    let body: unknown;
    try {
      res = await fetchImpl(s.baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ q: texts, target, format: 'html' }),
        signal: ctl.signal,
        redirect: 'error', // another host would get the key and the texts
        credentials: 'omit',
      });
      body = await res.json().catch(() => undefined);
    } catch {
      throw new TranslateError('network', ctl.signal.aborted); // timed out: it was sent, and Google may have billed it
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new TranslateError(meaning(res.status, body as Refusal));
    const list = (body as Reply)?.data?.translations;
    if (!Array.isArray(list) || list.length !== texts.length) throw new TranslateError('network', true); // it answered, but not to this question: the texts are not to blame
    return list.map((x) => {
      if (typeof x?.translatedText !== 'string') throw new TranslateError('network', true);
      return { text: x.translatedText, detected: x.detectedSourceLanguage ?? null };
    });
  },
};
