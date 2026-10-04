import { CATEGORY_KEY as K } from '@/lib/categoryKeys';

// The category sets the engine reasons with, in one place. Typed as string sets: callers test any category key.
/** Spending the plan may cut (Phase 8, phone spec section 11.7). */
export const DISCRETIONARY: ReadonlySet<string> = new Set([K.eatingOut, K.delivery, K.coffee, K.entertainment, K.clothing, K.electronics, K.hobby, K.other]);
/** Spending the plan never cuts. */
export const PROTECTED: ReadonlySet<string> = new Set([K.health, K.transport, K.publicTransport, K.parking]);
/** Small recurring treats the leaks view watches from three occurrences. */
export const HABIT_CATEGORIES: ReadonlySet<string> = new Set([K.delivery, K.coffee, K.eatingOut]);
