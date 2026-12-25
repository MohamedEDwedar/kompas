import type { Db } from '@/data/db';
import { privateNames } from '@/data/repos/privateNames';
import { getSetting, setSetting } from '@/data/repos/settings';
import { amsterdamDay } from '@/lib/dates';
import { log, safeErr } from '@/lib/log';
import { packTexts } from './batch';
import { translateConfig } from './config';
import { setKeyState, storedKey, usableKey, type KeyState } from './keys';
import { answerLeaks, fromWire, leaks, toWire, worthSending } from './mask';
import { checkMeaning } from './meaning';
import { incomingMode } from './mode';
import { modelInUse, polish, type Polished, type PolishInput } from './polish';
import { engine } from './registry';
import { TranslateError, type MachineResult, type Target, type TextKind, type TranslateErrorCode } from './types';
import { addChars, canSpend } from './usage';

// The one way out for an incoming text, whoever receives it: Google, the classifier or the owner's own model. What is sent
// cannot be called back, so everything that decides about it stands here and not with the callers, and
// __tests__/boundary.test.ts lets nobody past it:
//   - no request without a saved Google key that a test worked with (that is what switches the feature on), and none
//     while the owner wants the texts as received;
//   - an agenda text goes to the owner's own model only (config `modelOnlyKinds`);
//   - a text with something private left in it is withheld, whatever masked it, and so is one whose translation shows a
//     name. The names that never leave are read here (privateNames), so no caller can forget them, and nothing goes while
//     that list cannot be read. Only the number of the texts is logged;
//   - a bank text of a payment to a person goes only when no word was held back for being in no list;
//   - Google stops at the monthly limit, and every request it may have billed is counted;
//   - the owner's model gets half a minute per request, and none for the rest of the day when it let one pass.

/** Who the model is: the flow keeps it with what that one could not answer for. */
export { modelInUse };
export type Receiver = 'google' | 'classifier' | 'model';
/** `known`: the names it was masked with, as far as only the caller knows them (who was paid). */
interface Masked { source: string; known: readonly string[] }
/** A masked text (mask.ts prepare). Of a bank text the caller must say who was paid: `person` true for a private person. */
export type Outgoing =
  | (Masked & { kind: 'tx_text'; person: boolean; listed: boolean })
  | (Masked & { kind: Exclude<TextKind, 'tx_text'> });
/**
 * Why nothing went, or why the request failed. `names`: the list of names that never leave cannot be read. `bad-reply`: Google
 * refused the request. `silent`: the owner's model did not answer in time, and is left alone for the rest of the day.
 */
export type Stop = 'as-received' | 'no-key' | 'names' | 'quota' | 'silent' | TranslateErrorCode;
export interface Sent<T> {
  stop: Stop | null;
  /** One per text, in order; null when it was withheld or has no answer. */
  answers: (T | null)[];
  /** The places of the texts that were not sent, because of what is in them. */
  withheld: number[];
  /** The model only: the places of the texts it did not mention in its answer. */
  missing?: number[];
  /**
   * The model only: there is no answer. `unreadable`: it wrote something that is no JSON, or its provider refused the texts;
   * `no-answer`: it could not be asked.
   */
  failed?: 'unreadable' | 'no-answer';
}
export interface SendOpts { target: Target; now: Date; fetchImpl?: typeof fetch }
/** Google's translation as a masked text; `text` is null when a placeholder was lost or a number was made up. */
export interface Machine { text: string | null; detected: string | null }

