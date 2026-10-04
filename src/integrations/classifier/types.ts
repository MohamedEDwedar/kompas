// The classifier layer's provider-neutral vocabulary (docs/classifier.md). Call sites and questions files speak only
// this; an adapter in providers/ turns it into its own wire format and back. Question ids are ours and never reach
// the model: the whole question is in `prompt`, which may point at state fields by path in backticks (`mail.subject`).

/** One option of a Choice: a description, a structured description, facts about it, or nothing (its id says it). */
export type OptionSpec = string | OptionDetail | OptionFacts | null;
/** A description with sharper edges: what the option is for, what it is not for, and examples. */
export interface OptionDetail { what: string; notFor?: string; examples?: string[] }
/** An option described by facts rather than prose (a purchase: its shop, date, total and items). */
export interface OptionFacts { facts: { [field: string]: Json } }
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

/** Pick one option. Add a none/other option: the classifier must always have one that fits. */
export interface ChoiceQuestion<O extends string = string> { kind: 'choice'; prompt: string; options: Record<O, OptionSpec> }
/** A level on a scale of 2–10 levels, low → high; describe situations, not degrees, one dimension per score. */
export interface ScoreQuestion { kind: 'score'; prompt: string; levels: readonly string[] }
/** Yes or no, phrased so that a high value means yes; `yes` / `no` describe the two sides (plain or structured). */
export interface YesNoQuestion { kind: 'yesno'; prompt: string; yes?: string | OptionDetail; no?: string | OptionDetail }
export type Question = ChoiceQuestion | ScoreQuestion | YesNoQuestion;
export type Questions = Record<string, Question>;

/** What a question is asked about: text, a structured object, or an array of texts. */
export type ClassifierState = string | Record<string, unknown> | string[];

/**
 * One call: every question is answered in parallel and independently against the same state. `task` names the caller
 * in llm_calls and picks its bands; `promptVersion` is logged with it (bump it when a question's wording changes).
 */
export interface ClassifyRequest<Q extends Questions = Questions> { task: string; promptVersion: string; state: ClassifierState; questions: Q }

/** `confidence` is 0–1 from the shape of the distribution (1 = everything on one option). */
export interface ChoiceAnswer<O extends string = string> { kind: 'choice'; choice: O; confidence: number; probabilities: Record<string, number> }
/** `score` is the expected level (Σ level × p); `level` rounds it for code that needs one outcome. */
export interface ScoreAnswer { kind: 'score'; score: number; level: number; confidence: number; probabilities: Record<string, number> }
/** `yes` is the probability of yes (0–1), the value code bands; `confidence` is how far it is from a coin toss (|2·yes − 1|). */
export interface YesNoAnswer { kind: 'yesno'; yes: number; confidence: number }
export type Answer = ChoiceAnswer | ScoreAnswer | YesNoAnswer;

/** The answer type a question gets: a Choice's answer names one of its own options. */
export type AnswerFor<Q extends Question> = Q extends ChoiceQuestion<infer O> ? ChoiceAnswer<O> : Q extends ScoreQuestion ? ScoreAnswer : Q extends YesNoQuestion ? YesNoAnswer : never;
export type Answers<Q extends Questions> = { [K in keyof Q]: AnswerFor<Q[K]> };

// ─── Errors: every failure classify() throws is one of these ───

export class ClassifierError extends Error { name = 'ClassifierError'; }
/** The key is missing, invalid or refused (a 401): Kompas remembers the refusal until the key changes. */
export class ClassifierAuthError extends ClassifierError { name = 'ClassifierAuthError'; }
/** The provider asks us to slow down; `retryAfterMs` is its hint. classify() retries once, then throws this. */
export class ClassifierRateLimited extends ClassifierError {
  name = 'ClassifierRateLimited';
  constructor(message: string, readonly retryAfterMs?: number) { super(message); }
}
/** Network error, timeout or a server failure: try again on the next run. */
export class ClassifierUnavailable extends ClassifierError { name = 'ClassifierUnavailable'; }
/** The provider refused the request as malformed (our bug); the message names the field. */
export class ClassifierInvalidRequest extends ClassifierError { name = 'ClassifierInvalidRequest'; }
/** The request was refused as too big for the provider (max_tokens_exceeded): classifyBatched splits it and retries. */
export class ClassifierTooLarge extends ClassifierInvalidRequest { name = 'ClassifierTooLarge'; }
/** The reply was not usable: not JSON, or an answer missing, of the wrong kind or out of range. */
export class ClassifierBadReply extends ClassifierError {
  name = 'ClassifierBadReply';
  /** What the reply said about itself, for llm_calls: the answering model and the tokens, when it named them. */
  constructor(message: string, readonly reply?: { model?: string; usage?: { inputTokens: number; outputTokens: number } }) { super(message); }
}
