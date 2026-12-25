import type { Engine } from './types';

// Stub: the tests come first.
export const packTexts = (texts: readonly string[], _limits: Pick<Engine, 'maxPerRequest' | 'maxCharsPerRequest'>): string[][] => [[...texts]];