/** Sends masked texts to Google in one request: at most what `packTexts` puts in one. Also remembers a refused key. */
export function send(db: Db, to: 'google', texts: readonly Outgoing[], o: SendOpts): Promise<Sent<Machine>>;
/** Asks the classifier whether each translation (`machine`, a masked text) kept its meaning. No answers without a classifier. */
export function send(db: Db, to: 'classifier', texts: readonly (Outgoing & { machine: string })[], o: SendOpts): Promise<Sent<boolean>>;
/** Asks the owner's model for a better translation than `machine`, or for one when that is null. No answers without a model. */
export function send(db: Db, to: 'model', texts: readonly (Outgoing & { machine: string | null })[], o: SendOpts): Promise<Sent<string>>;
export async function send(db: Db, to: Receiver, texts: readonly (Outgoing & { machine?: string | null })[], o: SendOpts): Promise<Sent<Machine | boolean | string>> {
  const answers: (Machine | boolean | string | null)[] = texts.map(() => null);
  const stopped = (stop: Stop, withheld: number[] = []) => ({ stop, answers, withheld });
  if ((await incomingMode(db)) === 'original') return stopped('as-received');
  const key = await usableKey(db);
  if (!key) return stopped('no-key');

  const names = await privateNames(db);
  if (!names) return stopped('names');
  const withheld = texts.flatMap((t, i) => (mayGo(to, t, names) ? [] : [i]));
  if (withheld.length) log.warn('translate.withheld', { to, count: withheld.length });
  const go = texts.flatMap((t, i) => (withheld.includes(i) ? [] : [{ ...t, i }]));
  if (!go.length) return { stop: null, answers, withheld };

  if (to === 'google') {
    const wire = go.map((t) => toWire(t.source));
    if (!(await canSpend(db, o.now, size(wire)))) return stopped('quota', withheld);
    const results = await askGoogle(db, key, wire, o);
    if (!Array.isArray(results)) return stopped(results, withheld);
    go.forEach((t, n) => { answers[t.i] = { text: fromWire(results[n].text, t.source), detected: results[n].detected }; });
  } else if (to === 'classifier') {
    const kept = await checkMeaning(db, go.map((t) => ({ original: t.source, translated: t.machine ?? '' })), { fetch: o.fetchImpl });
    go.forEach((t, n) => { answers[t.i] = kept?.[n] ?? null; });
  } else {
    const model = await modelInUse(db);
    if (!model) return { stop: null, answers, withheld };
    const silent = await getSetting<Partial<Silent>>(db, SILENT_KEY);
    if (silent?.day === amsterdamDay(o.now) && silent.model === model) return stopped('silent', withheld);
    const said = await askModel(db, model, go.map((t) => ({ id: t.i, source: t.source, machine: t.machine ?? null, kind: t.kind })), o);
    if (!said) return stopped('silent', withheld);
    go.forEach((t) => { answers[t.i] = said.texts.get(t.i) ?? null; });
    return { stop: null, answers, withheld, ...(said.failed ? { failed: said.failed } : said.missing.length ? { missing: said.missing } : {}) };
  }
  return { stop: null, answers, withheld };
}

function mayGo(to: Receiver, t: Outgoing & { machine?: string | null }, names: readonly string[]): boolean {
  if (to !== 'model' && translateConfig().modelOnlyKinds.includes(t.kind)) return false;
  if (t.kind === 'tx_text' && t.person !== false && !t.listed) return false;
  const known = [...names, ...t.known];
  return worthSending(t.source) && !leaks(t.source, known, t.kind) && !(to !== 'google' && t.machine && answerLeaks(t.machine, known, t.kind));
}

const size = (wire: string[]) => wire.reduce((n, w) => n + w.length, 0);

/** What an answer says of the key it was asked with; nothing when another one was pasted meanwhile. */
const learned = async (db: Db, key: string, s: KeyState): Promise<void> => { if ((await storedKey()) === key) await setKeyState(db, s); };
/** One request to Google with wire texts: its results, or why there are none. Counts what it may have billed. */
async function askGoogle(db: Db, key: string, wire: string[], o: SendOpts): Promise<MachineResult[] | TranslateErrorCode> {
  // An answer that was paid for is not lost because the counter could not be written.
  const count = () => addChars(db, o.now, size(wire)).catch((e: unknown) => log.warn('translate.count failed', safeErr(e)));
  let results: MachineResult[];
  try {
    results = await engine().translate(wire, o.target, key, o.fetchImpl);
  } catch (e) {
    const error = e instanceof TranslateError ? e : new TranslateError('network');
    if (error.billed) await count();
    if (error.code === 'auth') await learned(db, key, 'refused');
    return error.code;
  }
  await count();
  return results;
}

/** What "Test translation" sends, and the flow when Google refuses everything: always this, never a text of the owner. */
const SAMPLE = 'Huur september';
export const CONSTANT: Outgoing = { kind: 'tx_text', source: SAMPLE, known: [], person: false, listed: true };

