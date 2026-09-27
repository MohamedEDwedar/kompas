import { eq } from 'drizzle-orm';
import { schema } from '../schema';
import type { Db } from '../db';
import { getClock } from '@/lib/clock';

export type NewTransaction = typeof schema.transactions.$inferInsert;

// SQLite binds one variable per column; transactions has ~25 columns, so 25 rows stay far below the limit.
const CHUNK = 25;
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

// One account per IBAN: a re-import updates the balance, a new IBAN gets a "Rekening •••• 1234" name the
// owner can change in Settings.
export async function upsertAccount(db: Db, a: { iban: string; provider: string; currency: string; balanceCents?: number | null; balanceAsOf?: string | null }): Promise<number> {
  const [row] = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.iban, a.iban));
  if (row) {
    if (a.balanceCents != null) await db.update(schema.accounts).set({ balanceCents: a.balanceCents, balanceAsOf: a.balanceAsOf ?? null }).where(eq(schema.accounts.id, row.id));
    return row.id;
  }
  const [ins] = await db
    .insert(schema.accounts)
    .values({ iban: a.iban, provider: a.provider, currency: a.currency, name: `Rekening •••• ${a.iban.slice(-4)}`, role: 'current', inBudget: 1, balanceCents: a.balanceCents ?? null, balanceAsOf: a.balanceAsOf ?? null, createdAt: getClock()().toISOString() })
    .returning({ id: schema.accounts.id });
  return ins.id;
}

// INSERT OR IGNORE on dedupe_hash: re-importing the same statement inserts nothing. Returns the new ids.
// No db.transaction (src/data/demo/seed.ts explains the driver trap); each chunk is atomic on its own and a
// re-run after an interruption simply ignores what already landed.
export async function insertTransactions(db: Db, rows: NewTransaction[]): Promise<{ inserted: number[]; ignored: number }> {
  const inserted: number[] = [];
  for (const chunk of chunks(rows, CHUNK)) {
    const res = await db.insert(schema.transactions).values(chunk).onConflictDoNothing({ target: schema.transactions.dedupeHash }).returning({ id: schema.transactions.id });
    inserted.push(...res.map((r) => r.id));
  }
  return { inserted, ignored: rows.length - inserted.length };
}

// One sync_runs row per import or fetch (Settings → Diagnose reads them): `job` is the source.
export async function recordSyncRun(db: Db, r: { source: 'camt' | 'bank' | 'lidl' | 'ah' | 'jumbo' | 'mail'; startedAt: string; finishedAt: string; ok: boolean; newCount: number; dupCount: number; error?: string }): Promise<void> {
  await db.insert(schema.syncRuns).values({ job: r.source, startedAt: r.startedAt, finishedAt: r.finishedAt, status: r.ok ? 'ok' : 'error', inserted: r.newCount, skipped: r.dupCount, error: r.error ?? null });
}
