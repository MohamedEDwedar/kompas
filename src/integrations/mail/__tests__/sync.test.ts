import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { upsertAccount } from '@/data/repos/import';
import { insertMailAccount, listMailAccounts, updateMailAccount, upsertSender } from '@/data/repos/mail';
import { alerts, categories, commitments, mailMessages, purchaseItems, purchases } from '@/data/schema';
import { setTaskConfig } from '@/integrations/llm/settings';
import { readSender, runMailStep, syncMail } from '../sync';
import { MailAuthError, type MailHeader, type MailMessage, type MailProvider } from '../types';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk' }));

// Phase 6c Task 6: syncMail over a fake provider and recorded LLM replies.
const NOW = new Date('2026-09-20T10:00:00Z');
const fx = (n: string) => require(`../../../../tests/fixtures/mail/${n}.json`) as { message: MailMessage };
const llm = (n: string) => require(`../../../../tests/fixtures/mail/llm/${n}.json`);
/** The bol.com order paid with iDEAL instead of Klarna: a plain pending purchase. */
const bolIdeal = () => (llm('bol-order') as object[]).map((e) => ({ ...e, payment_method: 'ideal', bnpl: null }));
const header = (m: MailMessage): MailHeader => ({ id: m.id, from: m.from, subject: m.subject, receivedAt: m.receivedAt });

function fakeProvider(messages: MailMessage[]) {
  const read: string[] = [];
  const provider: MailProvider = {
    id: 'gmail_api',
    profile: async () => ({ address: 'jan@gmail.com' }),
    listHeaders: async (_t, q) => (q.subjectKeywords ? [] : messages.map(header)),
    getMessage: async (_t, id) => { read.push(id); return messages.find((m) => m.id === id)!; },
  };
  return { provider, read };
}
/** The LLM answers each call with the next reply. */
function llmFetch(...replies: unknown[]) {
  let i = 0;
  return (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(replies[Math.min(i++, replies.length - 1)]) } }] }) })) as unknown as typeof fetch;
}

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'enablebanking', currency: 'EUR' });
  const accountId = await insertMailAccount(db, { provider: 'gmail_api', address: 'jan@gmail.com', display: 'j•••@gmail.com', status: 'connected', secretRef: 'mail.token.1', createdAt: 't' });
  for (const [p, name, hint] of [['noreply@bol.com', 'bol.com', 'purchase'], ['info@account.netflix.com', 'Netflix', 'invoice']] as const) {
    await upsertSender(db, { addressPattern: p, displayName: name, kindHint: hint, status: 'active', seeded: 1 }, 't');
  }
  const account = (await listMailAccounts(db))[0];
  return { db, account, accountId };
}
const tokenFor = async () => 'tok';

test('reads allow-listed mail only: an order becomes a pending purchase, a shipping update is only noted', async () => {
  const { db, account } = await setup();
  const bol = fx('bol-order').message;
  const shipping: MailMessage = { ...bol, id: 'ship', subject: 'Je pakket is onderweg' };
  const stranger: MailMessage = { ...bol, id: 'x', from: 'deals@elders.example' };
  const { provider, read } = fakeProvider([bol, shipping, stranger]);
  expect(await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) })).toEqual({ fetched: 3, stored: 1 });
  expect(read).toEqual([bol.id]); // no body fetched for the shipping mail or the stranger
  const [p] = await db.select().from(purchases);
  expect(p).toEqual(expect.objectContaining({ merchant: 'bol.com', totalCents: 10300, status: 'pending', orderId: '1027443188', paymentMethod: 'ideal', messageRef: `gmail_api:${account.id}:${bol.id}` }));
  expect(await db.select().from(purchaseItems)).toHaveLength(2);
  const msgs = await db.select().from(mailMessages);
  expect(msgs.map((m) => [m.messageId, m.classification, m.purchaseId])).toEqual([[bol.id, 'purchase', p.id], ['ship', 'shipping', null]]);
  expect((await listMailAccounts(db))[0].lastSync).toBe(NOW.toISOString());
  // A second run skips what it has seen.
  expect(await syncMail(db, (await listMailAccounts(db))[0], NOW, { provider, tokenFor, fetchImpl: llmFetch(llm('bol-order')) })).toEqual({ fetched: 3, stored: 0 });
});

test('an invoice from a fixed cost updates it; one failing mail is marked and the rest go on', async () => {
  const { db, account } = await setup();
  const [abo] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'abonnementen'));
  await db.insert(commitments).values({ label: 'Netflix', amountCents: 1200, cadence: 'monthly', dueDay: 6, categoryId: abo.id, confirmed: 1 });
  const bol = fx('bol-order').message;
  const netflix = fx('netflix-invoice-price-change').message;
  const { provider } = fakeProvider([bol, netflix]);
  const r = await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch({ garbage: 1 }, { garbage: 1 }, llm('netflix-invoice-price-change')) });
  expect(r.stored).toBe(0);
  expect((await db.select().from(mailMessages)).map((m) => m.classification)).toEqual(['error', 'invoice']);
  expect((await db.select().from(commitments))[0].amountCents).toBe(1399);
});