/** Translates the sample with the stored key, whatever is known of it, and remembers whether it works. Counts the characters. */
export async function testKey(db: Db, opts: { fetchImpl?: typeof fetch; now?: Date } = {}): Promise<'ok' | 'auth' | 'rate-limit' | 'network'> {
  const key = await storedKey();
  if (!key) return 'auth';
  const results = await askGoogle(db, key, [SAMPLE], { target: 'en', now: opts.now ?? new Date(), fetchImpl: opts.fetchImpl });
  if (Array.isArray(results)) {
    await learned(db, key, 'works');
    return 'ok';
  }
  return results === 'bad-reply' ? 'network' : results;
}

/** Texts in order, as many per request as the receiver takes. */
export function packed<T extends Outgoing & { machine?: string | null }>(texts: readonly T[], to: 'google' | 'model'): T[][] {
  let at = 0;
  const parts = to === 'google' ? packTexts(texts.map((t) => toWire(t.source)), engine()) : packTexts(texts.map((t) => t.source + (t.machine ?? '')), translateConfig().model);
  return parts.map((part) => texts.slice(at, (at += part.length)));
}

/** The day on which the owner's model did not answer in time, and which one it was. */
interface Silent { day: string; model: string }
const SILENT_KEY = 'translate.modelSilent';
/** What the provider of the owner's model last refused with: its number only, its words can quote the text (S-35). Settings shows it. */
interface Refusal { model: string; status: number }
const REFUSAL_KEY = 'translate.modelRefused';
/** Null when the model in use answered since, or refused nothing. Too much traffic, a broken server and no network say nothing about it. */
export async function modelRefused(db: Db): Promise<number | null> {
  const r = await getSetting<Partial<Refusal>>(db, REFUSAL_KEY);
  return r?.status && r.model === (await modelInUse(db)) ? r.status : null;
}
async function keepRefusal(db: Db, model: string, status: number): Promise<void> {
  if (status >= 400 && status < 500 && status !== 429) await setSetting(db, REFUSAL_KEY, { model, status } satisfies Refusal);
  else if (status >= 200 && status < 300 && (await getSetting(db, REFUSAL_KEY))) await setSetting(db, REFUSAL_KEY, null);
}
/** The provider refuses the texts themselves: not understood, too long, not allowed. A key, money or too much traffic has another status. */
const REFUSED = [400, 413, 422];
/**
 * One request to the owner's model; null when it did not answer in time. The model layer sets no limit, and a request that
 * never ends would hold up every run behind it. A provider that refuses the texts did answer, and would say the same again:
 * the model layer calls that a network error, here it is `unreadable`.
 */
async function askModel(db: Db, model: string, inputs: PolishInput[], o: SendOpts): Promise<Polished | null> {
  const ctl = new AbortController();
  const f = o.fetchImpl ?? fetch;
  let status = 0;
  const asking = async (url: string, init?: RequestInit) => {
    const res = await f(url, { ...init, signal: ctl.signal });
    status = res.status;
    return res;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => { timer = setTimeout(() => { ctl.abort(); done(null); }, translateConfig().model.timeoutMs); });
  const asked = polish(db, o.target, inputs, { fetchImpl: asking as unknown as typeof fetch });
  asked.catch(() => undefined); // nobody waits for it any more when the time is up
  try {
    const said = await Promise.race([asked, late]);
    if (said) {
      await keepRefusal(db, model, status).catch((e: unknown) => log.warn('translate.refusal not kept', safeErr(e)));
      return REFUSED.includes(status) ? { ...said, failed: 'unreadable' } : said;
    }
  } finally {
    clearTimeout(timer);
  }
  log.warn('translate.model silent');
  await setSetting(db, SILENT_KEY, { day: amsterdamDay(o.now), model } satisfies Silent);
  return null;
}

// Step 10b, not built yet: these let its tests run (and fail) before the code.
export const testModel = async (_db: Db, _o: { now?: Date; fetchImpl?: typeof fetch } = {}): Promise<string> => 'not built';
export const modelState = async (_db: Db, _now: Date): Promise<object> => ({});
