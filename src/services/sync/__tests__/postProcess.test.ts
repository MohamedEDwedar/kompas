import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { postProcessNew } from '../postProcess';
import { setTaskConfig } from '@/integrations/llm/settings';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk' }));

const row = (desc: string, cents: number, hash: string, accountId: number) => ({ accountId, bookingDate: '2026-09-12', amountCents: cents, currency: 'EUR', descriptionRaw: desc, merchantKey: '', source: 'camt' as const, dedupeHash: hash, needsReview: 0, createdAt: 't' });

test('seed rule hit → category without LLM; unknown → LLM → rule cached; low confidence → needs_review', async () => {
  const { db } = makeTestDb(); await seedTaxonomyAndRules(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ALBERT HEIJN 1633,PAS1   NR:X, 12.09.26/14:31', -6742, 'h1', acc), row('BEA, Betaalpas   BAKKERIJ VAN DIJK,PAS1   NR:X, 12.09.26/08:00', -420, 'h2', acc), row('SEPA Overboeking   Naam: J. Jansen', -2500, 'h3', acc)]);
  const bodies: any[] = [];
  const fetchImpl = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ merchant_key: 'name:BAKKERIJ VAN DIJK', display_name: 'Bakkerij Van Dijk', category: 'Coffee/Snacks', subcategory: null, confidence: 0.92 }, { merchant_key: 'name:J. JANSEN', display_name: 'J. Jansen', category: 'Other', subcategory: null, confidence: 0.5 }]) } }] }) }; }) as any;
  const r = await postProcessNew(db, inserted, { fetchImpl });
  expect(r).toMatchObject({ ruled: 1, llm: 2, review: 1 });
  const sent = JSON.stringify(bodies[0].messages);
  expect(sent).not.toMatch(/NL00ABNA/); expect(sent).toContain('name:BAKKERIJ VAN DIJK');
  // second run: the bakery is now a rule, no LLM call
  const { inserted: more } = await insertTransactions(db, [row('BEA, Betaalpas   BAKKERIJ VAN DIJK,PAS1   NR:Y, 13.09.26/08:00', -420, 'h4', acc)]);
  const r2 = await postProcessNew(db, more, { fetchImpl });
  expect(r2).toMatchObject({ ruled: 1, llm: 0 }); expect(bodies).toHaveLength(1);
});
test('LLM unreachable → rows stay uncategorised and skippedLlm is set', async () => {
  const { db } = makeTestDb(); await seedTaxonomyAndRules(db);
  await setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [row('BEA, Betaalpas   ONBEKEND,PAS1   NR:X, 12.09.26/14:31', -100, 'h9', acc)]);
  const r = await postProcessNew(db, inserted, { fetchImpl: (async () => { throw new Error('offline'); }) as any });
  expect(r.skippedLlm).toBe('network'); expect(r.llm).toBe(0);
});
