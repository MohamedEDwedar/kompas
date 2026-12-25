import type { Db } from '@/data/db';
import { inWordList } from '@/i18n';
import { modelReady } from '@/integrations/model';
import { translateConfig } from './config';
import { packed, send, type Outgoing, type Stop } from './gate';
import { prepare } from './mask';
import { privateNames } from './names';
import { borderline, flagsOf } from './quality';
import type { Checked, Origin, Target, TextKind } from './types';

// From a received text to a stored translation: what is stored comes first, then Google, the free quality rules, the
// classifier's meaning check, the owner's model for what is doubted, and the store. An agenda text goes to the model alone
// (config `modelOnlyKinds`), and so does everything once Google's monthly stop is reached. What may leave the phone is
// decided in gate.ts, the only thing here that sends.
//   - A failed request stores nothing: the text shows as received and is asked again later. A text that was answered with
//     something nobody can use is stored as `none`, so it is not asked again; so is one Google refuses by itself.
//   - A payment to a person with a word no list has is neither sent nor stored. The same masked text of a company may be
//     sent, so nothing is remembered about it.
//   - One run at a time: the step after a sync and a page may want the same text.

interface Item {
  raw: string;
  /** Names only the caller knows: of a bank row who was paid. The household's are read here. */
  known: readonly string[];
}
/**
 * A received text. Of a bank row the caller says whether the other party is a private person: then it is a fixed cost, any
 * other payment to a person is not offered here at all (P-2).
 */
export type FlowItem = (Item & { kind: 'tx_text'; person: boolean }) | (Item & { kind: Exclude<TextKind, 'tx_text'> });

export interface StoredRow { id: number; kind: TextKind; source: string; text: string; origin: Origin }
export interface NewRow { kind: TextKind; source: string; sourceLang: string | null; lang: Target; text: string; origin: Exclude<Origin, 'user'>; checked: Checked }
/** Where the translations are kept: one row per kind, masked text and language. The flow knows no table. */
export interface Store {
  /** The rows of these masked texts, by text. */
  get(kind: TextKind, sources: string[], lang: Target): Promise<ReadonlyMap<string, Pick<StoredRow, 'text' | 'origin'>>>;
  /** Adds the new ones; a row that is there stays as it is, the owner's edit above all. How many were added. */
  add(rows: NewRow[], now: Date): Promise<number>;
  /** Machine translations that were doubted, while no model was there to improve them. */
  flagged(lang: Target, limit: number): Promise<Pick<StoredRow, 'id' | 'kind' | 'source' | 'text'>[]>;
  /** The model's text for such a row; never over an edit of the owner. */
  improve(id: number, text: string, now: Date): Promise<void>;
  /** The model could not improve these: not doubted any more. */
  settle(ids: number[], now: Date): Promise<void>;
}

/** Why a run ended before its last text: the gate's reasons, no model for a text only the model may get, or the time was up. */
export type StopReason = Stop | 'no-model' | 'time';
export interface FlowOpts {
  store: Store;
  target: Target;
  /** Most requests to Google in this run (halves of a refused one not counted), or to the model for its own texts. */
  maxBatches: number;
  now: Date;
  /** The moment (Date.now()) after which nobody is asked any more; without it config `stepBudgetMs` from now. */
  until?: number;
  fetchImpl?: typeof fetch;
}
export interface Stored { text: string; origin: Origin }
export interface FlowResult {
  /** The leading items, in input order, that are done: stored, or not to be sent. */
  handled: number;
  stored: number;
  batches: number;
  stop: StopReason | null;
  /** What is stored for the masked texts of the items, by `keyOf`. */
  results: ReadonlyMap<string, Stored>;
}
export const keyOf = (kind: TextKind, source: string): string => `${kind}\u0000${source}`;

const isArabic = (raw: string) => /[\u0600-\u06FF]/.test(raw) && !/[A-Za-z]/.test(raw);
/**
 * Whether a text has to be translated at all; the page that shows it asks the same. Not when the app's own word list has it,
 * not a Dutch bank or shop line when the app is in Dutch, and not an Arabic text when it is in Arabic.
 */
export function needsSending(kind: TextKind, raw: string, target: Target): boolean {
  if (target === 'nl' && (kind === 'tx_text' || kind === 'receipt_line')) return false;
  if (target === 'ar' && isArabic(raw)) return false;
  return !inWordList(raw.trim());
}

