// The translate module (config/translate.json): incoming texts in the app language. Feature code imports from here only.
// Nothing here sends a text: that is gate.ts, and only the flow, inside this module, uses it.
export * from './types';
export { translateConfig } from './config';
export { registerEngine } from './registry';
export { packTexts } from './batch';
export { addChars, canSpend, charsThisMonth, monthKey, monthUsedUp } from './usage';
export { forgetKey, keyState, maskedKey, saveKey, setKeyState, usableKey, type KeyState } from './keys';
export { modelRefused, testKey } from './gate';
export { keyOf, needsSending, repolishFlagged, translateTexts, type FlowItem, type FlowOpts, type FlowResult, type NewRow, type StopReason, type Store, type Stored, type StoredRow } from './flow';
export { NAMES_KEY } from '@/data/repos/privateNames';
export { incomingMode, MODE_KEY, permission, type IncomingMode } from './mode';
export { leaks, placeholders, prepare, remask, restore, settle, type Prepared } from './mask';
export { borderline, flagsOf, type Flag, type QualityInput } from './quality';
