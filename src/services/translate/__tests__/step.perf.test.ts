import { makeTestDb } from '@/data/__tests__/testDb';
import { applyMigration } from '@/data/__tests__/migrateTo';
import { buildPerfSeed, clonePerfDb, NOW, type PerfSeed } from '@/data/__tests__/perfSeed';
import { setTaskConfig } from '@/integrations/model';
import { hrMs, loadFactor, timeBest } from '@/test-utils/perfClock';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';
import { switchOn } from '@/test-utils/translationOn';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { translateIncoming } from '../step';

// The step after a sync on five years of data (AGENTS.md §7): what it costs when there is nothing new, and that it never holds
// the screen for long when there is. KOMPAS_PERF_REPORT=1 prints the numbers.
type World = Pick<PerfSeed, 'raw' | 'db'>;
const calls = newCalls();
const upper = (h: string) => h.replace(/[a-z]{3,}/gi, (w) => (w === 'span' || w === 'translate' ? w : `${w}e`));
const run = (w: World) => translateIncoming(w.db, { now: NOW, lang: 'en', fetchImpl: translateFetch({ google: { translate: upper }, model: (items) => items.map((i) => ({ id: i.id, text: `${i.ORIGINAL}.` })) }, calls) });
const say = (what: string, o: object) => { if (process.env.KOMPAS_PERF_REPORT) console.log(what, JSON.stringify(o)); };
/** The statements of one run, as SQL. */
async function statements(w: World): Promise<string[]> {
  const spy = jest.spyOn(w.raw, 'prepare');
  await run(w);
  const out = spy.mock.calls.map(([q]) => q);
  spy.mockRestore();
  return out;
}
/** Runs until everything of the last 35 days is translated. */
async function settled(w: World): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const before = calls.google.length + calls.model.length;
    await run(w);
    if (calls.google.length + calls.model.length === before) return;
  }
  throw new Error('the step never comes to an end');
}

/** A test worked with the key; whether there is one, the keystore says. */
const works = async (w: World): Promise<World> => { w.raw.prepare("insert into settings (key, value, updated_at) values ('translate.keyState', '\"works\"', 't') on conflict do nothing").run(); await switchOn(w.db, 'google'); return w; };

let seed: PerfSeed;
beforeAll(async () => {
  seed = await buildPerfSeed();
  // Transfers with a free text, some with the same words, and an owner whose lines have no products (no model is set up).
  const row = seed.raw.prepare(`insert into transactions (account_id, booking_date, amount_cents, description_raw, counterparty_name, counterparty_iban, merchant_key, source, dedupe_hash, created_at) values (1, ?, -1000, ?, ?, 'NL44RABO0123456789', 'iban:NL44RABO0123456789', 'camt', ?, 't')`);
  seed.raw.transaction(() => { for (let i = 0; i < 120; i++) row.run(`2026-09-${String(1 + (i % 28)).padStart(2, '0')}`, `SEPA Overboeking · Omschrijving: Contributie ${['januari', 'februari', 'oktober'][i % 3]} lidnummer ${1000 + i}`, i % 4 ? 'Vereniging Zuid' : 'Kees Voorbeeld', `t${i}`); })();
  seed.raw.prepare("update receipt_items set product_id = null where receipt_id in (select id from receipts where purchased_at >= '2026-08-24')").run();
}, 120_000);
beforeEach(() => { mockKeys.clear(); });

test('with the switch off: one statement', async () => {
  expect(await statements(clonePerfDb(seed.raw))).toHaveLength(1);
});
test('with a key and nothing in the database: at most 8 statements', async () => {
  mockKeys.set('google-translate', 'G-KEY');
  const n = (await statements(await works(makeTestDb()))).length;
  say('empty database', { statements: n });
  expect(n).toBeLessThanOrEqual(8);
});
test('five years of data, a model, nothing new: at most 18 statements and 20 ms, no request, and no scan', async () => {
  mockKeys.set('google-translate', 'G-KEY').set('deepseek', 'M-KEY');
  const w = clonePerfDb(seed.raw);
  await setTaskConfig(w.db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  await works(w);
  await settled(w);
  const asked = calls.google.length + calls.model.length;
  const all = await statements(w);
  const { cost, load } = await timeBest(() => run(w));
  say('nothing new', { statements: all.length, ms: Number(cost.toFixed(1)) });
  expect(calls.google.length + calls.model.length).toBe(asked);
  expect(all.length).toBeLessThanOrEqual(18);
  expect(cost).toBeLessThan(20 * load);
  const plans = [...new Set(all)].map((q) => (w.raw.prepare(`explain query plan ${q.replace(/\?/g, '1')}`).all() as { detail: string }[]).map((r) => r.detail).join('; '));
  expect(plans.filter((p) => /SCAN (?:transactions|receipts|receipt_items|tasks|text_translations)\b/.test(p))).toEqual([]);
}, 120_000);
test('a first run with much to do gives the screen its turn: never more than 60 ms in one piece', async () => {
  mockKeys.set('google-translate', 'G-KEY');
  const w = clonePerfDb(seed.raw);
  await works(w);
  await run(await works(clonePerfDb(seed.raw))); // the code is warm
  let longest = 0;
  let last = hrMs();
  let running = true;
  const tick = () => { const at = hrMs(); longest = Math.max(longest, at - last); last = at; if (running) setImmediate(tick); };
  setImmediate(tick);
  const t0 = hrMs();
  await run(w);
  const total = hrMs() - t0;
  running = false;
  say('first run', { ms: Math.round(total), longest: Math.round(longest) });
  expect(longest).toBeLessThan(60 * loadFactor());
}, 120_000);
test('the update on 20 000 transactions: the column, the table and their indexes in under 100 ms, before the first screen', () => {
  const { raw } = clonePerfDb(seed.raw);
  raw.exec('drop index transactions_text_source_idx; alter table transactions drop column text_source; drop table text_translations;');
  const t0 = hrMs();
  applyMigration(raw, 47);
  const ms = hrMs() - t0;
  say('migration 0047', { transactions: (raw.prepare('select count(*) n from transactions').get() as { n: number }).n, ms: Math.round(ms) });
  expect(ms).toBeLessThan(100 * loadFactor());
});
