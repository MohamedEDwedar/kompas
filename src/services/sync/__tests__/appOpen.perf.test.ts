/*
 * The app-open sync (runAppSync) on an imported-statement database: N transactions over many merchants, no AI key, no bank,
 * no network (every fetch rejects). First run = the open right after an import; then steady-state opens with nothing new.
 * Prints per-step ms and SQL statements (KOMPAS_PERF_SCALE_N=500|5000|20000 picks the size; default 2000).
 */
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { setSetting } from '@/data/repos/settings';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { hrMs, loadFactor } from '@/test-utils/perfClock';

const made = makeTestDb();
let mockDb = made.db;
let raw = made.raw;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/integrations/bank/credentials', () => ({ aggregatorFromStore: async () => null }));
jest.mock('@/integrations/backup/BackupService', () => ({ maybeBackup: async () => 'skipped' }));
jest.mock('@/platform/registry', () => ({ ...jest.requireActual('@/platform/registry'), notifications: () => ({ ensurePermission: async () => false, permissionState: async () => 'denied', ensureChannels: async () => {}, cancelAllKompas: async () => {}, schedule: async () => 'x', list: async () => [], onTap: () => () => {}, }) }));
jest.mock('@/integrations/llm/narration', () => ({ narrateClosedCycle: async () => false }));
import { __setSecretStoreForTests } from '@/integrations/secrets/registry';
import { resetSyncThrottle, runAppSync } from '../appSync';

const N = Number(process.env.KOMPAS_PERF_SCALE_N ?? 2000);
const sqlLog: { q: string; at: number }[] = [];
const fetchCalls: string[] = [];
let keyOn = false;
const secretLog: number[] = []; // keystore / encrypted-file reads: native calls (Android Keystore, file + crypto), ms each on a phone
const countingStore = { get: async (k?: string) => { secretLog.push(hrMs()); return (keyOn || process.env.KOMPAS_KEY) && k === 'llm.key.typesafe' ? 'sk-test' : null; }, set: async () => {}, delete: async () => {}, put: async () => {} };
__setSecretStoreForTests(countingStore, countingStore);
const intlLog: number[] = []; // Hermes/Android pays ~0.1-1 ms per Intl formatting call: counted per step as a proxy
for (const m of ['formatToParts'] as const) {
  const o = Intl.DateTimeFormat.prototype[m] as (...a: unknown[]) => unknown;
  (Intl.DateTimeFormat.prototype as unknown as Record<string, unknown>)[m] = function (this: unknown, ...a: unknown[]) { intlLog.push(hrMs()); return o.apply(this, a); };
}

