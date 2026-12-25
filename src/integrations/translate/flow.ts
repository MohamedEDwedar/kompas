import type { Db } from '@/data/db';
import { privateNames } from '@/data/repos/privateNames';
import { inWordList } from '@/i18n';
import { safeErr } from '@/lib/log';
import { translateConfig } from './config';
import { CONSTANT, modelInUse, packed, send, type Machine, type Outgoing, type SendOpts, type Stop } from './gate';
import { prepare } from './mask';
import { monthKey } from './usage';
import { borderline, flagsOf } from './quality';
import type { Checked, Origin, Target, TextKind } from './types';

// From a received text to a stored translation: what is stored comes first, then Google, the free quality rules, the
// classifier's meaning check, and the owner's model for what is doubted. An agenda text goes to the model alone (config
// `modelOnlyKinds`), and so does everything once Google's monthly stop is reached. What may leave the phone is decided in
// gate.ts, the only thing here that sends.
//   - What Google was paid for is stored at once, as doubted; the checks and the model improve the stored rows. The app may
//     stop at any moment and loses nothing.
//   - A text is written off (`none`, not asked again) only when it is to blame itself: an answer that lost a placeholder, or
//     a refusal by a Google that does answer other texts. A request that failed stores nothing.
//   - What the model cannot answer for, or its provider refuses, is left for another model or a later version of its prompt
//     (`left`), so nothing is sent without end. What the model left because Google had stopped for the month goes to Google in
//     the next one (S-36).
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

/**
 * `leftBy`: with `left` the model that could not answer, as gate.ts `modelInUse` names it (version of the prompt, provider and
 * model); otherwise null. Another one gets the text again.
 */
export interface StoredRow { id: number; kind: TextKind; source: string; text: string; origin: Origin; checked: Checked; leftBy: string | null; updatedAt: string }
export interface NewRow { kind: TextKind; source: string; sourceLang: string | null; lang: Target; text: string; origin: Exclude<Origin, 'user'>; checked: Checked; leftBy: string | null }
/** What the flow asks of a stored text. */
type Found = Pick<StoredRow, 'id' | 'text' | 'origin' | 'checked' | 'leftBy' | 'updatedAt'>;
/** Where the translations are kept: one row per kind, masked text and language. The flow knows no table (repos/textTranslations.ts has it). */
export interface Store {
  /** The rows of these masked texts, by text. */
  get(kind: TextKind, sources: string[], lang: Target): Promise<ReadonlyMap<string, Found>>;
  /**
   * Adds the new ones. A row that is there stays as it is, the owner's edit above all, but for one without a translation that
   * a model left (`none` and `left`): that one is replaced. How many were added or replaced.
   */
  add(rows: NewRow[], now: Date): Promise<number>;
  /** Machine translations to offer to `model`, the oldest first: the doubted ones (`flagged`), and what another model `left`. */
  flagged(lang: Target, limit: number, model: string): Promise<Pick<StoredRow, 'id' | 'kind' | 'source' | 'text'>[]>;
  /** The model's text for such a row; never over an edit of the owner. */
  improve(id: number, text: string, now: Date): Promise<void>;
  /** These are not doubted any more: `flagged` and `left` become `ok`. */
  settle(ids: number[], now: Date): Promise<void>;
  /** `model` cannot answer for these: `flagged` and `left` become `left`, by this model. */
  leave(ids: number[], model: string, now: Date): Promise<void>;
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
  /**
   * Per item what there is when the run ends: '' when nothing of it is sent, the masked text its translation is stored under,
   * or null when it is still open: not reached, or left for another model or another month.
   */
  done: (string | null)[];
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
/** How many texts the model left out of its answer one run asks again by themselves. */
const ALONE = 5;
/** Doubted rows one call of `repolishFlagged` takes. */
const REPOLISH = 50;
/** How many texts are masked in one piece: a long list gives the screen its turn in between. */
const PIECE = 20;
const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));
const own = (kind: TextKind) => translateConfig().modelOnlyKinds.includes(kind);

