import type { Db } from '@/data/db';
import type { Target, TextKind } from './types';

// Stubs: the tests come first.
export interface PolishInput { id: number; source: string; machine: string | null; kind: TextKind; shop?: string | null }
export const acceptPolished = (_input: PolishInput, _text: string): string | null => null;
export const polish = async (_db: Db, _target: Target, _inputs: PolishInput[], _opts: { fetchImpl?: typeof fetch } = {}): Promise<Map<number, string>> => new Map();