beforeAll(async () => {
  if (process.env.KOMPAS_SEED === 'perf') {
    // The five-year perf seed (demo fixture, receipts, mail, liabilities, alerts...): the orchestrator on a database with everything in it.
    const { buildPerfSeed } = require('@/data/__tests__/perfSeed') as typeof import('@/data/__tests__/perfSeed');
    const seed = await buildPerfSeed();
    mockDb = seed.db; raw = seed.raw;
    global.fetch = jest.fn((u: unknown) => { fetchCalls.push(String(u)); return Promise.reject(new Error('offline')); }) as never;
    const orig = raw.prepare.bind(raw);
    (raw as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => { sqlLog.push({ q, at: hrMs() }); return orig(q); };
    return;
  }
  await seedTaxonomy(mockDb);
  const acc = await upsertAccount(mockDb, { iban: 'NL91ABNA0417164300', provider: 'camt', currency: 'EUR' });
  let s = 7; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  await setSetting(mockDb, 'payday', 25);
  await setSetting(mockDb, 'householdType', 'single');
  const mk = (i: number, d: string, cents: number, desc: string, name: string, iban: string | null) => ({ accountId: acc, bookingDate: d, amountCents: cents, currency: 'EUR', descriptionRaw: desc, merchantKey: '', counterpartyName: name, counterpartyIban: iban, source: 'camt' as const, dedupeHash: `h${i}`, createdAt: `${d}T06:00:00.000Z` });
  const rows: ReturnType<typeof mk>[] = [];
  // 15 months: salary, rent, 8 monthly subscriptions, then card payments at many shops (the rest of N)
  for (let mo = 0; mo < 15; mo++) {
    const day = (d: number) => new Date(Date.UTC(2025, 6 + mo, d)).toISOString().slice(0, 10);
    rows.push(mk(rows.length, day(25), 320000, 'SEPA Overboeking Salaris Werkgever BV', 'Werkgever BV', 'NL20INGB0001234567'));
    rows.push(mk(rows.length, day(1), -115000, 'SEPA Incasso Huur Woningcorporatie', 'Woningcorporatie', 'NL44RABO0123456789'));
    for (let k = 0; k < 8; k++) rows.push(mk(rows.length, day(3 + k), -(999 + k * 100), `SEPA Incasso Abonnement ${k}`, `Abonnement ${k} BV`, `NL${10 + k}ABNA05550000${k}`));
  }
  while (rows.length < N) {
    const i = rows.length;
    const m = Math.floor(rnd() * Math.max(20, N / 4));
    const d = new Date(Date.UTC(2026, 9, 4) - Math.floor(rnd() * 450) * 86400_000).toISOString().slice(0, 10);
    rows.push(mk(i, d, -(100 + Math.floor(rnd() * 9000)), `BEA, Betaalpas SHOP ${m} AMSTERDAM PAS123 NR:${i}`, `SHOP ${m}`, null));
  }
  await insertTransactions(mockDb, rows);
  global.fetch = jest.fn((u: unknown) => { fetchCalls.push(String(u)); return Promise.reject(new Error('offline')); }) as never;
  const orig = raw.prepare.bind(raw);
  (raw as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => { sqlLog.push({ q, at: hrMs() }); return orig(q); };
}, 120_000);

export async function openRun() {
  resetSyncThrottle();
  sqlLog.length = 0;
  intlLog.length = 0;
  secretLog.length = 0;
  const t0 = hrMs();
  const s = await runAppSync(process.env.KOMPAS_TRIGGER === 'manual' ? 'manual' : 'open');
  const total = hrMs() - t0;
  // statements per step: a step spans the cumulative ms of the steps before it (the steps run in sequence)
  let from = t0;
  const per = s.steps.map((st) => { const from0 = from; const to = from + (st.ms ?? 0); const n = sqlLog.filter((x) => x.at >= from && x.at < to + 1).length; from = to; return { name: st.name, ms: st.ms ?? 0, stmts: n, intl: intlLog.filter((x) => x >= from0 && x < to + 1).length, secrets: secretLog.filter((x) => x >= from0 && x < to + 1).length }; });
  return { total, per, stmts: sqlLog.length, summary: s };
}

const report = (label: string, r: Awaited<ReturnType<typeof openRun>>) => console.log(`${label} N=${N} total ${r.total.toFixed(0)} ms, ${r.stmts} stmts, fetches ${fetchCalls.length}\n` + r.per.map((p) => `  ${p.name.padEnd(14)} ${String(p.ms).padStart(7)} ms ${String(p.stmts).padStart(6)} stmts ${String(p.intl).padStart(5)} intl ${String(p.secrets).padStart(4)} secrets`).join('\n'));

const printed = !!process.env.KOMPAS_PRINT;
const show = (label: string, r: Awaited<ReturnType<typeof openRun>>) => { if (printed) report(label, r); };

describe('app open, no AI key, no network', () => {
  test('first open after the import: every step runs, none fetches', async () => {
    const r = await openRun();
    show('FIRST', r);
    expect(fetchCalls).toHaveLength(0);
    expect(r.summary.steps.every((x) => x.status !== 'error')).toBe(true);
    expect(r.summary.steps.every((x) => typeof x.ms === 'number' || x.name === 'bank')).toBe(true); // per-step durations are recorded
  }, 120_000);

  test('steady-state open (nothing new): a small fixed amount of work', async () => {
    await openRun(); // settle (marker-guarded one-time work)
    const wall: number[] = [];
    let stmts = 0;
    for (let i = 0; i < 5; i++) { const r = await openRun(); wall.push(r.total); stmts = r.stmts; show('STEADY', r); expect(fetchCalls).toHaveLength(0); }
    expect(stmts).toBeLessThanOrEqual(110); // ~65 on 466 and on 20 000 rows alike: independent of the history's size
    expect(Math.min(...wall)).toBeLessThan(80 * loadFactor());
  }, 120_000);
});

describe('app open, a key is stored but the network is down', () => {
  beforeAll(async () => {
    keyOn = true;
    // rows an earlier run left open: the next opens retry them
    const acc = (raw.prepare('select id from accounts limit 1').get() as { id: number }).id;
    await insertTransactions(mockDb, Array.from({ length: 60 }, (_, i) => ({ accountId: acc, bookingDate: '2026-10-01', amountCents: -500 - i, currency: 'EUR', descriptionRaw: `BEA, Betaalpas NEWSHOP ${i} PAS123 NR:x${i}`, merchantKey: '', counterpartyName: `NEWSHOP ${i}`, source: 'camt' as const, dedupeHash: `late${i}`, createdAt: '2026-10-01T06:00:00.000Z' })));
  });

  // Every classifier consumer (categorise, recurring kinds, stores, receipts, mail) used to try for itself and wait out its own
  // timeout (10 s per attempt in config/classifier.json): offline, one open spent the sum, and every later open did again.
  test('the unreachable classifier is tried once, not once per consumer per open; a pull-to-refresh tries again', async () => {
    fetchCalls.length = 0;
    const attempts: number[] = [];
    for (let i = 0; i < 3; i++) { await openRun(); attempts.push(fetchCalls.length - attempts.reduce((a, b) => a + b, 0)); }
    if (printed) console.log('attempts per open', attempts);
    expect(attempts[0]).toBeLessThanOrEqual(3); // categorise's requests, in flight together (one timeout, not three in a row)
    expect(attempts[1]).toBe(0);
    expect(attempts[2]).toBe(0);
    fetchCalls.length = 0;
    process.env.KOMPAS_TRIGGER = 'manual';
    await openRun();
    delete process.env.KOMPAS_TRIGGER;
    expect(fetchCalls.length).toBeGreaterThan(0);
  }, 120_000);
});