const halvesOf = <T>(list: readonly T[]): T[][] => { const half = Math.ceil(list.length / 2); return [list.slice(0, half), list.slice(half)]; };
/** An error of the store can quote the texts in its message: it goes on without them. */
const withoutTexts = (e: unknown): never => { throw new Error(safeErr(e)); };

export const translateTexts = (db: Db, items: readonly FlowItem[], o: FlowOpts): Promise<FlowResult> => inTurn(() => run(db, items, o).catch(withoutTexts));

async function run(db: Db, items: readonly FlowItem[], o: FlowOpts): Promise<FlowResult> {
  const until = endOf(o);
  const late = () => Date.now() >= until;
  const sending: SendOpts = { target: o.target, now: o.now, fetchImpl: o.fetchImpl };
  const names = await privateNames(db);
  if (!names) return { handled: 0, stored: 0, batches: 0, done: items.map(() => null), stop: 'names', results: new Map() };
  const model = await modelInUse(db);
  /** The masked text of an item, or null when it needs no translation or has nothing that may be sent. */
  const maskOne = (item: FlowItem): Outgoing | null => {
    if (!needsSending(item.kind, item.raw, o.target)) return null;
    const { source, sendable, listed } = prepare(item.kind, item.raw, [...names, ...item.known]);
    if (!sendable) return null;
    return item.kind === 'tx_text' ? { kind: item.kind, source, known: item.known, person: item.person, listed } : { kind: item.kind, source, known: item.known };
  };
  const texts: (Outgoing | null)[] = [];
  for (const item of items) {
    if (texts.length && texts.length % PIECE === 0) await yieldToUi();
    texts.push(maskOne(item));
  }
  const refused = (t: Outgoing) => t.kind === 'tx_text' && t.person && !t.listed;
  const key = (t: { kind: TextKind; source: string }) => keyOf(t.kind, t.source);

  /** Whether a model left a text without a translation: the one state that is not the end of it. */
  const isLeft = (r: Found) => r.origin === 'none' && r.checked === 'left';
  /** It is asked again when it is another model's turn. Of Google's kinds also in another month: Google had stopped for that one. */
  const again = (kind: TextKind, r: Found) => isLeft(r) && ((model !== null && r.leftBy !== model) || (!own(kind) && monthKey(new Date(r.updatedAt)) !== monthKey(o.now)));
  /** What is stored for the texts of this run, but for what is asked again. */
  const rows = new Map<string, Found>();
  const read = async (list: readonly { kind: TextKind; source: string }[]) => {
    for (const kind of new Set(list.map((t) => t.kind))) {
      const sources = [...new Set(list.filter((t) => t.kind === kind).map((t) => t.source))];
      for (const [source, r] of await o.store.get(kind, sources, o.target)) {
        if (!again(kind, r)) rows.set(keyOf(kind, source), r);
      }
    }
  };
  let stored = 0;
  /** Adds rows and reads them back: the owner may have written one in the meantime, and that one stays. */
  const keep = async (fresh: NewRow[]) => {
    stored += await o.store.add(fresh, o.now);
    await read(fresh);
  };
  const row = (t: Outgoing, sourceLang: string | null, text: string, origin: NewRow['origin'], checked: Checked): NewRow => ({ kind: t.kind, source: t.source, sourceLang, lang: o.target, text, origin, checked, leftBy: checked === 'left' ? model : null });
  const none = (t: Outgoing, sourceLang: string | null = null) => row(t, sourceLang, t.source, 'none', 'ok');
  const left = (t: Outgoing) => row(t, null, t.source, 'none', 'left');

  // ─── The owner's model alone ───
  let split = false; // a request it could not answer was halved once in this run
  let alone = ALONE;
  /** `without`: why it stops when there is no model. `part`: the last request for these texts. */
  async function askModel(batch: Outgoing[], without: StopReason, part = false): Promise<StopReason | null> {
    if (!model) return without;
    if (late()) return 'time';
    const { stop, answers, missing = [], failed } = await send(db, 'model', batch.map((t) => ({ ...t, machine: null })), sending);
    if (stop) return stop;
    if (failed === 'no-answer') return 'network';
    if (failed) {
      if (part || batch.length === 1) { await keep(batch.map(left)); return null; }
      if (split) return 'bad-reply'; // the next run starts with this one
      split = true;
      return inOrder(halvesOf(batch), (half) => askModel(half, without, true));
    }
    await keep(batch.flatMap((t, i) => {
      const text = answers[i];
      if (missing.includes(i)) return batch.length > 1 ? [] : [left(t)];
      return [text === null ? left(t) : text === t.source ? row(t, null, text, 'same', 'ok') : row(t, null, text, 'ai', 'polished')];
    }));
    // Nothing was said about these: each is asked by itself, now or in a next run.
    return inOrder(batch.length > 1 ? missing.slice(0, Math.max(0, alone)) : [], (i) => { alone--; return askModel([batch[i]], without, true); });
  }

  // ─── Google, then the checks ───
  let answered = false; // Google translated something in this run
  let halves = HALVES;
  async function askGoogle(batch: Outgoing[]): Promise<StopReason | null> {
    if (late()) return 'time';
    const { stop, answers } = await send(db, 'google', batch, sending);
    if (stop === 'quota') return inOrder(packed(batch, 'model'), (part) => askModel(part, 'quota'));
    if (stop === 'bad-reply') {
      // One of the texts may be the reason, or something else altogether. Then Google refuses the constant too.
      if (!answered) answered = (await send(db, 'google', [CONSTANT], sending)).answers[0] !== null;
      if (!answered) return stop;
      if (batch.length === 1) { await keep([none(batch[0])]); return null; }
      return inOrder(halvesOf(batch), async (half) => (halves-- > 0 ? askGoogle(half) : stop));
    }
    if (stop) return stop;
    answered = answered || answers.some((a) => a !== null);
    await keep(batch.map((t, i) => firstRow(t, answers[i])));
    await check(batch);
    return null;
  }
  function firstRow(t: Outgoing, a: Machine | null): NewRow {
    if (a?.detected === o.target) return row(t, a.detected, t.source, 'same', 'ok');
    return a && a.text !== null ? row(t, a.detected, a.text, 'machine', 'flagged') : none(t, a?.detected);
  }
  /** The rules, the classifier and the model over what Google just gave. What the time leaves unchecked stays doubted. */
  async function check(batch: Outgoing[]): Promise<void> {
    const doubted = batch.flatMap((t): Doubted[] => { const r = rows.get(key(t)); return r?.origin === 'machine' && r.checked === 'flagged' ? [{ ...t, id: r.id, machine: r.text }] : []; });
    const sure = doubted.filter((d) => !flagsOf({ kind: d.kind, source: d.source, output: d.machine }).length);
    const kept = sure.length && !late() ? (await send(db, 'classifier', sure, sending)).answers : [];
    const good = new Set(sure.filter((d, i) => kept[i] ?? !borderline({ kind: d.kind, source: d.source, output: d.machine })).map((d) => d.id));
    if (good.size) await o.store.settle([...good], o.now);
    if (model) await improve(db, doubted.filter((d) => !good.has(d.id)), o.store, model, sending, late, false);
    if (doubted.length) await read(batch);
  }

  // ─── The run ───
  await read(texts.filter((t): t is Outgoing => t !== null));
  const todo = new Map<string, Outgoing>();
  for (const t of texts) if (t && !refused(t) && !rows.has(key(t)) && !todo.has(key(t))) todo.set(key(t), t);
  const all = [...todo.values()];

  let batches = 0;
  let stop: StopReason | null = null;
  const inBatches = async (parts: Outgoing[][], ask: (batch: Outgoing[]) => Promise<StopReason | null>) => {
    const ended = await inOrder(parts.slice(0, Math.max(0, o.maxBatches - batches)), (batch) => { batches++; return ask(batch); });
    stop = stop ?? ended;
    return stop;
  };
  const reached = (await inBatches(packed(all.filter((t) => !own(t.kind)), 'google'), askGoogle)) !== 'network';
  // When Google cannot be reached the phone is offline, as a rule.
  if (reached) await inBatches(packed(all.filter((t) => own(t.kind)), 'model'), (batch) => askModel(batch, 'no-model'));

  const open = texts.findIndex((t) => t !== null && !refused(t) && !rows.has(key(t)));
  const done = texts.map((t) => { if (!t || refused(t)) return ''; const r = rows.get(key(t)); return r && !isLeft(r) ? t.source : null; });
  return { handled: open < 0 ? items.length : open, stored, batches, done, stop, results: new Map([...rows].map(([k, r]) => [k, { text: r.text, origin: r.origin }])) };
}

