import type { Db } from '@/data/db';
import type { Target } from '@/integrations/translate';

/** Typed only: not built yet. */
export async function translateIncoming(_db: Db, _o: { now: Date; lang: Target; fetchImpl?: typeof fetch }): Promise<{ stored: number }> {
  return { stored: 0 };
}
