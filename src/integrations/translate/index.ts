// The translate module (config/translate.json): incoming texts in the app language. Feature code imports from here only.
// The vendor itself (registry.ts) is not handed out: a text goes there through the flow, masked and checked.
export * from './types';
export { translateConfig } from './config';
export { registerEngine } from './registry';
export { packTexts } from './batch';
export { addChars, canSpend, charsThisMonth, monthKey } from './usage';
export { forgetKey, keyRefused, maskedKey, saveKey, setKeyRefused, testKey, usableKey } from './keys';
export { fromWire, leaks, placeholders, prepare, remask, restore, settle, toWire } from './mask';
export { borderline, flagsOf, type Flag, type QualityInput } from './quality';
export { agree, checkMeaning, MEANING_TASK } from './meaning';
export { acceptPolished, polish, type PolishInput } from './polish';
export { incomingMode, MODE_KEY, type IncomingMode } from './mode';