/** Each in turn, until one says why it has to stop. */
async function inOrder<T>(list: readonly T[], ask: (one: T) => Promise<StopReason | null>): Promise<StopReason | null> {
  for (const one of list) {
    const ended = await ask(one);
    if (ended) return ended;
  }
  return null;
}

/** A stored translation of Google that is doubted. */
type Doubted = Outgoing & { id: number; machine: string };
/**
 * Asks the owner's model for something better, and writes that over the stored row. How many were improved. A request it
 * cannot answer is halved once; what then still has no answer is left for another model. When it cannot be asked at all,
 * or a second request goes wrong, the rest stays doubted for the next time. `last`: what it cannot improve is doubted no more.
 */
async function improve(db: Db, doubted: readonly Doubted[], store: Store, model: string, sending: SendOpts, late: () => boolean, last: boolean): Promise<number> {
  const queue = packed(doubted, 'model').map((part) => ({ part, half: false }));
  const ids = (list: readonly Doubted[]) => list.map((d) => d.id);
  let split = false;
  let improved = 0;
  for (let next = queue.shift(); next && !late(); next = queue.shift()) {
    const { part, half } = next;
    const { stop, answers, missing = [], failed } = await send(db, 'model', part, sending);
    if (stop || failed === 'no-answer') break;
    if (failed) {
      if (half || part.length === 1) await store.leave(ids(part), model, sending.now);
      else if (split) break;
      else { split = true; queue.unshift(...halvesOf(part).map((p) => ({ part: p, half: true }))); }
      continue;
    }
    for (const [i, d] of part.entries()) {
      const text = answers[i];
      if (text) { await store.improve(d.id, text, sending.now); improved++; }
    }
    if (!last) continue;
    // An answer nobody can use: Google's text will do. No word about it: left.
    const unusable = part.filter((_d, i) => answers[i] === null && !missing.includes(i));
    const unsaid = part.filter((_d, i) => missing.includes(i));
    if (unusable.length) await store.settle(ids(unusable), sending.now);
    if (unsaid.length) await store.leave(ids(unsaid), model, sending.now);
  }
  return improved;
}

/**
 * Doubted translations of earlier runs, once there is a model and time: up to 50 are improved, and what the model cannot
 * improve is not offered again. A request that fails leaves them for the next time. How many were improved.
 */
export const repolishFlagged = (db: Db, o: Omit<FlowOpts, 'maxBatches'>): Promise<number> => inTurn(async () => {
  const until = endOf(o);
  const model = await modelInUse(db);
  if (!model) return 0;
  // Who was paid is not kept with a translation. It does not matter here: a row exists only because its text was sent.
  const doubted = (await o.store.flagged(o.target, REPOLISH, model)).map((r): Doubted =>
    r.kind === 'tx_text' ? { id: r.id, kind: r.kind, source: r.source, known: [], person: false, listed: true, machine: r.text } : { id: r.id, kind: r.kind, source: r.source, known: [], machine: r.text });
  return improve(db, doubted, o.store, model, { target: o.target, now: o.now, fetchImpl: o.fetchImpl }, () => Date.now() >= until, true);
}).catch(withoutTexts);
