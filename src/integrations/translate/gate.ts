import type { Db } from '@/data/db';
import type { Target, TextKind, TranslateErrorCode } from './types';

// Stubs: the tests come first.
export interface Outgoing { kind: TextKind; source: string; known: readonly string[] }
export type Stop = 'as-received' | 'no-key' | 'quota' | TranslateErrorCode;
export interface Sent<T> { stop: Stop | null; answers: (T | null)[]; withheld: number[] }
export interface SendOpts { target: Target; now: Date; fetchImpl?: typeof fetch }
export interface Machine { text: string | null; detected: string | null }
export function send(db: Db, to: 'google', texts: readonly Outgoing[], o: SendOpts): Promise<Sent<Machine>>;
export function send(db: Db, to: 'classifier', texts: readonly (Outgoing & { machine: string })[], o: SendOpts): Promise<Sent<boolean>>;
export function send(db: Db, to: 'model', texts: readonly (Outgoing & { machine: string | null })[], o: SendOpts): Promise<Sent<string>>;
export async function send(_db: Db, _to: string, _texts: readonly Outgoing[], _o: SendOpts): Promise<Sent<never>> {
  return { stop: 'network', answers: [], withheld: [] };
}
export { testKey } from './keys';
