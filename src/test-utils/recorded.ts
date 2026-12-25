import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, commitments, incomeSources } from '@/data/schema';
import { ESTIMATE_KEY } from '@/engine/fixedContract';
import { CATEGORY_KEY } from '@/lib/categoryKeys';

// Tests only: what the recurring detector recorded in the plan (the rows that have a detector JSON, but not the seeded yearly costs a main income brings), fixed costs first, with the detector's
// own facts parsed out of detected_json.
export interface Recorded {
  id: number;
  kind: 'commitment' | 'income';
  name: string;
  categoryKey: string;
  amountCents: number;
  cadence: string;
  seenCount: number;
  lastSeenIso: string;
  sure: boolean;
  day: number;
  role: string | null;
}

export async function listRecorded(db: Db): Promise<Recorded[]> {
  const fixed = await db.select({ c: commitments, key: categories.key }).from(commitments).innerJoin(categories, eq(commitments.categoryId, categories.id))
    .where(and(eq(commitments.active, 1), isNotNull(commitments.detectedJson))).orderBy(asc(commitments.id));
  const income = await db.select().from(incomeSources).where(and(eq(incomeSources.active, 1), isNotNull(incomeSources.detectedJson))).orderBy(asc(incomeSources.id));
  const row = (kind: Recorded['kind'], id: number, name: string, categoryKey: string, amountCents: number, cadence: string, day: number | null, json: string | null, lastSeen: string | null): Recorded => {
    const d = JSON.parse(json ?? '{}') as { seen?: number; lastSeen?: string; sure?: boolean; confidence?: number; role?: string };
    const lastSeenIso = lastSeen ?? d.lastSeen ?? '';
    return { id, kind, name, categoryKey, amountCents, cadence, seenCount: d.seen ?? 0, lastSeenIso, sure: typeof d.sure === 'boolean' ? d.sure : (d.confidence ?? 0) >= 0.8, day: day ?? (lastSeenIso ? Number(lastSeenIso.slice(8, 10)) : 1), role: d.role ?? null };
  };
  return [
    ...fixed.filter(({ c }) => !ESTIMATE_KEY.test(c.merchantKey ?? '')).map(({ c, key }) => row('commitment', c.id, c.label, key, c.amountCents, c.cadence, c.dueDay, c.detectedJson, c.lastSeen)),
    ...income.map((s) => row('income', s.id, s.label, CATEGORY_KEY.income, s.amountCents, s.cadence, s.dayOfMonth, s.detectedJson, s.lastSeen)),
  ];
}
