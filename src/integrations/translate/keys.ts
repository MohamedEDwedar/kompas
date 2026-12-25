import type { Db } from '@/data/db';

// Stubs: the tests come first.
export const keyRefused = async (_db: Db): Promise<boolean> => false;
export const setKeyRefused = async (_db: Db, _refused: boolean): Promise<void> => undefined;
export const usableKey = async (_db: Db): Promise<string | null> => null;
export const saveKey = async (_db: Db, _raw: string): Promise<boolean> => false;
export const forgetKey = async (_db: Db): Promise<void> => undefined;
export const maskedKey = async (): Promise<string | null> => null;
export const testKey = async (_db: Db, _opts: { fetchImpl?: typeof fetch; now?: Date } = {}): Promise<'ok' | 'auth' | 'rate-limit' | 'network'> => 'network';
