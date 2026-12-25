// The translate module's neutral vocabulary (incoming texts in the app language, clarity spec section 8). Nothing here
// knows a vendor: the adapters in providers/ turn it into their own wire and back.

export type Target = 'en' | 'nl' | 'ar';
/** What a text is: the free part of a bank row, a line of a mail order, a printed receipt line, an agenda title or summary from mail. */
export type TextKind = 'tx_text' | 'order_line' | 'receipt_line' | 'agenda_text';
/** Where a stored translation came from; `same`: it already was in the target language, `none`: asked, no usable answer. */
export type Origin = 'machine' | 'ai' | 'user' | 'same' | 'none';
/**
 * What the checks said; `flagged`: doubted, and not improved yet; `left`: the owner's model could not answer for it, so that
 * one is not asked again. Another model is, and the same one with a later version of the prompt.
 */
export type Checked = 'ok' | 'polished' | 'flagged' | 'left';

/** `bad-reply`: the vendor refused this request, so one of its texts may be the reason. An answer that cannot be read is `network`. */
export type TranslateErrorCode = 'auth' | 'rate-limit' | 'network' | 'bad-reply';
/**
 * Every failure of a translation request. The message is the code only: never the key, the address, the vendor's words or a
 * text. `billed`: the vendor may have counted its characters all the same (a timeout, an answer that cannot be read).
 */
export class TranslateError extends Error {
  constructor(readonly code: TranslateErrorCode, readonly billed = false) { super(code); }
}

export interface MachineResult { text: string; detected: string | null }

/** One translation vendor (providers/); gate.ts talks to this only. */
export interface Engine {
  id: string;
  /** Most texts one request may carry. */
  maxPerRequest: number;
  /** Most characters one request may carry, markup included. */
  maxCharsPerRequest: number;
  /** `texts` are wire texts (mask.ts toWire). One result per text, in order. Throws TranslateError only. */
  translate(texts: string[], target: Target, key: string, fetchImpl?: typeof fetch): Promise<MachineResult[]>;
}
