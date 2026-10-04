import { log } from '@/lib/log';

/** A keystore failure means "no value": the one place that decides so, and logs it (by name, never the value) so it is diagnosable. */
export async function readSecretOrNull<T>(what: string, read: () => Promise<T | null>): Promise<T | null> {
  try { return await read(); } catch (e) { log.warn('secret read failed', { what, err: String(e) }); return null; }
}
