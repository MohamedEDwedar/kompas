import { fileReader } from '@/platform/registry';
import { unzipSync } from 'fflate';
import { and, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { transactions } from '@/data/schema';
import { insertTransactions, newestBankDays, recordSyncRun, upsertAccount, rekeyLegacyRows, type NewTransaction } from '@/data/repos/import';
import { listUnfinished } from '@/data/repos/transactions';
import { statementKeys } from '@/normalise/statementKeys';
import { dedupeHash, ImportError, importerFor, decodeStatement, type ParsedStatement } from '@/integrations/import';
import { postProcessNew } from '@/services/sync/postProcess';
import { matchSettlements } from '@/sharing/settle';
import { historyCutoff, KEEP_HISTORY, type KeepHistory } from '@/services/history';
import { getSetting } from '@/data/repos/settings';
import { refineStores } from '@/services/stores/storeAi';
import { maybeBackup } from '@/integrations/backup/BackupService';
import { getClock } from '@/lib/clock';
import { addDays } from '@/lib/dateMath';
import { log } from '@/lib/log';
import { optimizeDb } from '@/data/optimize';
import { backfillHealth } from '@/services/sync/healthBackfill';

export type ImportErrorCode = 'unknown-format' | 'malformed' | 'read';
/** What the picked files held: per file whether it was read, per account the period, the rows and the money in and out. */
export interface ImportSummary {
  files: { name: string; error: ImportErrorCode | null; rows: number; detail?: string }[];
  accounts: { iban: string; from: string; to: string; rows: number; inCents: number; outCents: number }[];
  newCount: number;
  dupCount: number;
}
export type ImportProgress =
  | { stage: 'reading'; file: number; files: number }
  | { stage: 'categorising'; summary: ImportSummary }
  | { stage: 'done'; summary: ImportSummary; categorised: number; toReview: number; fixedFound: number; skippedLlm: string | null }
  | { stage: 'error'; code: ImportErrorCode; summary: ImportSummary };

export interface PickedFile { uri: string; name?: string }
type Read = (uri: string) => Promise<Uint8Array | string>;

/** A file that ends at most this many days before the newest one of its import was taken from the bank with it. */
const ONE_DOWNLOAD_DAYS = 35;
export const MAX_ZIP_ENTRIES = 500;
export const MAX_ZIP_ENTRY_BYTES = 50 * 1024 * 1024;
// What may reach the logs and sync_runs.error: an ImportError's code and line, never a value from the file.
const safe = (e: unknown) => (e instanceof ImportError ? e.message : 'unexpected');

// A picked file → its statement texts: a ZIP (ABN AMRO's CAMT.053 download is one file per day in a ZIP) gives each
// entry that is not a folder or a macOS resource fork; anything else is one text.
function texts(name: string, data: Uint8Array | string): { name: string; text: string }[] {
  if (typeof data === 'string') return [{ name, text: data }];
  if (data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04) {
    // A hostile ZIP must not inflate without bound: a capped entry count and a capped size per entry end in a clean error.
    let entries = 0;
    const files = unzipSync(data, { filter: (f) => {
      if (f.name.endsWith('/') || f.name.startsWith('__MACOSX/')) return false;
      if (++entries > MAX_ZIP_ENTRIES || f.originalSize > MAX_ZIP_ENTRY_BYTES) throw new ImportError('malformed', 'zip too large');
      return true;
    } });
    return Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(([n, b]) => ({ name: n, text: decodeStatement(b) }));
  }
  return [{ name, text: decodeStatement(data) }];
}

// Settings → Import (phone spec §8.1): read each picked statement (CAMT.053, MT940 or a bank's CSV, a ZIP of them too), upsert its
// accounts with the closing balance, insert the entries oldest first (INSERT OR IGNORE on the statement key, so a
// re-import, or the same days in the other format, adds nothing), then run the categorisation pipeline over the new
// rows. A file that cannot be read is named in the summary and the rest still import; the import fails only when no
// file could be read. One sync_runs row per import, failed or not.
export async function importStatementFiles(db: Db, picked: (PickedFile | string)[], onProgress: (p: ImportProgress) => void, opts: { read?: Read; fetchImpl?: typeof fetch } = {}): Promise<void> {
  const read: Read = opts.read ?? ((uri) => fileReader().readBytes(uri));
  const startedAt = getClock()().toISOString();
  const summary: ImportSummary = { files: [], accounts: [], newCount: 0, dupCount: 0 };

  // 1. Read and parse every file; a bad one is recorded and skipped.
  const parsed: { st: ParsedStatement; keys: string[] }[] = [];
  const files = picked.map((p) => (typeof p === 'string' ? { uri: p, name: p } : { uri: p.uri, name: p.name ?? p.uri.split('/').pop() ?? p.uri }));
  for (const [i, f] of files.entries()) {
    onProgress({ stage: 'reading', file: i + 1, files: files.length });
    let parts: { name: string; text: string }[];
    try {
      parts = texts(f.name, await read(f.uri));
    } catch (e) {
      log.error('import: read failed', { file: f.name, error: safe(e) });
      summary.files.push({ name: f.name, error: 'read', rows: 0 });
      continue;
    }
    for (const part of parts) {
      try {
        const importer = importerFor(part.text);
        if (!importer) throw new ImportError('unknown-format', 'unknown statement format');
        const sts = importer.parse(part.text);
        // Keys per file: the n-th equal amount of a day is the same row in a CAMT and in an MT940 export.
        const keys = statementKeys(sts.flatMap((s) => s.entries));
        let k = 0;
        for (const st of sts) {
          parsed.push({ st, keys: keys.slice(k, k + st.entries.length) });
          k += st.entries.length;
        }
        summary.files.push({ name: part.name, error: null, rows: keys.length });
      } catch (e) {
        log.error('import: parse failed', { file: part.name, error: safe(e) });
        summary.files.push({ name: part.name, error: e instanceof ImportError ? e.code : 'malformed', rows: 0, detail: safe(e) });
      }
    }
  }
  if (!parsed.length) {
    const code = summary.files.find((f) => f.error)?.error ?? 'malformed';
    await recordSyncRun(db, { source: 'camt', startedAt, finishedAt: getClock()().toISOString(), ok: false, newCount: 0, dupCount: 0, error: summary.files.map((f) => `${f.name}: ${f.detail ?? f.error}`).join('; ').slice(0, 200) }).catch(() => undefined);
    onProgress({ stage: 'error', code, summary });
    return;
  }

  // 2. Accounts: the closing balance of each account's latest statement.
  const accountIds = new Map<string, number>();
  const latest = new Map<string, ParsedStatement>();
  for (const { st } of parsed) {
    const prev = latest.get(st.iban);
    if (!prev || (st.closingBalanceDate ?? '') >= (prev.closingBalanceDate ?? '')) latest.set(st.iban, st);
  }
  // The files of one import were taken from the bank together: an account without a booking for days is known up to the newest day of them all (Clarity C7, C-33).
  // One that ends more than a month before it is an older file, and keeps its own day (C-46). So does one of an account of which later rows are known: they are
  // not in its balance, and only its own day says so (C-54).
  const upTo = parsed.reduce<string | null>((day, { st }) => (st.closingBalanceDate && (!day || st.closingBalanceDate > day) ? st.closingBalanceDate : day), null);
  try {
    const newest = await newestBankDays(db);
    for (const { st } of parsed) for (const e of st.entries) if (e.bookingDate > (newest.get(st.iban) ?? '')) newest.set(st.iban, e.bookingDate);
    for (const st of latest.values()) {
      const own = st.closingBalanceDate, withTheRest = upTo && own && own >= addDays(upTo, -ONE_DOWNLOAD_DAYS) && (newest.get(st.iban) ?? '') <= own;
      accountIds.set(st.iban, await upsertAccount(db, { iban: st.iban, provider: 'camt', currency: st.currency, balanceCents: st.closingBalanceCents, balanceAsOf: withTheRest ? upTo : own }));
    }
  } catch (e) {
    // A database error ends the import cleanly (the screen leaves "reading"); nothing is inserted yet.
    log.error('import: accounts failed', { detail: safe(e) });
    await recordSyncRun(db, { source: 'camt', startedAt, finishedAt: getClock()().toISOString(), ok: false, newCount: 0, dupCount: 0, error: `accounts: ${safe(e)}`.slice(0, 200) }).catch(() => undefined);
    onProgress({ stage: 'error', code: 'malformed', summary });
    return;
  }

  // 3. Rows, oldest first, so ids follow the calendar whatever order the files were picked in.
  const now = getClock()().toISOString();
  const rows: NewTransaction[] = parsed.flatMap(({ st, keys }) => st.entries.map((e, i) => ({
    accountId: accountIds.get(st.iban)!,
    bookingDate: e.bookingDate,
    valueDate: e.valueDate,
    amountCents: e.amountCents,
    currency: e.currency,
    counterpartyName: e.counterpartyName,
    counterpartyIban: e.counterpartyIban,
    descriptionRaw: e.descriptionRaw,
    merchantKey: '', // set by postProcessNew from the normaliser
    source: 'camt' as const,
    externalRef: e.externalRef,
    dedupeHash: keys[i],
    needsReview: e.needsReview ? 1 : 0,
    createdAt: now,
  })));
  const bankHashes = parsed.flatMap(({ st }) => st.entries.map(dedupeHash));
  const rowCamt = parsed.flatMap(({ st }) => st.entries.map(() => st.namespace.startsWith('camt')));
  const ids: number[] = [];
  try {
    await rekeyLegacyRows(db);
    // A row a bank sync (Bank connect) already brought in carries that sync's hash, not a statement key.
    const synced = await existingHashes(db, bankHashes);
    // The same row in two files of this import: the CAMT.053 one, which names the counterparty more fully (ABN AMRO's
    // MT940 cuts the text off, IBAN and all).
    const best = new Map<string, NewTransaction>();
    rows.forEach((r, i) => {
      if (synced.has(bankHashes[i])) return;
      const had = best.get(r.dedupeHash);
      if (!had || (rowCamt[i] && !had.counterpartyIban && r.counterpartyIban)) best.set(r.dedupeHash, r);
    });
    // Settings → Backup → Keep history: rows older than the window are not brought in (the sync removes rows as they age).
    const cutoff = historyCutoff((await getSetting<KeepHistory>(db, KEEP_HISTORY)) ?? 'all', getClock()());
    const fresh = [...best.values()].filter((t) => !cutoff || t.bookingDate >= cutoff).sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
    const r = await insertTransactions(db, fresh);
    ids.push(...r.inserted);
    // A row an earlier import brought in without its counterparty (an MT940) gets it from this file, and is sorted again.
    ids.push(...(await fillCounterparties(db, fresh)));
    summary.newCount = r.inserted.length;
    summary.dupCount = fresh.length - r.inserted.length + (rows.length - best.size);
  } catch (e) {
    log.error('import failed', { code: 'malformed', detail: safe(e) });
    await recordSyncRun(db, { source: 'camt', startedAt, finishedAt: getClock()().toISOString(), ok: false, newCount: 0, dupCount: 0, error: `malformed: ${safe(e)}`.slice(0, 200) }).catch(() => undefined);
    onProgress({ stage: 'error', code: 'malformed', summary });
    return;
  }
  // The summary per account: what the files hold (new and already known rows alike), once per statement key.
  const seen = new Set<string>();
  const byIban = new Map<string, ImportSummary['accounts'][number]>();
  for (const { st, keys } of parsed) {
    st.entries.forEach((e, i) => {
      if (seen.has(keys[i])) return;
      seen.add(keys[i]);
      const a = byIban.get(st.iban) ?? { iban: st.iban, from: e.bookingDate, to: e.bookingDate, rows: 0, inCents: 0, outCents: 0 };
      a.rows++;
      if (e.bookingDate < a.from) a.from = e.bookingDate;
      if (e.bookingDate > a.to) a.to = e.bookingDate;
      if (e.amountCents >= 0) a.inCents += e.amountCents;
      else a.outCents -= e.amountCents;
      byIban.set(st.iban, a);
    });
  }
  summary.accounts = [...byIban.values()].sort((a, b) => a.iban.localeCompare(b.iban));

  onProgress({ stage: 'categorising', summary });
  const { newCount, dupCount } = summary;
  try {
    // The new rows, plus any an earlier run left unfinished (the LLM was unreachable, the app was closed).
    const pp = await postProcessNew(db, [...new Set([...ids, ...(await listUnfinished(db))])], { fetchImpl: opts.fetchImpl, fullRematch: true });
    await recordSyncRun(db, { source: 'camt', startedAt, finishedAt: getClock()().toISOString(), ok: true, newCount, dupCount });
    onProgress({ stage: 'done', summary, ...(await categorisedOf(db, ids)), fixedFound: pp.candidates, skippedLlm: pp.skippedLlm });
  } catch (e) {
    // The rows are in; only categorisation failed. The import succeeded: its counts stand, and the rows stay
    // uncategorised until the next import or sync finishes them (listUnfinished).
    log.warn('import: categorising failed', { error: safe(e) });
    await recordSyncRun(db, { source: 'camt', startedAt, finishedAt: getClock()().toISOString(), ok: true, newCount, dupCount, error: `categorise: ${safe(e)}`.slice(0, 200) }).catch(() => undefined);
    onProgress({ stage: 'done', summary, categorised: 0, toReview: 0, fixedFound: 0, skippedLlm: 'error' });
  }
  // Household sharing: a credit that paid a received settle-up links to it now, not on the next sync (never an error for the import).
  if (newCount) await matchSettlements(db, getClock()()).catch((e) => log.warn('import: settle-up match failed', safe(e)));
  // Winkels: one store per shop right away ("AH" and "Albert Heijn"), names and categories, not only on the next sync.
  // Bounded per run (storeAi.ts); without a classifier key it sends nothing. Never an error for the import.
  if (newCount) await refineStores(db, getClock()(), { fetch: opts.fetchImpl }).catch((e) => log.warn('import: stores failed', String(e)));
  // Health from day one: the imported history's closed cycles get their health rows (needs a payday; never an error for the import).
  if (newCount) await backfillHealth(db, getClock()()).catch((e) => log.warn('import: health backfill failed', safe(e)));
  // Performance A: the planner's statistics after a big insert (a five-year import is ~20 000 rows).
  if (newCount) await optimizeDb(db);
  // Phase 4: the last step of a sync — at most one automatic backup a day, never an error for the import.
  await maybeBackup(db, getClock()());
}

// Existing rows (same statement key) without a counterparty IBAN, where the new file has one: the IBAN and name are
// filled in and the row opens again for the normaliser and the classifier (listUnfinished's empty key). Never a row
// the owner filed, or one a fixed cost, an income, a receipt or a purchase holds. Returns the ids reopened.
async function fillCounterparties(db: Db, rows: NewTransaction[]): Promise<number[]> {
  const withIban = new Map(rows.filter((r) => r.counterpartyIban).map((r) => [r.dedupeHash, r]));
  const out: number[] = [];
  const keys = [...withIban.keys()];
  for (let i = 0; i < keys.length; i += 500) {
    const open = await db.select({ id: transactions.id, h: transactions.dedupeHash }).from(transactions).where(and(
      inArray(transactions.dedupeHash, keys.slice(i, i + 500)), isNull(transactions.counterpartyIban), isNull(transactions.commitmentId), isNull(transactions.incomeSourceId),
      isNull(transactions.receiptId), or(isNull(transactions.categorySource), inArray(transactions.categorySource, ['rule', 'llm'])),
      sql`${transactions.id} not in (select transaction_id from purchases where transaction_id is not null)`,
    ));
    for (const o of open) {
      const r = withIban.get(o.h)!;
      await db.update(transactions).set({ counterpartyIban: r.counterpartyIban, counterpartyName: r.counterpartyName, descriptionRaw: r.descriptionRaw, merchantKey: '', categoryId: null, subcategoryId: null, categorySource: null, promptVersion: null, needsReview: 0 }).where(eq(transactions.id, o.id));
      out.push(o.id);
    }
  }
  return out;
}

async function existingHashes(db: Db, hashes: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < hashes.length; i += 500) {
    for (const r of await db.select({ h: transactions.dedupeHash }).from(transactions).where(inArray(transactions.dedupeHash, hashes.slice(i, i + 500)))) out.add(r.h);
  }
  return out;
}

// Of the new rows: how many have a category, and how many of those wait for the owner's look (the "?" chip).
async function categorisedOf(db: Db, ids: number[]): Promise<{ categorised: number; toReview: number }> {
  let categorised = 0;
  let toReview = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = await db.select({ review: transactions.needsReview }).from(transactions).where(and(inArray(transactions.id, chunk), isNotNull(transactions.categoryId)));
    categorised += rows.length;
    toReview += rows.filter((r) => r.review === 1).length;
  }
  return { categorised, toReview };
}