let turn: Promise<unknown> = Promise.resolve();
/** Starts a job when the one before it is done, however that ended. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const mine = turn.then(job);
  turn = mine.catch(() => undefined);
  return mine;
}
const endOf = (o: { until?: number }) => o.until ?? Date.now() + translateConfig().stepBudgetMs;

/** How often one run asks Google again with half of a request it refused. One bad text among 100 takes 14. */
const HALVES = 16;
/** Texts per request to the model for the kinds only the model gets. */
const MODEL_BATCH = 50;

export const translateTexts = (db: Db, items: readonly FlowItem[], o: FlowOpts): Promise<FlowResult> => inTurn(() => run(db, items, o));

async function run(db: Db, items: readonly FlowItem[], o: FlowOpts): Promise<FlowResult> {
  const until = endOf(o);
  const late = () => Date.now() >= until;
  const names = await privateNames(db);
  /** Per item its masked text, or null when it needs no translation or has nothing that may be sent. */
  const texts = items.map((item): Outgoing | null => {
    if (!needsSending(item.kind, item.raw, o.target)) return null;
    const { source, sendable, listed } = prepare(item.kind, item.raw, [...names, ...item.known]);
    if (!sendable) return null;
    return item.kind === 'tx_text' ? { kind: item.kind, source, known: item.known, person: item.person, listed } : { kind: item.kind, source, known: item.known };
  });
  const refused = (t: Outgoing) => t.kind === 'tx_text' && t.person && !t.listed;

  const results = new Map<string, Stored>();
  for (const kind of new Set(texts.flatMap((t) => (t ? [t.kind] : [])))) {
    const sources = [...new Set(texts.flatMap((t) => (t?.kind === kind ? [t.source] : [])))];
    for (const [source, row] of await o.store.get(kind, sources, o.target)) results.set(keyOf(kind, source), { text: row.text, origin: row.origin });
  }
  const todo = new Map<string, Outgoing>();
  for (const t of texts) if (t && !refused(t) && !results.has(keyOf(t.kind, t.source)) && !todo.has(keyOf(t.kind, t.source))) todo.set(keyOf(t.kind, t.source), t);

  let stored = 0;
  let batches = 0;
  let halves = HALVES;
  const sending = { target: o.target, now: o.now, fetchImpl: o.fetchImpl };
  const row = (t: Outgoing, sourceLang: string | null, text: string, origin: NewRow['origin'], checked: Checked): NewRow => ({ kind: t.kind, source: t.source, sourceLang, lang: o.target, text, origin, checked });
  const none = (t: Outgoing, sourceLang: string | null = null) => row(t, sourceLang, t.source, 'none', 'ok');
  const keep = async (rows: NewRow[]) => {
    stored += await o.store.add(rows, o.now);
    for (const r of rows) results.set(keyOf(r.kind, r.source), { text: r.text, origin: r.origin });
  };

  /** The owner's model without a machine translation. `without`: why it stops when there is no model. */
  async function askModel(batch: Outgoing[], without: StopReason): Promise<StopReason | null> {
    if (!(await modelReady(db, 'translate'))) return without;
    if (late()) return 'time';
    const { stop, answers, failed = [] } = await send(db, 'model', batch.map((t) => ({ ...t, machine: null })), sending);
    if (stop) return stop;
    await keep(batch.flatMap((t, i) => {
      const text = answers[i];
      if (failed.includes(i)) return [];
      return [text === null ? none(t) : text === t.source ? row(t, null, text, 'same', 'ok') : row(t, null, text, 'ai', 'polished')];
    }));
    return failed.length ? 'network' : null;
  }

  async function askGoogle(batch: Outgoing[]): Promise<StopReason | null> {
    if (late()) return 'time';
    const { stop, answers } = await send(db, 'google', batch, sending);
    if (stop === 'quota') return askModel(batch, 'quota');
    if (stop === 'bad-reply') {
      // One text in it may be the reason: ask for each half, down to the text itself.
      if (batch.length === 1) { await keep([none(batch[0])]); return null; }
      const half = Math.ceil(batch.length / 2);
      for (const part of [batch.slice(0, half), batch.slice(half)]) {
        if (halves-- <= 0) return stop;
        const ended = await askGoogle(part);
        if (ended) return ended;
      }
      return null;
    }
    if (stop) return stop;
    await keep(await judged(batch, answers));
    return null;
  }

  /** Google's answers as rows. What was paid for is kept, also when the time is up before it could be checked. */
  async function judged(batch: Outgoing[], answers: ({ text: string | null; detected: string | null } | null)[]): Promise<NewRow[]> {
    const rows = new Map<number, NewRow>();
    const sure: Candidate[] = [];
    const doubt: Candidate[] = [];
    batch.forEach((t, at) => {
      const a = answers[at];
      if (a?.detected === o.target) rows.set(at, row(t, a.detected, t.source, 'same', 'ok'));
      else if (!a || a.text === null) rows.set(at, none(t, a?.detected));
      else (flagsOf({ kind: t.kind, source: t.source, output: a.text }).length ? doubt : sure).push({ at, t, machine: a.text, lang: a.detected });
    });
    const asked = (list: Candidate[]) => list.map(({ t, machine }) => ({ ...t, machine }));
    const kept = sure.length && !late() ? (await send(db, 'classifier', asked(sure), sending)).answers : [];
    sure.forEach((c, i) => {
      if (kept[i] ?? !borderline({ kind: c.t.kind, source: c.t.source, output: c.machine })) rows.set(c.at, row(c.t, c.lang, c.machine, 'machine', 'ok'));
      else doubt.push(c);
    });
    const better = doubt.length && !late() ? (await send(db, 'model', asked(doubt), sending)).answers : [];
    doubt.forEach((c, i) => {
      const text = better[i];
      rows.set(c.at, text ? row(c.t, c.lang, text, 'ai', 'polished') : row(c.t, c.lang, c.machine, 'machine', 'flagged'));
    });
    return batch.flatMap((_t, at) => rows.get(at) ?? []);
  }

  let stop: StopReason | null = null;
  async function inBatches(parts: Outgoing[][], ask: (batch: Outgoing[]) => Promise<StopReason | null>): Promise<void> {
    for (const batch of parts) {
      if (batches >= o.maxBatches) return;
      batches++;
      const ended = await ask(batch);
      if (ended) { stop = stop ?? ended; return; }
    }
  }
  const own = (t: Outgoing) => translateConfig().modelOnlyKinds.includes(t.kind);
  const all = [...todo.values()];
  await inBatches(packed(all.filter((t) => !own(t))), askGoogle);
  const forModel = all.filter(own);
  await inBatches(Array.from({ length: Math.ceil(forModel.length / MODEL_BATCH) }, (_v, i) => forModel.slice(i * MODEL_BATCH, (i + 1) * MODEL_BATCH)), (batch) => askModel(batch, 'no-model'));

  const open = texts.findIndex((t) => t !== null && !refused(t) && !results.has(keyOf(t.kind, t.source)));
  return { handled: open < 0 ? items.length : open, stored, batches, stop, results };
}
/** A translation of Google that may be right; `at`: its place in the batch. */
interface Candidate { at: number; t: Outgoing; machine: string; lang: string | null }