test('an expired token marks the mailbox expired and raises mail_account_expired; the step goes on', async () => {
  const { db, account } = await setup();
  const { provider } = fakeProvider([]);
  await expect(syncMail(db, account, NOW, { provider, tokenFor: async () => { throw new MailAuthError('gmail_api'); } })).rejects.toThrow(MailAuthError);
  expect((await listMailAccounts(db))[0].status).toBe('expired');
  const [a] = await db.select().from(alerts);
  expect(a).toEqual(expect.objectContaining({ kind: 'mail_account_expired', severity: 'warn' }));
  expect(JSON.parse(a.payloadJson).route).toBe('/settings/mail');
});

test('runMailStep throttles a mailbox read in the last 2 hours unless forced, and skips expired ones', async () => {
  const { db, account } = await setup();
  const { provider, read } = fakeProvider([fx('bol-order').message]);
  const deps = { provider, tokenFor, fetchImpl: llmFetch(llm('bol-order')) };
  expect((await runMailStep(db, NOW, deps)).stored).toBe(1);
  expect((await runMailStep(db, new Date(NOW.getTime() + 3600_000), deps)).stored).toBe(0);
  expect(read).toHaveLength(1);
  await db.delete(mailMessages);
  expect((await runMailStep(db, new Date(NOW.getTime() + 3600_000), { ...deps, force: true })).stored).toBe(1); // same order: one purchase still
  expect(await db.select().from(purchases)).toHaveLength(1);
  await db.delete(mailMessages);
  await updateMailAccount(db, account.id, { status: 'expired' });
  expect((await runMailStep(db, new Date(NOW.getTime() + 3600_000), { ...deps, force: true })).stored).toBe(0);
  expect(read).toHaveLength(2);
});

test('confirming a sender reads its last 90 days at once', async () => {
  const { db } = await setup();
  const id = await upsertSender(db, { addressPattern: 'no-reply@thuisbezorgd.nl', displayName: 'Thuisbezorgd', kindHint: null, status: 'active', seeded: 0 }, 't');
  const td = fx('thuisbezorgd-order').message;
  const since: string[] = [];
  const { provider } = fakeProvider([td]);
  const spy: MailProvider = { ...provider, listHeaders: async (t, q) => { since.push(q.since); return provider.listHeaders(t, q); } };
  expect(await readSender(db, id, NOW, { provider: spy, tokenFor, fetchImpl: llmFetch(llm('thuisbezorgd-order')) })).toBe(1);
  expect(since).toEqual(['2026-06-22']);
});

test('a Mollie row renamed by the mail step keeps the shop name through post-processing', async () => {
  const { db } = await setup();
  const { insertTransactions } = require('@/data/repos/import') as typeof import('@/data/repos/import');
  const { postProcessNew } = require('@/services/sync/postProcess') as typeof import('@/services/sync/postProcess');
  const { provider } = fakeProvider([fx('bol-order').message]);
  await runMailStep(db, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) });
  await db.update(purchases).set({ categoryId: null }); // no rule for the shop: the bank row is still uncategorised
  const [accountRow] = await db.select().from(require('@/data/schema').accounts);
  const { inserted } = await insertTransactions(db, [{ accountId: accountRow.id, bookingDate: '2026-09-12', amountCents: -10300, currency: 'EUR', counterpartyName: 'Mollie Payments B.V.', descriptionRaw: 'MOLLIE 1027443188 bol.com', merchantKey: 'x', source: 'enablebanking', dedupeHash: 'eb:1', needsReview: 0, createdAt: 't' }]);
  await runMailStep(db, NOW, { force: true, provider, tokenFor });
  await postProcessNew(db, inserted, { fetchImpl: llmFetch([]) });
  const [row] = await db.select().from(require('@/data/schema').transactions);
  expect(row).toEqual(expect.objectContaining({ id: inserted[0], displayName: 'bol.com', merchantKey: 'name:BOL.COM' }));
});

test('a Klarna order read from mail lands on the Klarna liability with its instalments', async () => {
  const { db, account } = await setup();
  const { listLiabilities } = require('@/data/repos/liabilities') as typeof import('@/data/repos/liabilities');
  const { provider } = fakeProvider([fx('bol-order').message]);
  await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(llm('bol-order')) });
  const [l] = await listLiabilities(db, NOW);
  expect(l).toMatchObject({ provider: 'klarna', currentBalanceCents: 10300, nextDue: { date: '2026-10-05', cents: 3433 } });
  expect((await db.select().from(purchases))[0]).toMatchObject({ status: 'matched', liabilityId: l.id });
});

test('each mailbox run is recorded for Diagnostics: stored as inserted, a failure with its error', async () => {
  const { db, account } = await setup();
  const { syncRuns } = require('@/data/schema') as typeof import('@/data/schema');
  const { provider } = fakeProvider([fx('bol-order').message]);
  await runMailStep(db, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) });
  await runMailStep(db, new Date(NOW.getTime() + 3 * 3600_000), { provider: { ...provider, listHeaders: async () => { throw new Error('gmail_api 500'); } }, tokenFor });
  const runs = await db.select().from(syncRuns);
  expect(runs.map((r) => [r.job, r.status, r.inserted, r.error])).toEqual([[`mail:${account.id}`, 'ok', 1, null], [`mail:${account.id}`, 'error', 0, 'Error: gmail_api 500']]);
});
