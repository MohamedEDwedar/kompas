import { File } from 'expo-file-system';
import type { Db } from '@/data/db';
import { upsertAccount, insertTransactions, recordSyncRun, type NewTransaction } from '@/data/repos/import';
import { listUnfinished } from '@/data/repos/transactions';
import { dedupeHash, CamtError } from '@/integrations/camt/parser';
import { importerFor } from '@/integrations/import';
import { postProcessNew } from '@/services/sync/postProcess';
import { maybeBackup } from '@/services/backup/BackupService';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { optimizeDb } from '@/data/optimize';

export type ImportProgress =
  | { stage: 'reading' }
  | { stage: 'categorising'; newCount: number; dupCount: number; accounts: number }
  | { stage: 'done'; newCount: number; dupCount: number; accounts: number; fixedFound: number; skippedLlm: string | null }
  | { stage: 'error'; code: 'not-camt053' | 'malformed' | 'read' };

// Settings → Import (phone spec §8.1): read each picked statement (CAMT.053 or, Phase 5, MT940), upsert its accounts with the closing
// balance, insert the entries (INSERT OR IGNORE on the dedupe hash, so a re-import adds nothing), then run
// the categorisation pipeline over the new rows. One sync_runs row per import, failed or not.
// `fixedFound` is the number of new recurring candidates the import produced (Phase 2).
export async function importCamtFiles(db: Db, uris: string[], onProgress: (p: ImportProgress) => void, opts: { readText?: (uri: string) => Promise<string>; fetchImpl?: typeof fetch } = {}): Promise<void> {
  const readText = opts.readText ?? ((uri: string) => new File(uri).text());
  const startedAt = getClock()().toISOString();
  let newCount = 0;
  let dupCount = 0;
  const fail = async (code: 'not-camt053' | 'malformed' | 'read', detail: string) => {
    log.error('import failed', { code, detail });
    await recordSyncRun(db, { source: 'camt', startedAt, finishedAt: getClock()().toISOString(), ok: false, newCount, dupCount, error: `${code}: ${detail}`.slice(0, 200) }).catch(() => undefined);
    onProgress({ stage: 'error', code });
  };
  onProgress({ stage: 'reading' });

  const ids: number[] = [];
  const ibans = new Set<string>();
  for (const uri of uris) {
    let xml: string;
    try {
      xml = await readText(uri);
    } catch (e) {
      return fail('read', String(e));
    }
    let statements;
    try {
      // Phase 5: CAMT.053 or MT940, read from the content.
      const importer = importerFor(xml);
      if (!importer) throw new CamtError('not-camt053', 'unknown statement format');
      statements = importer.parse(xml);
    } catch (e) {
      return fail(e instanceof CamtError ? e.code : 'malformed', String(e));
    }
    try {
      for (const st of statements) {
        ibans.add(st.iban);
        const accountId = await upsertAccount(db, { iban: st.iban, provider: 'camt', currency: st.currency, balanceCents: st.closingBalanceCents, balanceAsOf: st.closingBalanceDate });
        const now = getClock()().toISOString();
        const rows: NewTransaction[] = st.entries.map((e) => ({
          accountId,
          bookingDate: e.bookingDate,
          valueDate: e.valueDate,
          amountCents: e.amountCents,
          currency: e.currency,
          counterpartyName: e.counterpartyName,
          counterpartyIban: e.counterpartyIban,
          descriptionRaw: e.descriptionRaw,
          merchantKey: '', // set by postProcessNew from the normaliser
          source: 'camt',
          externalRef: e.externalRef,
          dedupeHash: dedupeHash(e),
          needsReview: e.needsReview ? 1 : 0,
          createdAt: now,
        }));
        const r = await insertTransactions(db, rows);
        ids.push(...r.inserted);
        newCount += r.inserted.length;
        dupCount += r.ignored;
      }
    } catch (e) {
      return fail('malformed', String(e));
    }
  }

  onProgress({ stage: 'categorising', newCount, dupCount, accounts: ibans.size });
  try {
    // The new rows, plus any an earlier run left unfinished (a later file failed, or the LLM was unreachable).
    const pp = await postProcessNew(db, [...new Set([...ids, ...(await listUnfinished(db))])], { fetchImpl: opts.fetchImpl });
    await recordSyncRun(db, { source: 'camt', startedAt, finishedAt: getClock()().toISOString(), ok: true, newCount, dupCount });
    onProgress({ stage: 'done', newCount, dupCount, accounts: ibans.size, fixedFound: pp.candidates, skippedLlm: pp.skippedLlm });
  } catch (e) {
    // The rows are in; only categorisation failed. The import succeeded: its counts stand, and the rows stay
    // uncategorised until the next import or sync finishes them (listUnfinished).
    log.warn('import: categorising failed', { error: String(e) });
    await recordSyncRun(db, { source: 'camt', startedAt, finishedAt: getClock()().toISOString(), ok: true, newCount, dupCount, error: `categorise: ${String(e)}`.slice(0, 200) }).catch(() => undefined);
    onProgress({ stage: 'done', newCount, dupCount, accounts: ibans.size, fixedFound: 0, skippedLlm: 'error' });
  }
  // Performance A: the planner's statistics after a big insert (a five-year import is ~20 000 rows).
  if (newCount) await optimizeDb(db);
  // Phase 4: the last step of a sync — at most one automatic backup a day, never an error for the import.
  await maybeBackup(db, getClock()());
}