/**
 * Doubted translations from before there was a model: up to 50 are improved, what the model cannot improve is not offered
 * again. A failed request, or no request at all, leaves them for the next time. How many were improved.
 */
export const repolishFlagged = (db: Db, o: Omit<FlowOpts, 'maxBatches'>): Promise<number> => inTurn(async () => {
  const until = endOf(o);
  if (!(await modelReady(db, 'translate'))) return 0;
  const rows = await o.store.flagged(o.target, MODEL_BATCH);
  if (!rows.length || Date.now() >= until) return 0;
  // Who was paid is not kept with a translation. It does not matter here: a row exists only because its text was sent.
  const again = rows.map((r) => (r.kind === 'tx_text' ? { kind: r.kind, source: r.source, known: [], person: false, listed: true, machine: r.text } : { kind: r.kind, source: r.source, known: [], machine: r.text }));
  const { stop, answers, failed = [] } = await send(db, 'model', again, { target: o.target, now: o.now, fetchImpl: o.fetchImpl });
  if (stop) return 0;
  let improved = 0;
  for (const [i, r] of rows.entries()) {
    const text = answers[i];
    if (text) { await o.store.improve(r.id, text, o.now); improved++; }
  }
  await o.store.settle(rows.filter((_r, i) => answers[i] === null && !failed.includes(i)).map((r) => r.id), o.now);
  return improved;
});
