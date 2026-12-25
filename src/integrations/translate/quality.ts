import type { TextKind } from './types';

// Stubs: the tests come first.
export interface QualityInput { kind: TextKind; source: string; output: string }
export type Flag = 'unchanged' | 'code' | 'cut' | 'short';
export const flagsOf = (_i: QualityInput): Flag[] => ['unchanged', 'code', 'cut', 'short'];
export const borderline = (_i: QualityInput): boolean => false;
