import type { Db } from '@/data/db';
import { log } from '@/lib/log';
import { packTexts } from './batch';
import { translateConfig } from './config';
import { setKeyRefused, storedKey, usableKey } from './keys';
import { answerLeaks, fromWire, leaks, toWire, worthSending } from './mask';
import { checkMeaning } from './meaning';
import { incomingMode } from './mode';
import { privateNames } from './names';
import { polish } from './polish';
import { engine } from './registry';
import { TranslateError, type MachineResult, type Target, type TextKind, type TranslateErrorCode } from './types';
import { addChars, canSpend } from './usage';

// The one way out for an incoming text, whoever receives it: Google, the classifier or the owner's own model. What is sent
// cannot be called back, so everything that decides about it stands here and not with the callers, and
// __tests__/boundary.test.ts lets nobody past it:
//   - no request without a saved Google key that was not refused (saving it is what switches the feature on), and none
//     while the owner wants the texts as received;
//   - an agenda text goes to the owner's own model only (config `modelOnlyKinds`);
//   - a text with something private left in it is withheld, whatever masked it, and so is one whose translation shows a
//     name. The names that never leave are read here (names.ts), so no caller can forget them. Only the number of the
//     texts is logged;
//   - a bank text of a payment to a person goes only when no word was held back for being in no list;
//   - Google stops at the monthly limit, and every request it may have billed is counted.

export type Receiver = 'google' | 'classifier' | 'model';
/** `known`: the names it was masked with, as far as only the caller knows them (who was paid). */
interface Masked { source: string; known: readonly string[] }
/** A masked text (mask.ts prepare). Of a bank text the caller must say who was paid: `person` true for a private person. */
export type Outgoing =
  | (Masked & { kind: 'tx_text'; person: boolean; listed: boolean })
  | (Masked & { kind: Exclude<TextKind, 'tx_text'> });
/** Why nothing went, or why the request failed. `bad-reply`: Google could not read the request, or its answer was no answer. */
export type Stop = 'as-received' | 'no-key' | 'quota' | TranslateErrorCode;
export interface Sent<T> {
  stop: Stop | null;
  /** One per text, in order; null when it was withheld or has no answer. */
  answers: (T | null)[];
  /** The places of the texts that were not sent, because of what is in them. */
  withheld: number[];
  /** The places of the texts whose request to the model failed: nobody knows what it would have said. */
  failed?: number[];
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
    const failed: number[] = [];
    const better = await polish(db, o.target, go.map((t) => ({ id: t.i, source: t.source, machine: t.machine ?? null, kind: t.kind })), { fetchImpl: o.fetchImpl, onFailed: (ids) => failed.push(...ids) });
    go.forEach((t) => { answers[t.i] = better.get(t.i) ?? null; });
    if (failed.length) return { stop: null, answers, withheld, failed };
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

/** One request to Google with wire texts: its results, or why there are none. Counts what it may have billed. */
async function askGoogle(db: Db, key: string, wire: string[], o: SendOpts): Promise<MachineResult[] | TranslateErrorCode> {
  // An answer that was paid for is not lost because the counter could not be written.
  const count = () => addChars(db, o.now, size(wire)).catch(() => log.warn('translate.count failed'));
  let results: MachineResult[];
  try {
    results = await engine().translate(wire, o.target, key, o.fetchImpl);
  } catch (e) {
    const error = e instanceof TranslateError ? e : new TranslateError('network');
    if (error.billed) await count();
    if (error.code === 'auth') await setKeyRefused(db, true);
    return error.code;
  }
  await count();
  return results;
}

/** What "Test translation" sends: always this, never a text of the owner. */
const SAMPLE = 'Huur september';

/** Translates the sample with the stored key, refused or not. Remembers a refusal, lifts it when it works, counts the characters. */
export async function testKey(db: Db, opts: { fetchImpl?: typeof fetch; now?: Date } = {}): Promise<'ok' | 'auth' | 'rate-limit' | 'network'> {
  const key = await storedKey();
  if (!key) return 'auth';
  const results = await askGoogle(db, key, [SAMPLE], { target: 'en', now: opts.now ?? new Date(), fetchImpl: opts.fetchImpl });
  if (Array.isArray(results)) {
    await setKeyRefused(db, false);
    return 'ok';
  }
  return results === 'bad-reply' ? 'network' : results;
}

/** Texts in order, as many per request as Google takes. */
export function packed<T extends Outgoing>(texts: readonly T[]): T[][] {
  let at = 0;
  return packTexts(texts.map((t) => toWire(t.source)), engine()).map((part) => texts.slice(at, (at += part.length)));
}
