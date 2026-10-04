import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { listSenders } from '@/data/repos/mail';
import { setSetting } from '@/data/repos/settings';
import { merchantRules, transactions } from '@/data/schema';
import * as classifier from '@/integrations/classifier';
import { categoriseMerchants } from '@/integrations/llm/tasks/categorise';
import { discoverSenders } from '@/integrations/mail/senders';
import type { MailHeader, MailProvider } from '@/integrations/mail/types';
import { judgeEquivalence, type Wanted } from '@/services/shopping/equivalence';
import type { Quote } from '@/engine/priceTypes';
import { classifierFetch, type Sent } from '@/test-utils/classifierFetch';

// K6: when one request of a batched pass fails, the callers keep the answers that came back. A missing answer is not
// read as "no": nothing is written for it (no marker, no verdict, no rule) and it is asked again next time.
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? 'ts-key' : null) }));
afterEach(() => jest.restoreAllMocks());

const yes = (v: number): classifier.YesNoAnswer => ({ kind: 'yesno', yes: v, confidence: v });
const choice = (c: string, confidence: number): classifier.ChoiceAnswer => ({ kind: 'choice', choice: c, confidence, probabilities: {} });
/** Every classifyBatched call throws as a failed pool does, carrying `answers` for the paths it did get. */
const failAfter = (answers: Record<string, classifier.Answer>) =>
  jest.spyOn(classifier, 'classifyBatched').mockImplementation(async () => { throw Object.assign(new Error('HTTP 429'), { answers }); });

const quote = (title: string): Quote => ({ store: 'ah', title, sizeNorm: 1, unit: 'l', priceCents: 129, unitPriceCents: null, kind: 'app', sourceId: 'x', fetchedAt: '2026-10-04T00:00:00Z' });
const milk: Wanted = { name: 'Halfvolle melk', unit: 'l', sizeNorm: 1 };

test('equivalence: the answered pair keeps its verdict (saved), the other keeps the rule and is asked again', async () => {
  const { db } = makeTestDb();
  const wanted = new Map([[1, milk]]);
  const found = new Map([[1, [quote('AH Halfvolle melk'), quote('Jumbo Halfvolle melk')]]]);
  failAfter({ e0: yes(0.95) });
  const r = await judgeEquivalence(db, wanted, found);
  expect(r.get(1)![0]).toMatchObject({ verdict: 'use', yes: 0.95 });
  expect(r.get(1)![1]).toMatchObject({ verdict: 'drop', yes: null }); // the rule's verdict, not an answered "no"
  jest.restoreAllMocks();
  const sent: Sent[] = [];
  const again = await judgeEquivalence(db, wanted, found, { fetch: classifierFetch(() => ({ yes: 0.1 }), sent) });
  expect(sent.reduce((n, s) => n + Object.keys(s.questions).length, 0)).toBe(1); // only the unanswered one
  expect(again.get(1)!.map((j) => j.verdict)).toEqual(['use', 'drop']);
});

const HEADERS: MailHeader[] = [
  { id: '1', from: 'orders@hema.nl', subject: 'Bedankt voor je bestelling 4402', receivedAt: '2026-09-10T10:00:00Z' },
  { id: '2', from: 'orders@bol.nl', subject: 'Je bestelling is onderweg', receivedAt: '2026-09-12T08:00:00Z' },
];
const provider = { listHeaders: jest.fn(async () => HEADERS) } as unknown as MailProvider;

test('sender discovery: the answered sender is proposed; the unanswered one is not refused and comes back next time', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'mailTriage', true);
  failAfter({ s0: yes(0.93) });
  expect(await discoverSenders(db, provider, 'tok', 1, '2026-06-15', undefined)).toBe(1);
  expect(await listSenders(db, 'proposed')).toHaveLength(1);
  jest.restoreAllMocks();
  const n = await discoverSenders(db, provider, 'tok', 1, '2026-06-15', undefined, { classifierFetch: classifierFetch((id) => (id.endsWith('_kind') ? undefined : { yes: 0.93 }), []) });
  expect(n).toBe(1); // the other sender (the first is known now)
  expect(await listSenders(db, 'proposed')).toHaveLength(2);
});

test('categorise: the answered merchant is filed; the unanswered one gets no rule and no review flag, and is filed next run', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const m = (key: string, name: string, i: number) => ({ accountId: acc, bookingDate: '2026-09-01', amountCents: -2500, currency: 'EUR', descriptionRaw: `BEA, Betaalpas   ${name},PAS1`, merchantKey: key, displayName: name, source: 'camt' as const, dedupeHash: `h${i}`, needsReview: 0, createdAt: 't' });
  await insertTransactions(db, [m('name:KAPSALON ZUID', 'Kapsalon Zuid', 0), m('name:ALBERTO', 'Alberto', 1)]);
  failAfter({ m0: choice('verzorging', 0.92) }); // m0 is the first merchant asked
  const r = await categoriseMerchants(db, ['name:KAPSALON ZUID', 'name:ALBERTO'], {});
  expect(r).toEqual({ rulesCreated: 1, needsReview: 0, skipped: null });
  const rows = await db.select().from(transactions);
  expect(rows.filter((t) => t.categoryId != null)).toHaveLength(1);
  expect(rows.filter((t) => t.needsReview === 1)).toHaveLength(0);
  expect(await db.select().from(merchantRules)).toHaveLength(1);
  jest.restoreAllMocks();
  const again = await categoriseMerchants(db, ['name:KAPSALON ZUID', 'name:ALBERTO'], { fetchImpl: classifierFetch((id, _q, state) => (typeof state[id] === 'string' ? { choice: 'verzorging', confidence: 0.92 } : undefined), []) });
  expect(again.rulesCreated).toBeGreaterThanOrEqual(1);
  expect((await db.select().from(transactions)).every((t) => t.categoryId != null)).toBe(true);
});
