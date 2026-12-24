import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount } from '@/data/repos/import';
import { insertMailAccount, insertMessage, listMailAccounts, markProcessed, listSenders, setSenderStatus, updateMailAccount, upsertSender } from '@/data/repos/mail';
import { getSetting, setSetting } from '@/data/repos/settings';
import * as taskRepo from '@/data/repos/tasks';
import { deleteTask, editTask, insertTask } from '@/data/repos/tasks';
import { alerts, categories, commitments, liabilityPurchases, mailMessages, purchases, receiptItems, receipts, tasks } from '@/data/schema';
import { MAIL_CLASSIFY_PROMPT } from '@/integrations/llm/prompts/mailClassify';
import { setTaskConfig } from '@/integrations/model';
import { fakeClassifierFetch, type FakeAnswer, type FakeFailure } from '@/integrations/classifier/testing';
import { retryMailErrors } from '@/services/sync/steps/repairs';
import { readSender, runMailStep, syncMail } from '../sync';
import { matchesSender } from '../senders';
import { answerTaskCheck } from '@/hooks/useTasks';
import { MailAuthError, MailHttpError, MailRateLimited, type MailHeader, type MailMessage, type MailProvider, type MailQuery } from '../types';
// The TypeSafe key can be taken away mid-test (mail triage, Review Focus 4); every other key is always there.
const mockKeys = { typesafe: 'ts-test-key-1234' as string | null };
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKeys.typesafe : 'sk') }));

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
  await seedTaxonomy(db);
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

test('reads allow-listed mail only: an order becomes a receipt, a shipping update is only noted', async () => {
  const { db, account } = await setup();
  const bol = fx('bol-order').message;
  const shipping: MailMessage = { ...bol, id: 'ship', subject: 'Je pakket is onderweg' };
  const stranger: MailMessage = { ...bol, id: 'x', from: 'deals@elders.example' };
  const { provider, read } = fakeProvider([bol, shipping, stranger]);
  expect(await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) })).toEqual({ fetched: 3, stored: 1, tasks: 0 });
  expect(read).toEqual([bol.id]); // no body fetched for the shipping mail or the stranger
  const [p] = await db.select().from(receipts);
  expect(p).toEqual(expect.objectContaining({ source: 'mail', merchant: 'bol.com', totalCents: 10300, status: 'confirmed', transactionId: null, orderId: '1027443188', paymentMethod: 'ideal', messageRef: `gmail_api:${account.id}:${bol.id}` }));
  expect(await db.select().from(purchases)).toHaveLength(0); // no purchase and no placeholder row
  expect(await db.select().from(receiptItems)).toHaveLength(2);
  const msgs = await db.select().from(mailMessages);
  expect(msgs.map((m) => [m.messageId, m.classification, m.purchaseId])).toEqual([[bol.id, 'purchase', p.id], ['ship', 'shipping', null]]);
  expect((await listMailAccounts(db))[0].lastSync).toBe(NOW.toISOString());
  // A second run skips what it has seen.
  expect(await syncMail(db, (await listMailAccounts(db))[0], NOW, { provider, tokenFor, fetchImpl: llmFetch(llm('bol-order')) })).toEqual({ fetched: 3, stored: 0, tasks: 0 });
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
  // The mail's own time goes along: mail is listed newest first, and an older invoice must not undo this one.
  const [c] = await db.select().from(commitments);
  expect(await getSetting(db, `invoice.newest:${c.id}`)).toBe(netflix.receivedAt);
});

describe('a transient failure is not a broken mail', () => {
  const down = (async () => { throw new Error('Network request failed'); }) as unknown as typeof fetch;
  const rows = async (db: any) => (await db.select().from(mailMessages)).map((m: any) => [m.messageId, m.classification, m.processedAt !== null]);
  test('a network failure leaves the mails unread, stops the payment path for the run, and the next run stores the purchase', async () => {
    const { db, account } = await setup();
    const bol = fx('bol-order').message;
    const bol2: MailMessage = { ...bol, id: 'bol2' };
    const { provider } = fakeProvider([bol, bol2]);
    let calls = 0;
    const counting = (async (...a: unknown[]) => { calls++; return (down as any)(...a); }) as unknown as typeof fetch;
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: counting });
    expect(calls).toBe(1);
    expect(await rows(db)).toEqual([[bol.id, null, false], ['bol2', null, false]]);
    expect((await listMailAccounts(db))[0].lastSync).toBeNull();
    const r = await syncMail(db, (await listMailAccounts(db))[0], NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) });
    expect(r.stored).toBe(2);
    expect((await rows(db)).every((m: any) => m[2])).toBe(true);
  });
  test('a failed body fetch also waits', async () => {
    const { db, account } = await setup();
    const bol = fx('bol-order').message;
    const provider = { ...fakeProvider([bol]).provider, getMessage: async () => { throw new TypeError('Network request failed'); } };
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) });
    expect(await rows(db)).toEqual([[bol.id, null, false]]);
  });
  test('a 404 or auth failure on one body marks that mail as an error and the next mail is still read', async () => {
    for (const err of [new MailHttpError('gmail_api', 404)]) {
      const { db, account } = await setup();
      const bol = fx('bol-order').message;
      const gone: MailMessage = { ...bol, id: 'gone', receivedAt: '2026-09-20T09:00:00Z' };
      const base = fakeProvider([gone, bol]).provider;
      const provider = { ...base, getMessage: async (t: string, id: string) => { if (id === 'gone') throw err; return base.getMessage(t, id); } };
      const r = await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) });
      expect(r.stored).toBe(1);
      expect(await rows(db)).toEqual([['gone', 'error', true], [bol.id, 'purchase', true]]);
    }
  });
  test('a body that throws MailAuthError leaves the mail unread and expires the account like a listing failure', async () => {
    const { db, account } = await setup();
    const bol = fx('bol-order').message;
    const provider = { ...fakeProvider([bol]).provider, getMessage: async () => { throw new MailAuthError('gmail_api'); } };
    await expect(syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) })).rejects.toThrow(MailAuthError);
    expect(await rows(db)).toEqual([[bol.id, null, false]]);
    expect((await listMailAccounts(db))[0].status).toBe('expired');
    expect(await db.select().from(alerts)).toHaveLength(1);
  });
  test('a 503 or 429 body fetch waits like a network failure', async () => {
    for (const err of [new MailHttpError('gmail_api', 503), new MailHttpError('gmail_api', 429), new MailRateLimited('gmail_api'), new TypeError('Network request failed')]) {
      const { db, account } = await setup();
      const bol = fx('bol-order').message;
      const provider = { ...fakeProvider([bol]).provider, getMessage: async () => { throw err; } };
      await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) });
      expect(await rows(db)).toEqual([[bol.id, null, false]]);
    }
  });
  test('an invalid-output answer still marks the mail as an error', async () => {
    const { db, account } = await setup();
    const bol = fx('bol-order').message;
    await syncMail(db, account, NOW, { provider: fakeProvider([bol]).provider, tokenFor, fetchImpl: llmFetch({ garbage: 1 }) });
    expect(await rows(db)).toEqual([[bol.id, 'error', true]]);
  });
});

test('the one-time repair also rewinds last_sync, so the next run lists the stuck mail and stores its purchase', async () => {
  const { db, account } = await setup();
  const bol = fx('bol-order').message;
  const old = { ...bol, receivedAt: '2026-07-22T09:00:00Z' };
  const msgId = await insertMessage(db, { mailAccountId: account.id, messageId: old.id, sender: old.from, subject: old.subject, receivedAt: old.receivedAt });
  await markProcessed(db, msgId, 'error', null, '2026-07-22T10:00:00Z');
  await updateMailAccount(db, account.id, { lastSync: NOW.toISOString() });
  await retryMailErrors(db);
  const sinces: (string | undefined)[] = [];
  const { provider } = fakeProvider([old]);
  const spy: MailProvider = { ...provider, listHeaders: async (t, q) => { sinces.push(q.since); return provider.listHeaders(t, q); } };
  const r = await syncMail(db, (await listMailAccounts(db))[0], NOW, { provider: spy, tokenFor, fetchImpl: llmFetch(bolIdeal()) });
  expect(sinces[0]! <= '2026-07-22').toBe(true);
  expect(r.stored).toBe(1);
  await retryMailErrors(db); // once: the marker is set
  expect((await listMailAccounts(db))[0].lastSync).toBe(NOW.toISOString());
});

describe('no AI model set', () => {
  test('mails wait: nothing is fetched or marked processed, last_sync stays, and a later sync with a model reads them', async () => {
    const { db, account } = await setup();
    await setSetting(db, 'ai.default', null);
    const bol = fx('bol-order').message;
    const netflix = fx('netflix-invoice-price-change').message;
    const { provider, read } = fakeProvider([bol, netflix]);
    await syncMail(db, account, NOW, { provider, tokenFor });
    expect(read).toEqual([]);
    expect((await db.select().from(mailMessages)).filter((m) => m.processedAt !== null)).toEqual([]);
    expect((await listMailAccounts(db))[0].lastSync).toBeNull();
    await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
    const r = await syncMail(db, (await listMailAccounts(db))[0], NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal(), llm('netflix-invoice-price-change')) });
    expect(r.stored).toBe(1);
    expect((await db.select().from(mailMessages)).every((m) => m.processedAt !== null)).toBe(true);
  });

  test('a key that goes missing mid-run stops the mailbox after one message: not marked, last_sync kept', async () => {
    const { db, account } = await setup();
    await setTaskConfig(db, 'default', { providerId: 'typesafe', baseUrl: 'https://x/v1', model: 'm' });
    mockKeys.typesafe = null;
    try {
      const { provider, read } = fakeProvider([fx('bol-order').message, fx('netflix-invoice-price-change').message]);
      await syncMail(db, account, NOW, { provider, tokenFor });
      expect(read).toHaveLength(1);
      expect((await db.select().from(mailMessages)).filter((m) => m.processedAt !== null)).toEqual([]);
      expect((await listMailAccounts(db))[0].lastSync).toBeNull();
    } finally {
      mockKeys.typesafe = 'ts-test-key-1234';
    }
  });
});

test('an expired token marks the mailbox expired and raises mail_account_expired; the step goes on', async () => {
  const { db, account } = await setup();
  const { provider } = fakeProvider([]);
  await expect(syncMail(db, account, NOW, { provider, tokenFor: async () => { throw new MailAuthError('gmail_api'); } })).rejects.toThrow(MailAuthError);
  expect((await listMailAccounts(db))[0].status).toBe('expired');
  const [a] = await db.select().from(alerts);
  expect(a).toEqual(expect.objectContaining({ kind: 'mail_account_expired', severity: 'warn' }));
  expect(JSON.parse(a.payloadJson).route).toBe('/settings/sources/email');
});

test('runMailStep throttles a mailbox read in the last 2 hours unless forced, and skips expired ones', async () => {
  const { db, account } = await setup();
  const { provider, read } = fakeProvider([fx('bol-order').message]);
  const deps = { provider, tokenFor, fetchImpl: llmFetch(llm('bol-order')) };
  expect((await runMailStep(db, NOW, deps)).stored).toBe(1);
  expect((await runMailStep(db, new Date(NOW.getTime() + 3600_000), deps)).stored).toBe(0);
  expect(read).toHaveLength(1);
  await db.delete(mailMessages);
  expect((await runMailStep(db, new Date(NOW.getTime() + 3600_000), { ...deps, force: true })).stored).toBe(1); // same order: one receipt still
  expect(await db.select().from(receipts)).toHaveLength(1);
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
  expect((await db.select().from(liabilityPurchases))[0]).toMatchObject({ liabilityId: l.id, receiptId: (await db.select().from(receipts))[0].id, amountCents: 10300 });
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


// ─── Mail triage (spec §4, §6; T6 rulings): with the check on and a key, all new mail goes past the classifier ───

/**
 * The mailbox as the providers answer it: a `from` query lists the allowed senders' mail (every tab), an
 * `allMail` query the Primary / Focused mail (not the ids in `bulkTab`, at most `max`), discovery nothing. Records each query.
 */
function mailbox(messages: MailMessage[], bulkTab: string[] = []) {
  const read: string[] = [];
  const queries: MailQuery[] = [];
  const skipped: { allMail: boolean; ids: string[] }[] = []; // what the caller said it already has, per listing
  const provider: MailProvider = {
    id: 'gmail_api',
    profile: async () => ({ address: 'jan@gmail.com' }),
    listHeaders: async (_t, { skip, ...q }) => {
      queries.push(q);
      if (q.subjectKeywords) return [];
      const listed = q.allMail ? messages.filter((m) => !bulkTab.includes(m.id)).slice(0, q.max ?? 500) : messages.filter((m) => q.from?.some((p) => matchesSender(p, m.from)));
      const known = skip ? await skip(listed.map((m) => m.id)) : new Set<string>();
      skipped.push({ allMail: !!q.allMail, ids: [...known].sort() });
      return listed.filter((m) => !known.has(m.id)).map(header);
    },
    getMessage: async (_t, id) => { read.push(id); return messages.find((m) => m.id === id)!; },
  };
  return { provider, read, queries, skipped };
}

const mail = (id: string, from: string, subject: string, text = '', more: Partial<MailMessage> = {}): MailMessage =>
  ({ id, from, subject, receivedAt: '2026-09-19T08:00:00Z', text, html: null, attachments: [], ...more });

const choice = (c: string, confidence: number): FakeAnswer => ({ choice: c, confidence });
interface Verdict { payment?: [string, number]; appointment?: [string, number]; action?: number; urgency?: number; bulk?: number; change?: [string, number] }
const verdict = (v: Verdict): Record<string, FakeAnswer> => ({
  payment: choice(...(v.payment ?? ['none', 0.95])),
  appointment: choice(...(v.appointment ?? ['none', 0.95])),
  needs_action: { yes: v.action ?? 0.05 },
  urgency: { score: v.urgency ?? 0, confidence: 0.8 },
  is_bulk: { yes: v.bulk ?? 0.05 },
  change: choice(...(v.change ?? ['other', 0.9])), // only read when asked (a change mail without a model)
});
/** The classifier's HTTP failures as the tests name them: refused key, rate limit (retry-after 0), a 5xx outage. */
const FAILURE: Record<number, FakeFailure> = { 401: 'auth', 422: 'invalid', 429: 'rateLimited', 500: 'unavailable', 502: 'unavailable', 503: 'unavailable' };
/** The classifier answers each mail by its subject: a verdict, or a failure by HTTP status. Keeps the states it was sent. */
function jev(bySubject: Record<string, Verdict | number> = {}) {
  const states: { mail: { from: string; subject: string; received: string; text: string }; today: string }[] = [];
  const asked: string[][] = [];
  const f = fakeClassifierFetch(({ state, questions }) => {
    states.push(state);
    asked.push(Object.keys(questions));
    const v = bySubject[state.mail.subject] ?? {};
    return typeof v === 'number' ? { fail: FAILURE[v], retryAfterS: 0 } : verdict(v);
  });
  return { f, states, asked };
}
/** The owner's model: answers in turn and keeps each call's system prompt. */
function model(...replies: unknown[]) {
  const systems: string[] = [];
  const f = (async (_u: string, init: { body: string }) => {
    systems.push(JSON.parse(init.body).messages[0].content);
    const r = replies[Math.min(systems.length - 1, replies.length - 1)];
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(r) } }] }) };
  }) as unknown as typeof fetch;
  return { f, systems };
}
const TASK = { title: 'Tandarts controle', summary: 'Controle woensdag 23 september om 14:30.', startsAt: '2026-09-23T14:30', endsAt: null, dueAt: null, place: 'Tandartspraktijk Zuid', action: null, cancelled: false };

async function setupTriage() {
  const s = await setup();
  await setSetting(s.db, 'mailTriage', true);
  return s;
}
afterEach(() => { mockKeys.typesafe = 'ts-test-key-1234'; });
const fresh = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await listMailAccounts(db))[0];
const rows = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await db.select().from(mailMessages)).map((m) => ({ id: m.messageId, triaged: m.triagedAt !== null, tries: m.triageTries }));

describe('mail triage', () => {
  test('no extraction model, triage on: the triaged mail still gets its task, its payment part stays unprocessed and last_sync is kept', async () => {
    const { db, account } = await setupTriage();
    await setSetting(db, 'ai.default', null);
    const m = fx('bol-order').message;
    const { provider } = mailbox([m]);
    const j = jev({ [m.subject]: { appointment: ['new', 0.9], action: 0.3, urgency: 1 } });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f })).tasks).toBe(1);
    expect(await db.select().from(tasks)).toHaveLength(1);
    expect((await db.select().from(mailMessages)).filter((r) => r.processedAt !== null)).toEqual([]);
    expect((await listMailAccounts(db))[0].lastSync).toBeNull();
  });

  test('switch off: the same listing as before (no allMail) and no Jev call, even with a key', async () => {
    const { db, account } = await setup();
    const { provider, queries } = mailbox([fx('bol-order').message, mail('appt', 'afspraken@tandarts-zuid.nl', 'Uw afspraak')]);
    const j = jev();
    expect(await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()), triageFetch: j.f })).toEqual({ fetched: 1, stored: 1, tasks: 0 });
    expect(queries[0]).toEqual({ since: '2026-06-22', from: ['noreply@bol.com', 'info@account.netflix.com'] });
    expect(queries.some((q) => 'allMail' in q)).toBe(false);
    expect(j.states).toHaveLength(0);
  });

  test("an unknown sender's appointment mail (HTML only) becomes one task with the extracted fields", async () => {
    const { db } = await setupTriage();
    const m = mail('appt', 'Afspraken@Tandarts-Zuid.nl', 'Uw afspraak op woensdag', '', { html: '<p>Uw controle is <b>woensdag 23 september</b> om 14:30.</p>' });
    const { provider, queries } = mailbox([m]);
    const j = jev({ 'Uw afspraak op woensdag': { appointment: ['new', 0.9], action: 0.3, urgency: 1 } });
    const onTask = jest.fn(async () => undefined);
    const r = await runMailStep(db, NOW, { provider, tokenFor, fetchImpl: model(TASK).f, triageFetch: j.f, onTask });
    expect(r).toMatchObject({ stored: 0, tasks: 1 });
    expect(queries).toContainEqual({ since: '2026-09-06', allMail: true, max: 1000 }); // never further back than 14 days
    expect(j.states[0]).toEqual({ mail: { from: 'tandarts-zuid.nl', subject: 'Uw afspraak op woensdag', received: '2026-09-19', text: 'Uw controle is woensdag 23 september om 14:30.' }, today: '2026-09-20' });
    const [msg] = await db.select().from(mailMessages);
    const all = await db.select().from(tasks);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      source: 'mail', mailMessageId: msg.id, kind: 'appointment', title: 'Tandarts controle', summary: TASK.summary, sender: 'afspraken@tandarts-zuid.nl',
      startsAt: '2026-09-23T14:30', endsAt: null, dueAt: null, place: 'Tandartspraktijk Zuid', urgency: 1, confidence: 0.9, needsCheck: 0, change: null, status: 'open', createdAt: NOW.toISOString(),
    });
    expect(msg).toMatchObject({ triagedAt: NOW.toISOString(), triageTries: 0, classification: null, purchaseId: null });
    expect(onTask).toHaveBeenCalledWith(db, all[0].id, NOW);
    expect(await listSenders(db, 'proposed')).toEqual([]);
  });

  test('an action to check whose extraction fails is still a task, titled by the subject and flagged "Klopt dit?"', async () => {
    const { db, account } = await setupTriage();
    const subject = 'Laatste herinnering: stuur uw meterstanden vandaag nog aan ons door';
    const { provider } = mailbox([mail('act', 'service@netbeheer.nl', subject, 'Geef de standen door.')]);
    const j = jev({ [subject]: { action: 0.6, urgency: 3 } });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ garbage: 1 }).f, triageFetch: j.f })).tasks).toBe(1);
    expect((await db.select().from(tasks))[0]).toMatchObject({ kind: 'action', title: 'Laatste herinnering: stuur uw meterstanden vandaag nog aan', summary: null, urgency: 3, confidence: 0.6, needsCheck: 1 });
  });

  test('no subject and no extraction: the title is stored empty (the screen shows "Mail van <naam>" in the owner\'s language)', async () => {
    const { db, account } = await setupTriage();
    const { provider } = mailbox([mail('blank', 'agenda@kapper.nl', '', 'Tot morgen om 10:00.')]);
    const j = jev({ '': { appointment: ['new', 0.9] } });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ garbage: 1 }).f, triageFetch: j.f })).tasks).toBe(1);
    expect((await db.select().from(tasks))[0]).toMatchObject({ title: '', sender: 'agenda@kapper.nl', kind: 'appointment' });
  });

  test("an unknown sender's bill at 0.9 is proposed, not read; below 0.8 nothing; confirming it reads that mail", async () => {
    const { db, account } = await setupTriage();
    const bol = fx('bol-order').message;
    const order = { ...bol, id: 'nw', from: 'orders@nieuwewinkel.nl', receivedAt: '2026-09-12T08:00:00Z' };
    const unsure = mail('low', 'info@twijfel.nl', 'Uw overzicht', 'Zie bijlage.');
    const { provider, read } = mailbox([order, unsure]);
    const j = jev({ [order.subject]: { payment: ['purchase', 0.9] }, 'Uw overzicht': { payment: ['invoice', 0.7] } });
    const m = model();
    expect(await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: m.f, triageFetch: j.f })).toEqual({ fetched: 2, stored: 0, tasks: 0 });
    expect(m.systems).toHaveLength(0); // no classification or extraction for a sender the owner has not approved
    expect(await db.select().from(purchases)).toHaveLength(0);
    const proposed = await listSenders(db, 'proposed');
    expect(proposed.map((p) => [p.addressPattern, p.displayName, p.sampleSubject, p.sampleDate, p.mailAccountId])).toEqual([['orders@nieuwewinkel.nl', 'Nieuwewinkel', order.subject, '2026-09-12', account.id]]);
    expect((await db.select().from(mailMessages)).map((r) => [r.classification, r.processedAt, r.triagedAt])).toEqual([[null, null, NOW.toISOString()], [null, null, NOW.toISOString()]]);
    // "Toevoegen": the stored row does not hide the order from the sender's first read.
    await setSenderStatus(db, proposed[0].id, 'active');
    expect(await readSender(db, proposed[0].id, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()) })).toBe(1);
    expect(read).toEqual(['nw', 'low', 'nw']);
    expect((await db.select().from(mailMessages))[0]).toMatchObject({ classification: 'purchase' });
  });

  test("an approved sender's bill: Jev's class replaces the model's classification (rules would still go first)", async () => {
    const { db, account } = await setupTriage();
    const nf = { ...fx('netflix-invoice-price-change').message, subject: 'Je lidmaatschap wordt duurder', receivedAt: '2026-09-19T04:00:00Z' };
    const { provider } = mailbox([nf]);
    const j = jev({ [nf.subject]: { payment: ['invoice', 0.9] } });
    const m = model(llm('netflix-invoice-price-change'));
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: m.f, triageFetch: j.f });
    expect(j.states).toHaveLength(1);
    expect(m.systems).toHaveLength(1); // the extraction only
    expect(m.systems[0]).not.toBe(MAIL_CLASSIFY_PROMPT.system);
    expect((await db.select().from(mailMessages))[0]).toMatchObject({ classification: 'invoice', triagedAt: NOW.toISOString() });
  });

  test.each([
    ['a payment answer under 0.50', { payment: ['invoice', 0.4] } as Verdict],
    ['Jev failing (500)', 500],
  ])("an approved sender's mail with %s falls back to the model classifier", async (_n, verdict) => {
    const { db, account } = await setupTriage();
    const nf = { ...fx('netflix-invoice-price-change').message, subject: 'Je lidmaatschap wordt duurder', receivedAt: '2026-09-19T04:00:00Z' };
    const { provider } = mailbox([nf]);
    const m = model({ class: 'invoice' }, llm('netflix-invoice-price-change'));
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: m.f, triageFetch: jev({ [nf.subject]: verdict }).f });
    expect(m.systems[0]).toBe(MAIL_CLASSIFY_PROMPT.system);
    expect((await db.select().from(mailMessages))[0].classification).toBe('invoice');
  });

  test('marketing subjects and bulk tabs are dropped before any call; an approved order in a bulk tab still becomes a purchase', async () => {
    const { db, account } = await setupTriage();
    const bol = { ...fx('bol-order').message, receivedAt: '2026-09-12T08:00:00Z' };
    const news = mail('news', 'hallo@winkel.nl', 'Nieuwsbrief: de beste aanbiedingen', 'x');
    const { provider, read } = mailbox([bol, news], ['bol-order']);
    const j = jev();
    expect(await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()), triageFetch: j.f })).toMatchObject({ stored: 1 });
    // No triage call; the approved order's payment-method check (M3, state without `today`) is not triage.
    expect(j.states.filter((s) => 'today' in s)).toHaveLength(0);
    expect(read).toEqual(['bol-order']);
    expect(await rows(db)).toEqual([{ id: 'bol-order', triaged: true, tries: 0 }, { id: 'news', triaged: true, tries: 0 }]);
  });

  test('a mail without a text body (an invite with only an .ics) is triaged on sender and subject', async () => {
    const { db, account } = await setupTriage();
    const { provider } = mailbox([mail('ics', 'agenda@kapper.nl', 'Uitnodiging: knippen do 1 okt 10:00', '')]);
    const j = jev();
    expect(await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f })).toEqual({ fetched: 1, stored: 0, tasks: 0 });
    expect(j.states[0].mail.text).toBe('');
    expect(await rows(db)).toEqual([{ id: 'ics', triaged: true, tries: 0 }]);
  });

  test('newsletter-like mail (is_bulk ≥ 0.80) makes no task; its payment answer still proposes the sender', async () => {
    const { db, account } = await setupTriage();
    const { provider } = mailbox([mail('a', 'events@zaal.nl', 'Kom naar ons open huis', 'x'), mail('b', 'bill@abonnement.nl', 'Je nota', 'x')]);
    const j = jev({ 'Kom naar ons open huis': { appointment: ['new', 0.9], bulk: 0.85 }, 'Je nota': { payment: ['invoice', 0.9], bulk: 0.9 } });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f })).tasks).toBe(0);
    expect(await db.select().from(tasks)).toHaveLength(0);
    expect((await listSenders(db, 'proposed')).map((p) => p.addressPattern)).toEqual(['bill@abonnement.nl']);
  });

  test('Jev 500: not triaged, one try; the next syncs retry until 3 tries; one failing mail never stops the rest', async () => {
    const { db, account } = await setupTriage();
    const { provider } = mailbox([mail('bad', 'a@x.nl', 'Kapot', 'x'), mail('ok', 'b@y.nl', 'Heel', 'y')]);
    const j = jev({ Kapot: 500 });
    await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f });
    expect(await rows(db)).toEqual([{ id: 'bad', triaged: false, tries: 1 }, { id: 'ok', triaged: true, tries: 0 }]);
    expect(j.states).toHaveLength(2);
    for (const [tries, calls] of [[2, 3], [3, 4], [3, 4]]) {
      await syncMail(db, await fresh(db), NOW, { provider, tokenFor, triageFetch: j.f });
      expect((await rows(db))[0]).toEqual({ id: 'bad', triaged: false, tries });
      expect(j.states).toHaveLength(calls);
    }
  });

  // Review A2: a Jev outage (timeouts, network errors, 5xx) must not cost every pending mail a try, nor stall the sync.
  test('3 consecutive Jev failures stop triage for this sync; the mails not tried keep their tries; a success resets the count', async () => {
    const { db, account } = await setupTriage();
    const five = ['Een', 'Twee', 'Drie', 'Vier', 'Vijf'].map((s, i) => mail(`m${i}`, `x${i}@y${i}.nl`, s, 'x'));
    const { provider } = mailbox(five);
    const down = jev({ Een: 500, Twee: 503, Drie: 502, Vier: 500, Vijf: 500 });
    await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: down.f });
    expect(down.states.map((s) => s.mail.subject)).toEqual(['Een', 'Twee', 'Drie']);
    expect((await rows(db)).map((r) => [r.id, r.triaged, r.tries])).toEqual([['m0', false, 1], ['m1', false, 1], ['m2', false, 1], ['m3', false, 0], ['m4', false, 0]]);
    // Next sync: a success between failures resets the count, so all five are tried.
    const flaky = jev({ Een: 500, Twee: 500, Vier: 500, Vijf: 500 });
    await syncMail(db, await fresh(db), NOW, { provider, tokenFor, triageFetch: flaky.f });
    expect(flaky.states).toHaveLength(5);
    expect((await rows(db)).map((r) => [r.id, r.triaged, r.tries])).toEqual([['m0', false, 2], ['m1', false, 2], ['m2', true, 1], ['m3', false, 1], ['m4', false, 1]]);
  });

  test('the triage pass has a time budget (triageBudgetMs); mail left when it runs out waits for the next sync without a try', async () => {
    const { db, account } = await setupTriage();
    const five = ['Een', 'Twee', 'Drie', 'Vier', 'Vijf'].map((s, i) => mail(`m${i}`, `x${i}@y${i}.nl`, s, 'x'));
    const { provider, read } = mailbox(five);
    let t = 1_000_000;
    const clock = () => t;
    const slow = jev();
    const f = (async (u: string, init: { body: string }) => { t += 8000; return slow.f(u, init as RequestInit); }) as unknown as typeof fetch; // each call takes 8 s
    const r = await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: f, clock });
    expect(slow.states).toHaveLength(3); // started at 0, 8 and 16 s; at 24 s the 20 s budget is spent
    expect(read).toHaveLength(3);
    expect(r.fetched).toBe(5);
    expect((await rows(db)).map((x) => [x.id, x.triaged, x.tries])).toEqual([['m0', true, 0], ['m1', true, 0], ['m2', true, 0], ['m3', false, 0], ['m4', false, 0]]);
    await syncMail(db, await fresh(db), NOW, { provider, tokenFor, triageFetch: f, clock });
    expect(slow.states).toHaveLength(5);
    expect((await rows(db)).every((x) => x.triaged)).toBe(true);
  });

  test('401: the key is refused (Settings → AI shows it), no more calls this sync, and the next sync is back to today\'s', async () => {
    const { db, account } = await setupTriage();
    const { provider, queries } = mailbox([mail('a', 'a@x.nl', 'Een', 'x'), mail('b', 'b@y.nl', 'Twee', 'y')]);
    const j = jev({ Een: 401, Twee: 401 });
    await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f });
    expect(j.states).toHaveLength(1);
    expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
    expect(await rows(db)).toEqual([{ id: 'a', triaged: false, tries: 0 }, { id: 'b', triaged: false, tries: 0 }]);
    queries.length = 0;
    await syncMail(db, await fresh(db), NOW, { provider, tokenFor, triageFetch: j.f });
    expect(j.states).toHaveLength(1);
    expect(queries.some((q) => q.allMail)).toBe(false);
  });

  test('429: triage stops for this sync (also for the next mailbox); the rest waits and goes next time', async () => {
    const { db, account } = await setupTriage();
    const second = await insertMailAccount(db, { provider: 'gmail_api', address: 'piet@gmail.com', display: 'p•••@gmail.com', status: 'connected', secretRef: 'mail.token.2', createdAt: 't' });
    const { provider, read } = mailbox([mail('a', 'a@x.nl', 'Een', 'x'), mail('b', 'b@y.nl', 'Twee', 'y'), mail('c', 'c@z.nl', 'Drie', 'z')]);
    const busy = jev({ Een: 429, Twee: 429, Drie: 429 });
    await runMailStep(db, NOW, { provider, tokenFor, triageFetch: busy.f });
    expect(busy.states).toHaveLength(2); // the first mail, and the client's one retry
    expect(read).toEqual(['a']);
    expect((await rows(db)).every((r) => !r.triaged && r.tries === 0)).toBe(true);
    expect((await rows(db))).toHaveLength(6); // both mailboxes stored their headers
    const ok = jev();
    await runMailStep(db, new Date(NOW.getTime() + 3 * 3600_000), { provider, tokenFor, triageFetch: ok.f });
    expect(ok.states).toHaveLength(6);
    expect((await rows(db)).every((r) => r.triaged)).toBe(true);
    expect(second).toBeGreaterThan(account.id);
  });

  test.each([
    [true, 'cancelled', '2026-09-23T10:00'],
    [false, 'changed', '2026-09-24T11:00'],
  ] as const)('changed_or_cancelled (cancelled: %s) updates the matching open task → %s', async (cancelled, change, startsAt) => {
    const { db, account } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    const { provider } = mailbox([mail('chg', 'agenda@kapper.nl', 'Uw afspraak is gewijzigd', 'x')]);
    const j = jev({ 'Uw afspraak is gewijzigd': { appointment: ['changed_or_cancelled', 0.9] } });
    const onTask = jest.fn(async () => undefined);
    const r = await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, title: 'Kapper', startsAt, place: null, cancelled }).f, triageFetch: j.f, onTask });
    expect(r.tasks).toBe(1);
    const all = await db.select().from(tasks);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id, change, startsAt, status: 'open' });
    expect(onTask).toHaveBeenCalledWith(db, id, NOW);
  });

  // Review B1: a move is matched on the appointment's old day, not its new one; the one task moves and so do its alerts.
  test('a moved appointment updates the task on its previous day in place, and its reminder moves with it', async () => {
    const { db, account } = await setupTriage();
    const { onTaskSaved } = require('@/services/alerts/tasks') as typeof import('@/services/alerts/tasks');
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    await onTaskSaved(db, id, NOW);
    const { provider } = mailbox([mail('mv', 'agenda@kapper.nl', 'Uw afspraak is verplaatst', 'x')]);
    const j = jev({ 'Uw afspraak is verplaatst': { appointment: ['changed_or_cancelled', 0.9] } });
    const moved = { ...TASK, title: 'Kapper', startsAt: '2026-09-30T11:00', previousStartsAt: '2026-09-23T10:00', place: null, cancelled: false };
    expect((await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model(moved).f, triageFetch: j.f, onTask: onTaskSaved })).tasks).toBe(1);
    const all = await db.select().from(tasks);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id, change: 'changed', startsAt: '2026-09-30T11:00', status: 'open' });
    expect((await db.select().from(alerts)).map((a) => a.dedupeKey)).toEqual([`appointment_soon:${id}:2026-09-30`]);
  });

  test.each([
    ['no previous day stated, the new day matches nothing: the only appointment ahead is moved', null, [['changed', '2026-10-14T09:00', 2]]],
    ['the previous day matches nothing: its own item', '2026-10-02T09:00', [[null, '2026-09-23T10:00', 0], ['changed', '2026-10-14T09:00', 0]]],
  ])('a move with %s', async (_n, previousStartsAt, expected) => {
    const { db, account } = await setupTriage();
    await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' });
    const { provider } = mailbox([mail('mv', 'agenda@kapper.nl', 'Uw afspraak is verplaatst', 'x')]);
    const j = jev({ 'Uw afspraak is verplaatst': { appointment: ['changed_or_cancelled', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, title: 'Kapper', place: null, startsAt: '2026-10-14T09:00', previousStartsAt }).f, triageFetch: j.f });
    expect((await db.select().from(tasks).orderBy(tasks.id)).map((t) => [t.change, t.startsAt, t.needsCheck])).toEqual(expected);
  });

  test('a move of an appointment known by its day only (due day) updates that task', async () => {
    const { db, account } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Keuring', sender: 'apk@garage.nl', dueAt: '2026-09-24', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Band', sender: 'apk@garage.nl', startsAt: '2026-10-20T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' });
    const { provider } = mailbox([mail('mv', 'apk@garage.nl', 'Nieuwe datum keuring', 'x')]);
    const j = jev({ 'Nieuwe datum keuring': { appointment: ['changed_or_cancelled', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, title: 'Keuring', startsAt: '2026-09-29T08:30', previousStartsAt: '2026-09-24', place: null }).f, triageFetch: j.f });
    const all = await db.select().from(tasks);
    expect(all).toHaveLength(2);
    expect(all.find((t) => t.id === id)).toMatchObject({ change: 'changed', startsAt: '2026-09-29T08:30', dueAt: null });
  });

  // Review B2: a reminder (or a second confirmation) of an appointment already on the list refreshes that task.
  test.each(['reminder', 'new'])('a %s mail for a day the sender already has a task on refreshes that task, no second one', async (kind) => {
    const { db, account } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    const { provider } = mailbox([mail('rem', 'agenda@kapper.nl', 'Herinnering: uw afspraak', 'x')]);
    const j = jev({ 'Herinnering: uw afspraak': { appointment: [kind, 0.9] } });
    const onTask = jest.fn(async () => undefined);
    const r = await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, title: 'Herinnering kapper', startsAt: '2026-09-23T10:00', endsAt: '2026-09-23T10:30', place: 'Salon Zuid' }).f, triageFetch: j.f, onTask });
    expect(r.tasks).toBe(1);
    const all = await db.select().from(tasks);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id, title: 'Kapper', startsAt: '2026-09-23T10:00', endsAt: '2026-09-23T10:30', place: 'Salon Zuid', change: null, status: 'open' });
    expect(onTask).toHaveBeenCalledWith(db, id, NOW);
  });

  test('a reminder for an appointment already done or dismissed brings nothing back', async () => {
    const { db, account } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    await db.update(tasks).set({ status: 'dismissed' });
    const { provider } = mailbox([mail('rem', 'agenda@kapper.nl', 'Herinnering: uw afspraak', 'x')]);
    const j = jev({ 'Herinnering: uw afspraak': { appointment: ['reminder', 0.9] } });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, startsAt: '2026-09-23T10:00' }).f, triageFetch: j.f })).tasks).toBe(0);
    expect((await db.select().from(tasks)).map((t) => [t.id, t.status])).toEqual([[id, 'dismissed']]);
  });

  test('a confirmation from the same sender for another day is its own task', async () => {
    const { db, account } = await setupTriage();
    await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' });
    const { provider } = mailbox([mail('new', 'agenda@kapper.nl', 'Bevestiging afspraak', 'x')]);
    const j = jev({ 'Bevestiging afspraak': { appointment: ['new', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, startsAt: '2026-10-07T10:00' }).f, triageFetch: j.f });
    expect((await db.select().from(tasks)).map((t) => t.startsAt)).toEqual(['2026-09-23T10:00', '2026-10-07T10:00']);
  });

  test('a reminder without an extraction refreshes the sender\'s only upcoming task instead of adding one', async () => {
    const { db, account } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    const { provider } = mailbox([mail('rem', 'agenda@kapper.nl', 'Herinnering: uw afspraak', 'x')]);
    const j = jev({ 'Herinnering: uw afspraak': { appointment: ['reminder', 0.9] } });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ garbage: 1 }).f, triageFetch: j.f })).tasks).toBe(1);
    expect((await db.select().from(tasks)).map((t) => [t.id, t.title, t.change])).toEqual([[id, 'Kapper', null]]);
  });

  // C4 T6 (ruling 6a): the owner's edit wins through the whole mail step, also after a date move or a renumbered mail id.
  test('after the owner moved a mail appointment, a reminder for the old date adds no task and changes nothing', async () => {
    const { db, account } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    await editTask(db, id, { startsAt: '2026-10-02T15:00' }, NOW);
    const { provider } = mailbox([mail('rem', 'agenda@kapper.nl', 'Herinnering: uw afspraak', 'x')]);
    const j = jev({ 'Herinnering: uw afspraak': { appointment: ['reminder', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, title: 'Herinnering kapper', startsAt: '2026-09-23T10:00', place: 'Salon Zuid' }).f, triageFetch: j.f });
    const all = await db.select().from(tasks);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id, title: 'Kapper', startsAt: '2026-10-02T15:00', place: null, change: null });
  });

  test('a cancel mail for an item the owner moved marks it cancelled and keeps the owner\'s date', async () => {
    const { db, account } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    await editTask(db, id, { startsAt: '2026-10-02T15:00' }, NOW);
    const { provider } = mailbox([mail('chg', 'agenda@kapper.nl', 'Uw afspraak is gewijzigd', 'x')]);
    const j = jev({ 'Uw afspraak is gewijzigd': { appointment: ['changed_or_cancelled', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, title: 'Kapper', startsAt: '2026-09-23T10:00', place: null, cancelled: true }).f, triageFetch: j.f });
    const all = await db.select().from(tasks);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id, change: 'cancelled', startsAt: '2026-10-02T15:00' });
  });

  test('after the owner moved an item and a change mail moved it again, a reminder for the new mail day adds no task', async () => {
    const { db, account } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    await editTask(db, id, { startsAt: '2026-10-02T15:00' }, NOW); // D0 = 23 Sep, the owner's D2 = 2 Oct
    const deps = (reply: unknown, subject: string, verdict: Verdict, msg: string) => ({ provider: mailbox([mail(msg, 'agenda@kapper.nl', subject, 'x')]).provider, tokenFor, fetchImpl: model(reply).f, triageFetch: jev({ [subject]: verdict }).f });
    await syncMail(db, account, NOW, deps({ ...TASK, title: 'Kapper', startsAt: '2026-09-24T10:00', previousStartsAt: '2026-09-23T10:00', place: null }, 'Uw afspraak is gewijzigd', { appointment: ['changed_or_cancelled', 0.9] }, 'chg'));
    await syncMail(db, account, NOW, deps({ ...TASK, title: 'Kapper', startsAt: '2026-09-24T10:00', place: null }, 'Herinnering: uw afspraak', { appointment: ['reminder', 0.9] }, 'rem'));
    const all = await db.select().from(tasks);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id, startsAt: '2026-10-02T15:00', change: 'changed', mailDay: '2026-09-24T10:00' });
  });

  test('after the owner deleted a mail item, the same mail under a renumbered message id brings nothing back', async () => {
    const { db, account } = await setupTriage();
    const msgs = [mail('a3', 'agenda@kapper.nl', 'Uw afspraak', 'z')];
    const verdicts = { 'Uw afspraak': { appointment: ['new', 0.9] as [string, number] } };
    await syncMail(db, account, NOW, { provider: mailbox(msgs).provider, tokenFor, fetchImpl: model({ garbage: 1 }).f, triageFetch: jev(verdicts).f });
    const [made] = await db.select().from(tasks);
    await deleteTask(db, made.id, NOW);
    await db.delete(mailMessages); // a restore or reconnect: the local mail rows are gone, the next sync numbers them anew
    const r = await syncMail(db, (await listMailAccounts(db))[0], NOW, { provider: mailbox(msgs).provider, tokenFor, fetchImpl: model({ garbage: 1 }).f, triageFetch: jev(verdicts).f });
    expect(r.tasks).toBe(0);
    expect((await db.select().from(tasks)).map((t) => [t.id, t.status])).toEqual([[made.id, 'dismissed']]);
  });

  // Review B3: a restore scrubs the mail rows and a reconnect renumbers them; the same mail never makes a task twice.
  test('after a restore and a reconnect, a resync of the same mail adds no task and a done one stays done', async () => {
    const { db, account } = await setupTriage();
    const { BACKUP_SCRUB } = require('@/integrations/backup/BackupService') as typeof import('@/integrations/backup/BackupService');
    const msgs = [
      mail('a1', 'service@netbeheer.nl', 'Geef uw meterstanden door', 'x'),
      mail('a2', 'post@gemeente.nl', 'Machtiging terugsturen', 'y'),
      mail('a3', 'agenda@kapper.nl', 'Uw afspraak', 'z'),
    ];
    const verdicts = { 'Geef uw meterstanden door': { action: 0.9, urgency: 3 }, 'Machtiging terugsturen': { action: 0.9, urgency: 2 }, 'Uw afspraak': { appointment: ['new', 0.9] as [string, number] } };
    await syncMail(db, account, NOW, { provider: mailbox(msgs).provider, tokenFor, fetchImpl: model({ garbage: 1 }).f, triageFetch: jev(verdicts).f });
    const before = await db.select().from(tasks);
    expect(before).toHaveLength(3);
    await db.update(tasks).set({ status: 'done', doneAt: NOW.toISOString() }).where(eq(tasks.title, 'Machtiging terugsturen'));
    for (const stmt of BACKUP_SCRUB) await db.run(require('drizzle-orm').sql.raw(stmt));
    const again = await insertMailAccount(db, { provider: 'gmail_api', address: 'jan@gmail.com', display: 'j•••@gmail.com', status: 'connected', secretRef: 'mail.token.2', createdAt: 't' });
    const r = await syncMail(db, (await listMailAccounts(db)).find((a) => a.id === again)!, NOW, { provider: mailbox(msgs).provider, tokenFor, fetchImpl: model({ garbage: 1 }).f, triageFetch: jev(verdicts).f });
    expect(r.tasks).toBe(0);
    const after = await db.select().from(tasks);
    expect(after.map((t) => [t.id, t.title, t.status])).toEqual(before.map((t) => [t.id, t.title, t.title === 'Machtiging terugsturen' ? 'done' : 'open']));
    expect(after.every((t) => t.sourceRef && t.mailMessageId === null)).toBe(true);
  });

  // Review B4: without a model, a change mail still finds its task by sender, and one small Jev question tells a
  // cancellation from a move; the task is marked, not duplicated.
  test.each([
    ['cancelled', 'cancelled'],
    ['moved', 'changed'],
    ['other', 'changed'],
  ] as const)('no model: a change mail Jev calls %s marks the sender\'s one open task %s', async (answer, change) => {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    await setSetting(db, 'mailTriage', true);
    await insertMailAccount(db, { provider: 'gmail_api', address: 'jan@gmail.com', display: 'j', status: 'connected', secretRef: 'mail.token.1', createdAt: 't' });
    const account = (await listMailAccounts(db))[0];
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' }))!;
    const { provider } = mailbox([mail('chg', 'agenda@kapper.nl', 'Wijziging in uw afspraak', 'x')]);
    const j = jev({ 'Wijziging in uw afspraak': { appointment: ['changed_or_cancelled', 0.9], change: [answer, 0.9] } });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f })).tasks).toBe(1);
    expect((await db.select().from(tasks)).map((t) => [t.id, t.change, t.startsAt])).toEqual([[id, change, '2026-09-23T10:00']]);
    expect(j.asked).toEqual([['payment', 'appointment', 'needs_action', 'urgency', 'is_bulk'], ['change']]);
  });

  test('no model and no task to change: the change mail is its own item, marked as Jev says', async () => {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    await setSetting(db, 'mailTriage', true);
    await insertMailAccount(db, { provider: 'gmail_api', address: 'jan@gmail.com', display: 'j', status: 'connected', secretRef: 'mail.token.1', createdAt: 't' });
    const account = (await listMailAccounts(db))[0];
    const { provider } = mailbox([mail('chg', 'agenda@kapper.nl', 'Afspraak geannuleerd', 'x')]);
    const j = jev({ 'Afspraak geannuleerd': { appointment: ['changed_or_cancelled', 0.9], change: ['cancelled', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f });
    expect((await db.select().from(tasks)).map((t) => [t.title, t.change])).toEqual([['Afspraak geannuleerd', 'cancelled']]);
  });

  test('with a model, a change mail asks Jev nothing more', async () => {
    const { db, account } = await setupTriage();
    await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't' });
    const { provider } = mailbox([mail('chg', 'agenda@kapper.nl', 'Wijziging in uw afspraak', 'x')]);
    const j = jev({ 'Wijziging in uw afspraak': { appointment: ['changed_or_cancelled', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, startsAt: '2026-09-23T10:00', cancelled: true }).f, triageFetch: j.f });
    expect(j.asked).toHaveLength(1);
  });

  // Follow-up to B1/B4: after a restore, a change mail without a day for an appointment already done adds nothing.
  test.each(['with a model that reads no day', 'without an extraction'])('after a restore, a date-less change mail for a done task adds nothing (%s)', async (how) => {
    const { db, account } = await setupTriage();
    const { BACKUP_SCRUB } = require('@/integrations/backup/BackupService') as typeof import('@/integrations/backup/BackupService');
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Kapper', sender: 'agenda@kapper.nl', startsAt: '2026-09-23T10:00', urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't', sourceRef: 'r1' }))!;
    await db.update(tasks).set({ status: 'done', doneAt: NOW.toISOString() });
    for (const stmt of BACKUP_SCRUB.filter((q) => !q.includes('mail_accounts'))) await db.run(require('drizzle-orm').sql.raw(stmt));
    const { provider } = mailbox([mail('chg', 'agenda@kapper.nl', 'Wijziging in uw afspraak', 'x')]);
    const j = jev({ 'Wijziging in uw afspraak': { appointment: ['changed_or_cancelled', 0.9], change: ['moved', 0.9] } });
    const fetchImpl = how === 'without an extraction' ? model({ garbage: 1 }).f : model({ ...TASK, startsAt: null, previousStartsAt: null, dueAt: null }).f;
    expect((await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl, triageFetch: j.f })).tasks).toBe(0);
    expect((await db.select().from(tasks)).map((t) => [t.id, t.status, t.change])).toEqual([[id, 'done', null]]);
  });

  test('at most 200 Jev calls per sync: 250 eligible mails → 200 triaged, 50 pending untouched; the next sync takes the 50', async () => {
    const { db, account } = await setupTriage();
    const many = Array.from({ length: 250 }, (_, i) => mail(`m${i}`, `x${i}@winkel${i}.nl`, `Mail ${i}`, 'x'));
    const { provider, read } = mailbox(many);
    const j = jev();
    await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f });
    expect(j.states).toHaveLength(200);
    expect(read).toHaveLength(200); // no body fetched for mail that waits
    const after = await rows(db);
    expect(after).toHaveLength(250);
    expect(after.filter((r) => r.triaged)).toHaveLength(200);
    expect(after.filter((r) => !r.triaged && r.tries === 0)).toHaveLength(50);
    await syncMail(db, await fresh(db), NOW, { provider, tokenFor, triageFetch: j.f });
    expect(j.states).toHaveLength(250);
    expect((await rows(db)).every((r) => r.triaged)).toBe(true);
  });

  test('when the all-mail listing hits its cap, an approved mail missing from it is left pending, not marked checked', async () => {
    const { db, account } = await setupTriage();
    const many = Array.from({ length: 1000 }, (_, i) => mail(`m${i}`, `x${i}@winkel${i}.nl`, 'Nieuwsbrief', 'x')); // dropped by subject: no calls
    const nf = { ...fx('netflix-invoice-price-change').message, id: 'nf', subject: 'Je lidmaatschap wordt duurder', receivedAt: '2026-09-19T04:00:00Z' };
    const { provider } = mailbox([...many, nf]); // Netflix is past the listing's cap
    const j = jev({ [nf.subject]: { payment: ['invoice', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ class: 'invoice' }, llm('netflix-invoice-price-change')).f, triageFetch: j.f });
    expect((await rows(db)).find((r) => r.id === 'nf')).toEqual({ id: 'nf', triaged: true, tries: 0 }); // by the backlog pass, with a Jev answer
    expect(j.states.map((s) => s.mail.subject)).toEqual([nf.subject]);
  });

  // Review A1: the owner's own mail (sent from another client, a note to self) is never sent to Jev or proposed.
  test("the mailbox's own address: marked checked without a call and never proposed, also from the backlog", async () => {
    const { db, account } = await setupTriage();
    await insertMessage(db, { mailAccountId: account.id, messageId: 'old-own', sender: 'jan@gmail.com', subject: 'Factuur 12', receivedAt: '2026-09-18T08:00:00Z' });
    const { provider, read } = mailbox([mail('own', 'Jan <Jan@Gmail.com>', 'Re: je factuur', 'x'), mail('other', 'b@y.nl', 'Twee', 'y')]);
    const j = jev({ 'Re: je factuur': { payment: ['invoice', 0.95], action: 0.9 }, 'Factuur 12': { payment: ['invoice', 0.95] } });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, triageFetch: j.f })).tasks).toBe(0);
    expect(j.states.map((s) => s.mail.subject)).toEqual(['Twee']);
    expect(read).toEqual(['other']);
    expect(await listSenders(db, 'proposed')).toEqual([]);
    expect(await rows(db)).toEqual([{ id: 'old-own', triaged: true, tries: 0 }, { id: 'own', triaged: true, tries: 0 }, { id: 'other', triaged: true, tries: 0 }]);
  });

  // Review A4: every sync re-lists its window; mail already stored needs no metadata request.
  test('the listings skip stored mail: all of it for the all-mail listing, only mail read for payments for the sender listing', async () => {
    const { db, account } = await setupTriage();
    const bol = { ...fx('bol-order').message, receivedAt: '2026-09-19T08:00:00Z' };
    const { provider, skipped } = mailbox([bol, mail('x', 'b@y.nl', 'Twee', 'y')]);
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: llmFetch(bolIdeal()), triageFetch: jev().f });
    expect(skipped).toEqual([{ allMail: false, ids: [] }, { allMail: true, ids: [] }]);
    skipped.length = 0;
    // An approved sender's mail stored but not yet read (its sender was confirmed later) is still listed for payments.
    await insertMessage(db, { mailAccountId: account.id, messageId: 'nf', sender: 'info@account.netflix.com', subject: 'Je factuur', receivedAt: '2026-09-19T08:00:00Z' });
    const nf = mail('nf', 'info@account.netflix.com', 'Je factuur', 'x');
    const again = mailbox([bol, mail('x', 'b@y.nl', 'Twee', 'y'), nf]);
    const r = await syncMail(db, await fresh(db), NOW, { provider: again.provider, tokenFor, fetchImpl: model({ class: 'other' }).f, triageFetch: jev().f });
    expect(again.skipped).toEqual([{ allMail: false, ids: ['bol-order'] }, { allMail: true, ids: ['bol-order', 'nf', 'x'] }]);
    expect(r.fetched).toBe(1);
    expect(again.read).toEqual(['nf']);
  });

  test("an approved sender's stored, untriaged mail is fetched once per sync: the payment path and the backlog share its body", async () => {
    const { db, account } = await setupTriage();
    await insertMessage(db, { mailAccountId: account.id, messageId: 'nf', sender: 'info@account.netflix.com', subject: 'Je factuur', receivedAt: '2026-09-19T08:00:00Z' });
    const { provider, read } = mailbox([mail('nf', 'info@account.netflix.com', 'Je factuur', 'Betaal voor 1 oktober.')]);
    const j = jev({ 'Je factuur': { action: 0.9, urgency: 2 } });
    const m = model({ class: 'other' }, { ...TASK, title: 'Netflix betalen', startsAt: null, place: null });
    expect((await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: m.f, triageFetch: j.f })).tasks).toBe(1);
    expect(j.states.map((s) => s.mail.text)).toEqual(['Betaal voor 1 oktober.']);
    expect(read).toEqual(['nf']);
  });

  test('stored mail left out of a full all-mail listing still counts toward its cap', async () => {
    const { db, account } = await setupTriage();
    const many = Array.from({ length: 1000 }, (_, i) => mail(`m${i}`, `x${i}@winkel${i}.nl`, 'Hallo', 'x'));
    for (let i = 0; i < many.length; i += 100) {
      await db.insert(mailMessages).values(many.slice(i, i + 100).map((m) => ({ mailAccountId: account.id, messageId: m.id, sender: m.from, subject: m.subject, receivedAt: m.receivedAt, triagedAt: 't' })));
    }
    const nf = { ...fx('netflix-invoice-price-change').message, id: 'nf', subject: 'Je lidmaatschap wordt duurder', receivedAt: '2026-09-19T09:00:00Z' };
    const { provider } = mailbox([...many, nf]); // Netflix is past the listing's cap
    const j = jev({ [nf.subject]: { payment: ['invoice', 0.9] } });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model({ class: 'invoice' }, llm('netflix-invoice-price-change')).f, triageFetch: j.f });
    expect(j.states.map((s) => s.mail.subject)).toEqual([nf.subject]); // not taken for a bulk-tab mail and marked checked unasked
  });

  test('mail older than 14 days waiting for triage is marked checked without a call', async () => {
    const { db, account } = await setupTriage();
    await insertMessage(db, { mailAccountId: account.id, messageId: 'old', sender: 'a@x.nl', subject: 'Oud', receivedAt: '2026-08-20T08:00:00Z' });
    const j = jev();
    await syncMail(db, account, NOW, { provider: mailbox([]).provider, tokenFor, triageFetch: j.f });
    expect(j.states).toHaveLength(0);
    expect(await rows(db)).toEqual([{ id: 'old', triaged: true, tries: 0 }]);
  });

  test.each(['the key is forgotten', 'the switch goes off'])('mid-backlog, %s: no more calls, tasks stay, the payment path is today\'s', async (how) => {
    const { db, account } = await setupTriage();
    const msgs = [mail('a', 'afspraken@tandarts-zuid.nl', 'Uw afspraak', 'x'), mail('b', 'b@y.nl', 'Twee', 'y'), mail('c', 'c@z.nl', 'Drie', 'z')];
    const { provider, queries } = mailbox(msgs);
    const j = jev({ 'Uw afspraak': { appointment: ['new', 0.9] }, Twee: 429 });
    await syncMail(db, account, NOW, { provider, tokenFor, fetchImpl: model(TASK).f, triageFetch: j.f });
    const calls = j.states.length;
    expect(await rows(db)).toEqual([{ id: 'a', triaged: true, tries: 0 }, { id: 'b', triaged: false, tries: 0 }, { id: 'c', triaged: false, tries: 0 }]);
    if (how === 'the key is forgotten') mockKeys.typesafe = null;
    else await setSetting(db, 'mailTriage', false);
    msgs.push({ ...fx('netflix-invoice-price-change').message, id: 'nf', subject: 'Je lidmaatschap wordt duurder', receivedAt: '2026-09-20T04:00:00Z' });
    queries.length = 0;
    const m = model({ class: 'invoice' }, llm('netflix-invoice-price-change'));
    await syncMail(db, await fresh(db), NOW, { provider, tokenFor, fetchImpl: m.f, triageFetch: j.f });
    expect(j.states).toHaveLength(calls);
    expect(queries.some((q) => q.allMail)).toBe(false);
    expect(m.systems[0]).toBe(MAIL_CLASSIFY_PROMPT.system);
    expect(await db.select().from(tasks)).toHaveLength(1);
    expect((await rows(db)).filter((r) => !r.triaged).map((r) => r.id)).toEqual(['b', 'c', 'nf']);
  });
});

// C10 Task 7: a mail three days after the order that states the order's own date may update that order, never make one.
test('a later mail with the true order date updates its order; without a stored order it is dropped', async () => {
  const { db, account } = await setup();
  const bol = fx('bol-order').message;
  const [first] = bolIdeal();
  await syncMail(db, account, NOW, { provider: fakeProvider([bol]).provider, tokenFor, fetchImpl: llmFetch([first]) });
  const [before] = await db.select().from(receipts);
  const later: MailMessage = { ...bol, id: 'later', receivedAt: '2026-09-14T09:00:00Z' };
  const grown = { ...first, total_cents: 11300, items: [...(first as unknown as { items: object[] }).items, { name: 'Muts', qty: 1, line_total_cents: 1000 }] };
  const unknown = { ...grown, order_id: '999000111' };
  const r = await syncMail(db, (await listMailAccounts(db))[0], NOW, { provider: fakeProvider([later]).provider, tokenFor, fetchImpl: llmFetch([grown, unknown]) });
  expect(r.stored).toBe(1);
  const after = await db.select().from(receipts);
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({ id: before.id, totalCents: 11300, purchasedAt: '2026-09-11' });
  expect(JSON.parse(after[0].rawJson!).backdated).toBeUndefined();
  expect(await db.select().from(receiptItems)).toHaveLength(3);
});

test('a refund mail read again after a failed run changes the order once', async () => {
  const { db, account } = await setup();
  const bol = fx('bol-order').message;
  const [first] = bolIdeal();
  await syncMail(db, account, NOW, { provider: fakeProvider([bol]).provider, tokenFor, fetchImpl: llmFetch([first]) });
  const back: MailMessage = { ...bol, id: 'back', subject: 'Terugbetaling van je bestelling', receivedAt: '2026-09-14T09:00:00Z' };
  const reply = { ...first, kind: 'refund', purchased_at: null, total_cents: 1000, refund_of_order_id: '1027443188' };
  const read = async (at: Date) => syncMail(db, (await listMailAccounts(db))[0], at, { provider: fakeProvider([back]).provider, tokenFor, fetchImpl: llmFetch(reply) });
  await read(NOW);
  await db.update(mailMessages).set({ classification: null, processedAt: null }).where(eq(mailMessages.messageId, 'back'));
  await read(new Date('2026-09-25T10:00:00Z'));
  expect((await db.select().from(receipts))[0].totalCents).toBe(9300);
});
describe('what a run reports as changed', () => {
  const invoice = (cents: number) => ({ ...llm('netflix-invoice-price-change'), purchased_at: null, total_cents: cents });
  async function netflixAt(cents: number) {
    const { db } = await setup();
    const [abo] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'abonnementen'));
    await db.insert(commitments).values({ label: 'Netflix', amountCents: cents, cadence: 'monthly', dueDay: 6, categoryId: abo.id, confirmed: 1 });
    return db;
  }
  test('an invoice that moved a fixed cost counts, one that says the same amount does not', async () => {
    const { provider } = fakeProvider([fx('netflix-invoice-price-change').message]);
    expect(await runMailStep(await netflixAt(1200), NOW, { provider, tokenFor, fetchImpl: llmFetch(llm('netflix-invoice-price-change')) })).toMatchObject({ stored: 0, invoices: 1, refunds: 0 });
    expect(await runMailStep(await netflixAt(1399), NOW, { provider, tokenFor, fetchImpl: llmFetch(llm('netflix-invoice-price-change')) })).toMatchObject({ stored: 0, invoices: 0, refunds: 0 });
  });
  test('an invoice that asks, or closes an earlier question, counts', async () => {
    const db = await netflixAt(1399);
    const at = (id: string, day: string) => ({ ...fx('netflix-invoice-price-change').message, id, receivedAt: `2026-09-${day}T08:00:00Z` });
    const run = (id: string, day: string, cents: number) => runMailStep(db, NOW, { force: true, provider: fakeProvider([at(id, day)]).provider, tokenFor, fetchImpl: llmFetch(invoice(cents)) });
    expect((await run('a', '10', 9900)).invoices).toBe(1);
    expect((await run('b', '15', 1399)).invoices).toBe(1);
    expect((await run('c', '16', 1399)).invoices).toBe(0);
  });
  test('a refund counts, also when the mailbox stops half-way', async () => {
    const { db } = await setup();
    const bol = fx('bol-order').message;
    const [first] = bolIdeal();
    await runMailStep(db, NOW, { provider: fakeProvider([bol]).provider, tokenFor, fetchImpl: llmFetch([first]) });
    const back: MailMessage = { ...bol, id: 'back', subject: 'Terugbetaling van je bestelling', receivedAt: '2026-09-14T09:00:00Z' };
    const base = fakeProvider([back, { ...bol, id: 'gone' }]).provider;
    const provider = { ...base, getMessage: async (t: string, id: string) => { if (id === 'gone') throw new MailAuthError('gmail_api'); return base.getMessage(t, id); } };
    const r = await runMailStep(db, NOW, { force: true, provider, tokenFor, fetchImpl: llmFetch({ ...first, kind: 'refund', purchased_at: null, total_cents: 1000, refund_of_order_id: '1027443188' }) });
    expect(r).toMatchObject({ refunds: 1, invoices: 0 });
    expect((await db.select().from(receipts))[0].totalCents).toBe(9300);
  });
});

// C10 Task 9: a later mail with the same booking number updates its item. Appointments are after NOW (20 Sep), mails within triage's 14 days.
describe('a booking number', () => {
  const FROM = 'care@dentist.nl';
  type Kind = 'new' | 'reminder' | 'changed_or_cancelled' | 'needs_booking';
  type Read = { kind?: Kind; at?: string | null; due?: string; prev?: string; ref?: string | null; title?: string; place?: string | null; cancelled?: boolean; received?: string; from?: string; sure?: number; summary?: string };
  let n = 0;
  const setupRef = async () => {
    const { db } = await setupTriage();
    const { onTaskSaved } = require('@/services/alerts/tasks') as typeof import('@/services/alerts/tasks');
    const onTask = jest.fn(onTaskSaved);
    /** One mail, read by its own sync. */
    const read = async (o: Read = {}) => {
      const id = `ref-${++n}`;
      const at = o.at === undefined ? '2026-09-23T14:30' : o.at;
      const { provider } = mailbox([mail(id, o.from ?? FROM, id, 'x', { receivedAt: o.received ?? '2026-09-19T08:00:00Z' })]);
      const reply = { ...TASK, summary: o.summary ?? TASK.summary, title: o.title ?? 'Tandarts controle', startsAt: at, previousStartsAt: o.prev ?? null, dueAt: o.due ?? null, place: o.place === undefined ? 'Kerkstraat 1' : o.place, cancelled: !!o.cancelled, reference: o.ref === undefined ? 'BK-77' : o.ref };
      await syncMail(db, await fresh(db), NOW, { provider, tokenFor, fetchImpl: model(reply).f, triageFetch: jev({ [id]: { appointment: [o.kind ?? 'new', o.sure ?? 0.9] } }).f, onTask });
    };
    const items = async () => (await db.select().from(tasks).orderBy(tasks.id)).map((t) => [t.startsAt ?? t.dueAt, t.change, t.status]);
    const one = async () => (await db.select().from(tasks))[0];
    const keys = async () => (await db.select().from(alerts)).map((a) => a.dedupeKey).sort();
    return { db, read, items, one, keys, onTask };
  };
  const later = '2026-09-19T12:00:00Z';
  const earlier = '2026-09-18T08:00:00Z';

  test('a moved appointment updates its item and reminder; the same mail again changes nothing and alerts nothing', async () => {
    const s = await setupRef();
    await s.read();
    expect(await s.one()).toMatchObject({ bookingRef: 'bk-77', mailAt: '2026-09-19T08:00:00Z' });
    const moved: Read = { kind: 'changed_or_cancelled', at: '2026-09-30T09:00', ref: ' bk-77 ', received: later };
    await s.read(moved);
    expect(await s.items()).toEqual([['2026-09-30T09:00', 'changed', 'open']]);
    expect(await s.one()).toMatchObject({ movedFrom: '2026-09-23T14:30', mailAt: later });
    const [keys, calls, row] = [await s.keys(), s.onTask.mock.calls.length, await s.one()];
    expect(keys).toContain(`appointment_soon:${row.id}:2026-09-30`);
    expect(keys).not.toContain(`appointment_soon:${row.id}:2026-09-23`);
    await s.read(moved);
    expect(await s.one()).toEqual(row);
    expect(await s.keys()).toEqual(keys);
    expect(s.onTask).toHaveBeenCalledTimes(calls);
  });

  test('a changed mail moves the time the same day; only a new mail renames', async () => {
    const s = await setupRef();
    await s.read();
    await s.read({ kind: 'changed_or_cancelled', prev: '2026-09-23T14:30', at: '2026-09-23T16:00', title: 'Wijziging', received: later });
    expect(await s.items()).toEqual([['2026-09-23T16:00', 'changed', 'open']]);
    expect((await s.one()).title).toBe('Tandarts controle');
    await s.read({ at: '2026-09-23T16:00', title: 'Tandarts wortelkanaal', received: later });
    expect((await s.one()).title).toBe('Tandarts wortelkanaal');
    await s.read({ kind: 'reminder', at: '2026-09-23T16:00', title: 'Herinnering tandarts', received: later });
    expect((await s.one()).title).toBe('Tandarts wortelkanaal');
    expect(await s.items()).toHaveLength(1);
  });

  test('a mail that names the old day moves the item that was on it', async () => {
    const s = await setupRef();
    await s.read({ at: '2026-09-23T14:30' });
    await s.read({ at: '2026-09-30T14:30', received: later });
    await s.read({ kind: 'changed_or_cancelled', at: '2026-10-07T10:00', prev: '2026-09-30T14:30', received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], ['2026-10-07T10:00', 'changed', 'open']]);
  });

  test.each([['2026-09-23', '2026-09-30'], ['2026-09-30', '2026-09-23']])('a series with one customer number stays two appointments (newest mail names %s, the older %s)', async (first, second) => {
    const s = await setupRef();
    await s.read({ at: `${first}T14:30`, received: later });
    await s.read({ at: `${second}T14:30`, received: earlier });
    expect((await s.items()).map((i) => i[0]).sort()).toEqual(['2026-09-23T14:30', '2026-09-30T14:30']);
  });

  test('a cancellation of another day does not cancel the item with the same number', async () => {
    const s = await setupRef();
    await s.read({ at: '2026-09-23T14:30' });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, at: '2026-09-30T14:30', received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], ['2026-09-30T14:30', 'cancelled', 'open']]);
  });

  test('a moved mail without the old day is not guessed when two appointments with the number are ahead', async () => {
    const s = await setupRef();
    await s.read({ at: '2026-09-23T14:30' });
    await s.read({ at: '2026-09-30T14:30', received: later });
    await s.read({ kind: 'changed_or_cancelled', at: '2026-10-07T10:00', received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], ['2026-09-30T14:30', null, 'open'], ['2026-10-07T10:00', 'changed', 'open']]);
  });

  test('a confirmation read after the mail that moved it brings the old day back nowhere', async () => {
    const s = await setupRef();
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-30T09:00', prev: '2026-09-23T14:30', received: later });
    await s.read({ at: '2026-09-23T14:30', received: earlier });
    expect(await s.items()).toEqual([['2026-09-30T09:00', 'changed', 'open']]);
  });

  test('an older mail with another time never moves the appointment back: it is added', async () => {
    const s = await setupRef();
    await s.read({ at: '2026-09-23T16:00', received: later });
    await s.read({ at: '2026-09-23T14:30', received: earlier });
    expect(await s.items()).toEqual([['2026-09-23T16:00', null, 'open'], ['2026-09-23T14:30', null, 'open']]);
  });

  test('an older change mail for another day is added, not dropped and not laid over the newer item', async () => {
    const s = await setupRef();
    await s.read({ at: '2026-09-30T14:30', received: later, ref: null });
    await s.read({ kind: 'changed_or_cancelled', at: '2026-10-09T09:00', ref: null, received: earlier });
    expect((await s.items()).map((i) => i[0])).toEqual(['2026-09-30T14:30', '2026-10-09T09:00']);
  });

  test("the owner's edit wins: the chip says the mail moved or cancelled it", async () => {
    const s = await setupRef();
    await s.read();
    await editTask(s.db, (await s.one()).id, { title: 'Tandarts (ik)', startsAt: '2026-10-02T15:00' }, NOW);
    await s.read({ at: '2026-09-23T14:30', title: 'Iets anders', place: 'Elsewhere', received: later });
    expect(await s.one()).toMatchObject({ title: 'Tandarts (ik)', startsAt: '2026-10-02T15:00', place: 'Kerkstraat 1', change: null });
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-30T09:00', prev: '2026-09-23T14:30', title: 'Iets anders', received: later });
    expect(await s.one()).toMatchObject({ title: 'Tandarts (ik)', startsAt: '2026-10-02T15:00', change: 'changed' });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, at: '2026-09-30T09:00', received: later });
    expect(await s.one()).toMatchObject({ startsAt: '2026-10-02T15:00', change: 'cancelled' });
    expect(await s.items()).toHaveLength(1);
  });

  test('an alert the owner set follows the moved appointment', async () => {
    const s = await setupRef();
    await s.read();
    const { id } = await s.one();
    await s.db.update(tasks).set({ alertMode: '1h' });
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-30T09:00', received: later });
    expect((await s.keys()).filter((k) => k.startsWith('agenda_alert'))).toEqual([`agenda_alert:${id}:2026-09-30T08:00`]);
  });

  test.each(['done', 'dismissed'] as const)('a %s item ignores its own day; a later day is a new item that takes the number', async (status) => {
    const s = await setupRef();
    await s.read();
    await s.db.update(tasks).set({ status });
    await s.read({ received: later });
    await s.read({ at: null, kind: 'reminder', received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, status]]);
    await s.read({ at: '2026-09-30T14:30', received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, status], ['2026-09-30T14:30', null, 'open']]);
    expect((await s.db.select().from(tasks).orderBy(tasks.id)).map((t) => t.bookingRef)).toEqual([null, 'bk-77']);
    await s.read({ kind: 'reminder', received: later });
    expect(await s.items()).toHaveLength(2);
  });

  test('a deleted item does not come back with a repeat', async () => {
    const s = await setupRef();
    await s.read();
    await deleteTask(s.db, (await s.one()).id, NOW);
    await s.read({ received: later });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'dismissed']]);
    expect((await s.one()).title).toBe('');
  });

  test.each(['[num]', 'a1', '000000', 'n/a', 'X'.repeat(61)])('%s is no booking number: never stored, never matched', async (ref) => {
    const s = await setupRef();
    await s.read({ ref });
    await s.read({ ref, at: '2026-09-30T14:30', received: later });
    expect((await s.db.select().from(tasks)).map((t) => t.bookingRef)).toEqual([null, null]);
  });

  test("a same-day item without a number takes the mail's; one with another number is another booking", async () => {
    const s = await setupRef();
    await s.read({ ref: null });
    await s.read({ kind: 'reminder', received: later });
    expect(await s.items()).toHaveLength(1);
    expect((await s.one()).bookingRef).toBe('bk-77');
    await s.read({ ref: 'BK-88', at: '2026-09-23T17:00', received: later });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, ref: 'BK-99', at: '2026-10-07T17:00', received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], ['2026-09-23T17:00', null, 'open'], ['2026-10-07T17:00', 'cancelled', 'open']]);
  });

  // A customer number can be on every mail: two undated to-dos are two, a repeat of one is still one.
  test('undated to-dos with one number stay apart unless the title is the same', async () => {
    const { db } = await setupTriage();
    const todo = async (id: string, title: string) => {
      const { provider } = mailbox([mail(id, 'info@gemeente.nl', id, 'x')]);
      await syncMail(db, await fresh(db), NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, title, startsAt: null, reference: 'BK-77' }).f, triageFetch: jev({ [id]: { action: 0.9, urgency: 2 } }).f });
    };
    await todo('a1', 'Stuur uw paspoort');
    await todo('a2', 'Stuur uw paspoort');
    await todo('a3', 'Teken het formulier');
    await db.update(tasks).set({ status: 'done' });
    await todo('a4', 'Teken het formulier'); // a finished one without a day absorbs nothing
    await todo('a5', 'Maak een afspraak'); // and does not swallow a different one
    expect((await db.select().from(tasks).orderBy(tasks.id)).map((t) => [t.kind, t.title])).toEqual([['action', 'Stuur uw paspoort'], ['action', 'Teken het formulier'], ['action', 'Teken het formulier'], ['action', 'Maak een afspraak']]);
  });

  test('the same number from another address is a second item', async () => {
    const s = await setupRef();
    await s.read();
    await s.read({ from: 'agenda@dentist.nl', at: '2026-09-30T14:30', received: later });
    expect(await s.items()).toHaveLength(2);
  });

  // ── Fix round 1: a mail changes an item only when it is clearly about it; in doubt it adds one. ──
  test('a move whose old day matches nothing does not take over another time on the new day', async () => {
    const s = await setupRef();
    await s.read({ at: '2026-09-30T14:30' });
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-30T10:00', prev: '2026-09-23T10:00', received: later });
    expect(await s.items()).toEqual([['2026-09-30T14:30', null, 'open'], ['2026-09-30T10:00', 'changed', 'open']]);
  });

  test.each(['open', 'done'] as const)('"plan your check-up" with the number of a %s visit is its own item', async (status) => {
    const s = await setupRef();
    await insertTask(s.db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Tandarts controle', sender: 'care@dentist.nl', startsAt: status === 'done' ? '2026-09-10T14:30' : '2026-09-23T14:30', status, urgency: 0, confidence: 0.9, needsCheck: 0, createdAt: 't', bookingRef: 'BK-77' } as never);
    await s.db.update(tasks).set({ status });
    await s.read({ kind: 'needs_booking', at: null, title: 'Plan uw controle' });
    expect((await s.db.select().from(tasks).orderBy(tasks.id)).map((t) => t.title)).toEqual(['Tandarts controle', 'Plan uw controle']);
  });

  test.each([false, true])('a booking after a cancellation is a new item with its own reminder (owner edited: %s)', async (edited) => {
    const s = await setupRef();
    await s.read();
    if (edited) await editTask(s.db, (await s.one()).id, { place: 'Home' }, NOW);
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, received: later });
    await s.read({ received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', 'cancelled', 'open'], ['2026-09-23T14:30', null, 'open']]);
    const rows = await s.db.select().from(tasks).orderBy(tasks.id);
    expect((await s.keys()).filter((k) => k.startsWith('appointment_soon'))).toEqual([`appointment_soon:${rows[1].id}:2026-09-23`]);
    await s.read({ kind: 'reminder', received: later }); // a reminder is about the one that stands
    expect(await s.items()).toHaveLength(2);
  });

  test('a move without the old day is guessed only for a sender with one appointment ahead', async () => {
    const two = await setupRef();
    await two.read({ ref: null, at: '2026-09-23T14:30' });
    await two.read({ at: '2026-09-30T14:30', received: later });
    await two.read({ kind: 'changed_or_cancelled', at: '2026-10-07T10:00', received: later });
    expect((await two.items()).map((i) => i[0])).toEqual(['2026-09-23T14:30', '2026-09-30T14:30', '2026-10-07T10:00']);

    const s = await setupRef();
    await s.read({ at: '2026-09-23T14:30' });
    await s.db.update(tasks).set({ status: 'dismissed' });
    await s.read({ at: '2026-09-30T14:30', received: later });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, at: null, received: later });
    expect((await s.items()).map((i) => [i[1], i[2]])).toEqual([[null, 'dismissed'], [null, 'open'], ['cancelled', 'open']]);
  });

  test.each([['changed_or_cancelled', true, null], ['changed_or_cancelled', false, '2026-10-07T10:00']] as const)('a guess asks "Is this right?" (%s, cancelled %s)', async (kind, cancelled, at) => {
    const s = await setupRef();
    await s.read();
    await s.read({ kind, cancelled, at, received: later });
    expect(await s.items()).toHaveLength(1);
    expect((await s.one()).needsCheck).toBe(2); // 2: matched by a guess
  });

  test('a mail that names the item is no guess', async () => {
    const s = await setupRef();
    await s.read();
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-30T10:00', prev: '2026-09-23T14:30', received: later });
    expect((await s.one()).needsCheck).toBe(0);
  });

  test('an older confirmation read after the reminder fills only what the item lacks', async () => {
    const s = await setupRef();
    await s.read({ kind: 'reminder', at: null, due: '2026-09-23', place: null, received: later });
    await s.read({ at: '2026-09-23T14:30', title: 'Iets anders', received: earlier });
    expect(await s.items()).toHaveLength(1);
    expect(await s.one()).toMatchObject({ title: 'Tandarts controle', startsAt: '2026-09-23T14:30', dueAt: null, place: 'Kerkstraat 1', mailAt: later });
    await s.read({ at: '2026-09-23T14:30', place: 'Elsewhere', received: earlier });
    expect((await s.one()).place).toBe('Kerkstraat 1');
  });

  test('an older mail with another time is ignored for a moved item only', async () => {
    const s = await setupRef();
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-23T16:00', prev: '2026-09-23T14:30', received: later });
    await s.read({ at: '2026-09-23T14:30', received: earlier });
    expect(await s.items()).toEqual([['2026-09-23T16:00', 'changed', 'open']]);
  });

  test('two moves read newest first leave no day behind', async () => {
    const s = await setupRef();
    await s.read({ kind: 'changed_or_cancelled', at: '2026-10-07T10:00', prev: '2026-09-30T09:00', received: later });
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-30T09:00', prev: '2026-09-23T14:30', received: '2026-09-19T08:00:00Z' });
    await s.read({ at: '2026-09-23T14:30', received: earlier });
    expect(await s.items()).toEqual([['2026-10-07T10:00', 'changed', 'open']]);
  });

  test('a reminder that changes nothing still has the alerts looked at, once', async () => {
    const s = await setupRef();
    await s.read();
    const keys = await s.keys();
    await s.read({ kind: 'reminder', received: later });
    expect(s.onTask).toHaveBeenCalledTimes(2);
    expect(await s.keys()).toEqual(keys);
  });

  test.each(['open', 'done'] as const)('two to-dos with one number and one due day stay two (first one %s)', async (status) => {
    const { db } = await setupTriage();
    const todo = async (id: string, title: string) => {
      const { provider } = mailbox([mail(id, 'info@gemeente.nl', id, 'x')]);
      await syncMail(db, await fresh(db), NOW, { provider, tokenFor, fetchImpl: model({ ...TASK, title, startsAt: null, dueAt: '2026-10-01', reference: 'BK-77' }).f, triageFetch: jev({ [id]: { action: 0.9, urgency: 2 } }).f });
    };
    await todo('p1', 'Pay the invoice');
    await db.update(tasks).set({ status });
    await todo('s1', 'Sign the form');
    await todo('p2', 'Pay the invoice');
    expect((await db.select().from(tasks).orderBy(tasks.id)).map((t) => t.title)).toEqual(['Pay the invoice', 'Sign the form']);
  });

  test('after a stated old day that matches nothing, an edited item at another time on the new day is not the one', async () => {
    const s = await setupRef();
    await s.read({ at: '2026-09-30T14:30' });
    await editTask(s.db, (await s.one()).id, { place: 'Home' }, NOW);
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-30T10:00', prev: '2026-09-23T10:00', received: later });
    expect(await s.items()).toEqual([['2026-09-30T14:30', null, 'open'], ['2026-09-30T10:00', 'changed', 'open']]);
  });

  test.each([later, earlier])('a deleted appointment does not swallow another time on its day (mail of %s)', async (received) => {
    const s = await setupRef();
    await s.read({ at: '2026-09-23T10:00' });
    await deleteTask(s.db, (await s.one()).id, NOW);
    await s.read({ at: '2026-09-23T10:00', received }); // the deleted one stays deleted
    await s.read({ at: '2026-09-23T15:00', received });
    expect(await s.items()).toEqual([['2026-09-23T10:00', null, 'dismissed'], ['2026-09-23T15:00', null, 'open']]);
  });

  test('a cancellation without a day is not guessed onto an item without a day', async () => {
    const s = await setupRef();
    await s.read({ kind: 'needs_booking', at: null, title: 'Plan uw controle' });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, at: null, received: later });
    expect(await s.items()).toEqual([[null, null, 'open'], [null, 'cancelled', 'open']]);
  });

  // ── Fix round 2. ──
  // Each sequence in arrival order; read oldest first and newest first, the items are the same.
  const conf = (time: string, o: Read = {}): Read => ({ at: `2026-09-23T${time}`, ...o });
  const move: Read = { kind: 'changed_or_cancelled', prev: '2026-09-23T14:30', at: '2026-09-30T10:00' };
  const move10: Read = { kind: 'changed_or_cancelled', prev: '2026-09-23T10:00', at: '2026-09-30T10:00' };
  const SEQUENCES: [string, Read[], (string | null)[][], boolean][] = [
    ['10:00, 15:00, the 15:00 cancelled', [conf('10:00'), conf('15:00'), conf('15:00', { kind: 'changed_or_cancelled', cancelled: true })],
      [['2026-09-23T10:00', null], ['2026-09-23T15:00', 'cancelled']], true],
    ['confirmation, move, reminder of the new time', [conf('14:30'), move, { kind: 'reminder', at: '2026-09-30T10:00' }], [['2026-09-30T10:00']], false],
    ['confirmation, move, cancellation', [conf('14:30'), move, { kind: 'changed_or_cancelled', cancelled: true, at: '2026-09-30T10:00' }],
      [['2026-09-30T10:00', 'cancelled']], true],
    ['10:00 and 15:00, the 10:00 moved', [conf('10:00'), conf('15:00'), move10], [['2026-09-23T15:00'], ['2026-09-30T10:00']], false],
    ['a new time on another day, with an item on it', [conf('10:00'), { at: '2026-09-30T14:30' }, { kind: 'changed_or_cancelled', at: '2026-09-30T10:00' }],
      [['2026-09-23T10:00'], ['2026-09-30T10:00'], ['2026-09-30T14:30']], false],
    ['a new time on a day with two items', [conf('10:00'), conf('15:00'), conf('11:00', { kind: 'changed_or_cancelled' })],
      [['2026-09-23T10:00'], ['2026-09-23T11:00'], ['2026-09-23T15:00']], false],
  ];
  describe.each(['BK-77', null])('number %s', (ref) => {
    describe.each(['oldest first', 'newest first'])('read %s', (order) => {
      test.each(SEQUENCES)('%s', async (_name, mails, expected, chips) => {
        const s = await setupRef();
        const arrived = mails.map((m, i) => ({ ...m, ref, received: `2026-09-18T0${i + 6}:00:00Z` }));
        if (order === 'newest first') arrived.reverse();
        for (const m of arrived) await s.read(m);
        expect((await s.items()).map(([at, change]) => (chips ? [at, change] : [at])).sort()).toEqual(expected);
      });
    });
  });

  test('a cancellation naming only the day does not pick between two times', async () => {
    const s = await setupRef();
    await s.read(conf('10:00'));
    await s.read(conf('15:00', { received: later }));
    await s.read(conf('15:00', { kind: 'changed_or_cancelled', cancelled: true, received: later }));
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, at: null, due: '2026-09-23', received: later });
    expect(await s.items()).toEqual([['2026-09-23T10:00', null, 'open'], ['2026-09-23T15:00', 'cancelled', 'open'], ['2026-09-23', 'cancelled', 'open']]);
  });

  test('a move naming only the old day does not pick between a dismissed and an open time', async () => {
    const s = await setupRef();
    await s.read(conf('10:00'));
    await s.db.update(tasks).set({ status: 'dismissed' });
    await s.read(conf('15:00', { received: later }));
    await s.read({ kind: 'changed_or_cancelled', at: null, due: '2026-09-30', prev: '2026-09-23', received: later });
    expect(await s.items()).toEqual([['2026-09-23T10:00', null, 'dismissed'], ['2026-09-23T15:00', null, 'open'], ['2026-09-30', 'changed', 'open']]);
  });

  test.each(['BK-77', null])('a move without the old day leaves the item on its new day alone (number %s)', async (ref) => {
    const s = await setupRef();
    await s.read(conf('10:00', { ref }));
    await s.read({ ref, at: '2026-09-30T14:30', received: later });
    await s.read({ ref, kind: 'changed_or_cancelled', at: '2026-09-30T10:00', received: later });
    expect(await s.items()).toEqual([['2026-09-23T10:00', null, 'open'], ['2026-09-30T14:30', null, 'open'], ['2026-09-30T10:00', 'changed', 'open']]);
  });

  test('a new time on the day of the one appointment ahead moves it and asks', async () => {
    const s = await setupRef();
    await s.read(conf('10:00'));
    await s.read(conf('11:00', { kind: 'changed_or_cancelled', received: later }));
    expect(await s.items()).toEqual([['2026-09-23T11:00', 'changed', 'open']]);
    expect((await s.one()).needsCheck).toBe(2);
  });

  test('a move sent again after the owner retimed the item changes nothing', async () => {
    const s = await setupRef();
    const sent: Read = { kind: 'changed_or_cancelled', prev: '2026-09-23T14:30', at: '2026-09-30T09:00', received: later };
    await s.read();
    await s.read(sent);
    await editTask(s.db, (await s.one()).id, { startsAt: '2026-09-30T09:30' }, NOW);
    await s.read(sent);
    expect(await s.items()).toEqual([['2026-09-30T09:30', 'changed', 'open']]);
  });

  test.each(['2026-09-23T14:30', '2026-09-23'])('a move sent twice after the owner moved the item adds nothing (old start %s)', async (prev) => {
    const s = await setupRef();
    const sent: Read = { kind: 'changed_or_cancelled', prev, at: '2026-09-30T09:00', received: later };
    await s.read();
    await editTask(s.db, (await s.one()).id, { startsAt: '2026-10-02T15:00' }, NOW);
    await s.read(sent);
    await s.read(sent);
    expect(await s.items()).toEqual([['2026-10-02T15:00', 'changed', 'open']]);
  });

  test('within one day, the old time is superseded and another time is its own item', async () => {
    const s = await setupRef();
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-23T16:00', prev: '2026-09-23T14:30', received: later });
    await s.read(conf('14:30', { kind: 'reminder', received: earlier }));
    await s.read(conf('09:00', { received: earlier }));
    expect(await s.items()).toEqual([['2026-09-23T16:00', 'changed', 'open'], ['2026-09-23T09:00', null, 'open']]);
    expect((await s.one()).movedFrom).toBe('2026-09-23T14:30');
  });

  test('with only the old day known, the first older mail on it is superseded and gives its time', async () => {
    const s = await setupRef();
    await s.read({ kind: 'changed_or_cancelled', at: '2026-09-30T10:00', prev: '2026-09-23', received: later });
    await s.read(conf('14:30', { received: earlier }));
    expect((await s.one()).movedFrom).toBe('2026-09-23T14:30');
    await s.read(conf('09:00', { received: earlier }));
    expect(await s.items()).toEqual([['2026-09-30T10:00', 'changed', 'open'], ['2026-09-23T09:00', null, 'open']]);
  });

  test('a retimed then deleted appointment does not come back', async () => {
    const s = await setupRef();
    await s.read();
    const { id } = await s.one();
    await editTask(s.db, id, { startsAt: '2026-09-23T16:00' }, NOW);
    await deleteTask(s.db, id, NOW);
    await s.read({ received: later });
    expect((await s.items()).map((i) => i[2])).toEqual(['dismissed']);
  });

  test('a guess answered Yes is not asked again by the same mail', async () => {
    const s = await setupRef();
    const cancel: Read = { kind: 'changed_or_cancelled', cancelled: true, at: null, received: later };
    await s.read();
    await s.read(cancel);
    await s.db.update(tasks).set({ needsCheck: 0 });
    await s.read(cancel);
    expect((await s.one()).needsCheck).toBe(0);
    expect(await s.items()).toEqual([['2026-09-23T14:30', 'cancelled', 'open']]);
  });

  test('a later confident move that names the guessed time settles the guess, and the old start is back', async () => {
    const s = await setupRef();
    await s.read(conf('10:00'));
    await s.read(conf('11:00', { kind: 'changed_or_cancelled', received: later }));
    await s.read({ kind: 'changed_or_cancelled', prev: '2026-09-23T11:00', at: '2026-09-30T10:00', received: later });
    expect(await s.items()).toEqual([['2026-09-30T10:00', 'changed', 'open'], ['2026-09-23T10:00', null, 'open']]);
    expect(await s.one()).toMatchObject({ needsCheck: 0, movedFrom: '2026-09-23T11:00' });
  });

  test('an older cancellation fills nothing', async () => {
    const s = await setupRef();
    await s.read({ kind: 'reminder', place: null, received: later });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, received: earlier });
    expect(await s.one()).toMatchObject({ place: null, change: null });
  });

  test.each([false, true])('a change does not give an item without a day its day (cancelled %s)', async (cancelled) => {
    const s = await setupRef();
    await s.read({ kind: 'needs_booking', at: null, title: 'Plan uw controle' });
    await s.read({ kind: 'changed_or_cancelled', cancelled, at: '2026-09-23T14:30', received: later });
    expect((await s.items()).map((i) => i[0])).toEqual([null, '2026-09-23T14:30']);
  });

  // "No" gives back the start the owner last saw, however many guesses came in before the answer.
  const guess = (at: string | null, o: Read = {}): Read => ({ kind: 'changed_or_cancelled', at, received: later, ...o });
  test.each<[string, Read[]]>([
    ['one guessed move', [guess('2026-09-30T10:00')]],
    ['a guessed move, sent twice', [guess('2026-09-30T10:00'), guess('2026-09-30T10:00')]],
    ['a move without a date, sent twice', [guess(null), guess(null)]],
    ['two guessed moves', [guess('2026-09-30T10:00'), guess('2026-10-07T11:00')]],
    ['a guessed move, then a guessed cancellation', [guess('2026-09-30T10:00'), guess(null, { cancelled: true })]],
  ])('No after %s restores the appointment', async (_name, mails) => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    for (const m of mails) await s.read(m);
    await answerTaskCheck(s.db, (await s.one()).id, false, NOW);
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open']]);
    expect((await s.keys()).filter((k) => k.startsWith('appointment_soon'))).toEqual([`appointment_soon:${(await s.one()).id}:2026-09-23`]);
  });

  // ── Fix round 3. ──
  const answerNo = async (s: Awaited<ReturnType<typeof setupRef>>) => answerTaskCheck(s.db, (await s.one()).id, false, NOW);
  const reminders = async (s: Awaited<ReturnType<typeof setupRef>>) => (await s.keys()).filter((k) => k.startsWith('appointment_soon'));

  test.each([false, true])('a guess on an edited item does not make it answer to the new day (then a cancellation: %s)', async (cancelled) => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await editTask(s.db, (await s.one()).id, { place: 'Home' }, NOW);
    await s.read(guess('2026-09-30T10:00'));
    expect((await s.one()).needsCheck).toBe(2);
    await answerNo(s);
    await s.read(cancelled ? guess('2026-09-30T10:00', { cancelled: true }) : { at: '2026-09-30T10:00', received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], ['2026-09-30T10:00', cancelled ? 'cancelled' : null, 'open']]);
    expect(await reminders(s)).toContain(`appointment_soon:${(await s.one()).id}:2026-09-23`);
  });

  test.each<[string, Read]>([
    ['the move again in other words', guess('2026-09-30T10:00', { place: 'Elsewhere' })],
    ['a late older move to the old time', { kind: 'changed_or_cancelled', prev: '2026-09-16T09:00', at: '2026-09-23T14:30', received: earlier }],
    ['the old time stated by a doubtful mail', guess('2026-09-30T10:00', { prev: '2026-09-23T14:30', sure: 0.6 })],
  ])('an open guess can still be undone after %s', async (_name, second) => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess('2026-09-30T10:00'));
    await s.read(second);
    expect(await s.one()).toMatchObject({ needsCheck: 2, movedFrom: '2026-09-23T14:30' });
    await answerNo(s);
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open']]);
    expect(await reminders(s)).toEqual([`appointment_soon:${(await s.one()).id}:2026-09-23`]);
  });

  test.each([later, '2026-09-19T10:00:00Z'])('a mail that states the old start confirms the guess (received %s)', async (received) => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess('2026-09-30T10:00'));
    await s.read(guess('2026-09-30T10:00', { prev: '2026-09-23T14:30', received }));
    expect(await s.items()).toEqual([['2026-09-30T10:00', 'changed', 'open']]);
    expect((await s.one()).needsCheck).toBe(0);
  });

  test.each<[string, Read]>([
    ['move', guess('2026-09-30T10:00', { prev: '2026-09-23', sure: 0.6 })],
    ['move that names the new time only', guess('2026-09-23T16:00', { sure: 0.6 })],
    ['cancellation', conf('14:30', { kind: 'changed_or_cancelled', cancelled: true, sure: 0.6, received: later })],
  ])('No after a doubtful %s keeps the appointment', async (_name, mail2) => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(mail2);
    expect((await s.one()).needsCheck).toBe(2);
    await answerNo(s);
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open']]);
    expect(await reminders(s)).toEqual([`appointment_soon:${(await s.one()).id}:2026-09-23`]);
  });

  test('No after a doubtful change gives back the start the item had, not the one the mail stated', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(conf('14:30', { kind: 'changed_or_cancelled', prev: '2026-09-16T09:00', sure: 0.6, received: later }));
    await answerNo(s);
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open']]);
  });

  test('a cancelled appointment is never the one guessed', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(conf('14:30', { kind: 'changed_or_cancelled', cancelled: true, received: later }));
    await s.read(guess('2026-09-30T10:00'));
    expect(await s.items()).toEqual([['2026-09-23T14:30', 'cancelled', 'open'], ['2026-09-30T10:00', 'changed', 'open']]);
  });

  // ── Fix round 4 (sequences.test.ts enumerates the sequences; these are the named ones). ──
  test('a second move without an old day asks, also on an edited item that already has the chip', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess('2026-09-25T10:00', { prev: '2026-09-23T14:30' }));
    await editTask(s.db, (await s.one()).id, { alertMode: '1h' }, NOW);
    await s.read(guess('2026-09-30T10:00'));
    expect(await s.items()).toEqual([['2026-09-25T10:00', 'changed', 'open']]);
    expect(await s.one()).toMatchObject({ needsCheck: 2, mailDay: null });
  });

  test.each<[string, Read]>([
    ['move', { kind: 'changed_or_cancelled', prev: '2026-09-23T14:30', at: '2026-09-30T10:00', sure: 0.6 }],
    ['move that names the old day only', { kind: 'changed_or_cancelled', prev: '2026-09-23', at: '2026-09-30T10:00', sure: 0.6 }],
    ['cancellation', conf('14:30', { kind: 'changed_or_cancelled', cancelled: true, sure: 0.6 })],
  ])('No after a doubtful %s read before the confirmation keeps the appointment', async (_name, doubtful) => {
    const s = await setupRef();
    await s.read({ ...doubtful, received: later });
    expect((await s.one()).needsCheck).toBe(1); // nothing else is known of it yet
    await s.read(conf('14:30', { received: earlier }));
    expect(await s.one()).toMatchObject({ needsCheck: 2, movedFrom: '2026-09-23T14:30' });
    await answerNo(s);
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open']]);
    expect(await reminders(s)).toEqual([`appointment_soon:${(await s.one()).id}:2026-09-23`]);
  });

  test('a doubtful move leaves no new day on an edited item after No', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await editTask(s.db, (await s.one()).id, { place: 'Home' }, NOW);
    await s.read(guess('2026-09-30T10:00', { prev: '2026-09-23T14:30', sure: 0.6 }));
    expect(await s.one()).toMatchObject({ needsCheck: 2, mailDay: null });
    await answerNo(s);
    await s.read({ at: '2026-09-30T10:00', received: later });
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], ['2026-09-30T10:00', null, 'open']]);
  });

  test('a mail with the old start of an earlier move does not answer the question on an edited item', async () => {
    const s = await setupRef();
    const first = guess('2026-09-25T10:00', { prev: '2026-09-23T14:30' });
    await s.read(first);
    await editTask(s.db, (await s.one()).id, { place: 'Home' }, NOW);
    await s.read(guess('2026-09-30T10:00'));
    await s.read(first);
    expect(await s.items()).toHaveLength(1);
    expect((await s.one()).needsCheck).toBe(2);
  });

  test('a reminder of the new time does not vouch for an open guess: it stays after No', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess('2026-09-30T10:00'));
    await s.read({ kind: 'reminder', at: '2026-09-30T10:00', received: later });
    await answerNo(s);
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], ['2026-09-30T10:00', null, 'open']]);
  });

  test('after No to a doubtful cancellation, the older confirmation is added', async () => {
    const s = await setupRef();
    await s.read(conf('14:30', { kind: 'changed_or_cancelled', cancelled: true, sure: 0.6, received: later }));
    await answerNo(s);
    await s.read(conf('14:30', { received: earlier }));
    expect(await s.items()).toEqual([['2026-09-23T14:30', 'cancelled', 'dismissed'], ['2026-09-23T14:30', null, 'open']]);
  });

  // The double a reminder makes while the question is open goes with the answer Yes.
  const NEW_START = '2026-09-30T10:00';
  const answerYes = async (s: Awaited<ReturnType<typeof setupRef>>) => answerTaskCheck(s.db, (await s.one()).id, true, NOW);
  const guessThenReminder = async (o: Read = {}) => {
    const s = await setupRef();
    await s.read(conf('14:30', { place: null, ref: null }));
    await s.read(guess(NEW_START, { place: null, ref: null }));
    const reminder: Read = { kind: 'reminder', at: NEW_START, place: 'Kerkstraat 9', received: '2026-09-19T14:00:00Z', ...o };
    await s.read(reminder);
    expect((await s.items()).map((i) => [i[0], i[2]])).toEqual([[NEW_START, 'open'], [NEW_START, 'open']]);
    return { s, reminder };
  };

  test('Yes removes the double a reminder made: one item with what the double knew, one reminder', async () => {
    const { s, reminder } = await guessThenReminder();
    await answerYes(s);
    expect(await s.items()).toEqual([[NEW_START, 'changed', 'open'], [NEW_START, null, 'dismissed']]);
    const [item, double] = await s.db.select().from(tasks).orderBy(tasks.id);
    expect(item).toMatchObject({ needsCheck: 0, place: 'Kerkstraat 9', bookingRef: 'bk-77' });
    expect(double).toMatchObject({ title: '', place: null, summary: null, mailAt: reminder.received });
    expect(double.sourceRef).not.toBeNull();
    expect(await reminders(s)).toEqual([`appointment_soon:${item.id}:2026-09-30`]);
    await s.read(reminder);
    expect((await s.items()).filter((i) => i[2] === 'open')).toEqual([[NEW_START, 'changed', 'open']]);
    expect(await s.items()).toHaveLength(2);
  });

  // Senders often remind by the day alone.
  const dayOnly: Read = { kind: 'reminder', at: null, due: '2026-09-30', received: '2026-09-19T14:00:00Z' };
  const guessThen = async (...mails: Read[]) => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess(NEW_START));
    for (const m of mails) await s.read(m);
    return s;
  };

  test('Yes also removes a double that names only the day', async () => {
    const s = await guessThen(dayOnly);
    expect(await s.items()).toEqual([[NEW_START, 'changed', 'open'], ['2026-09-30', null, 'open']]);
    await answerYes(s);
    await s.read(dayOnly);
    expect(await s.items()).toEqual([[NEW_START, 'changed', 'open'], ['2026-09-30', null, 'dismissed']]);
    expect(await reminders(s)).toEqual([`appointment_soon:${(await s.one()).id}:2026-09-30`]);
  });

  test('No keeps a double that names only the day', async () => {
    const s = await guessThen(dayOnly);
    await answerNo(s);
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], ['2026-09-30', null, 'open']]);
  });

  test.each<[string, string, string]>([['the same time', NEW_START, 'dismissed'], ['another time', '2026-09-30T14:30', 'open']])('a double by day alone that a later reminder gives %s', async (_name, at, status) => {
    const s = await guessThen(dayOnly, { kind: 'reminder', at, received: '2026-09-19T15:00:00Z' });
    await answerYes(s);
    expect(await s.items()).toEqual([[NEW_START, 'changed', 'open'], [at, null, status]]);
  });

  test('Yes keeps a reminder of another time that day', async () => {
    const s = await guessThen({ kind: 'reminder', at: '2026-09-30T14:30', received: '2026-09-19T14:00:00Z' });
    await answerYes(s);
    expect(await s.items()).toEqual([[NEW_START, 'changed', 'open'], ['2026-09-30T14:30', null, 'open']]);
  });

  test.each([false, true])('a double by day alone swallows no older mail of that day (after No: %s)', async (no) => {
    const s = await guessThen(dayOnly);
    if (no) await answerNo(s);
    await s.read({ at: '2026-09-30T14:30', received: earlier });
    expect((await s.items())[1]).toEqual(['2026-09-30T14:30', null, 'open']);
    await s.read({ at: '2026-09-30T09:00', received: earlier });
    expect((await s.items())[2]).toEqual(['2026-09-30T09:00', null, 'open']);
  });

  // ── Fix round 5: a confident change or cancellation of a start in question counts as the owner's Yes. ──
  const A = '2026-09-23T14:30';
  const LAST = '2026-09-19T15:00:00Z';
  const open = async (s: Awaited<ReturnType<typeof setupRef>>) => (await s.items()).filter((i) => i[2] === 'open').map((i) => i.slice(0, 2)).sort();
  describe.each<[string, Read]>([['reminder', { kind: 'reminder', at: NEW_START, received: '2026-09-19T14:00:00Z' }], ['reminder by day', dayOnly]])('a guessed move and its %s', (_name, reminder) => {
    test('then cancelled: nothing live at the new start, the old one is back with its reminder', async () => {
      const s = await guessThen(reminder);
      const cancel = guess(NEW_START, { cancelled: true, received: LAST });
      await s.read(cancel);
      expect(await open(s)).toEqual([[A, null], [NEW_START, 'cancelled']]);
      expect((await s.db.select().from(tasks)).every((t) => t.needsCheck === 0)).toBe(true);
      const back = (await s.db.select().from(tasks)).find((t) => t.startsAt === A)!;
      expect(await reminders(s)).toEqual([`appointment_soon:${back.id}:2026-09-23`]);
      await s.read(cancel);
      expect(await open(s)).toHaveLength(2);
    });

    test('then moved on: one item at the last start, the old one is back', async () => {
      const s = await guessThen(reminder);
      const on = guess('2026-10-07T10:00', { prev: NEW_START, received: LAST });
      await s.read(on);
      await s.read(on);
      expect(await open(s)).toEqual([[A, null], ['2026-10-07T10:00', 'changed']]);
    });

    test('then confirmed by the old start: one item, nothing at the old start', async () => {
      const s = await guessThen(reminder);
      await s.read(guess(NEW_START, { prev: A, received: LAST }));
      expect(await open(s)).toEqual([[NEW_START, 'changed']]);
      expect(await reminders(s)).toEqual([`appointment_soon:${(await s.one()).id}:2026-09-30`]);
    });
  });

  test.each<[string, Read]>([['cancels', conf('14:30', { kind: 'changed_or_cancelled', cancelled: true, received: LAST })], ['moves', guess('2026-10-07T10:00', { prev: A, received: LAST })]])('No does not bring back an old start that a confident mail %s', async (_name, m) => {
    const s = await guessThen(m);
    await answerNo(s);
    expect((await open(s)).filter((i) => i[0] === A && i[1] === null)).toEqual([]);
  });

  test.each([false, true])('a change without a new time asks when its words are new, and not again (edited: %s)', async (edited) => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess(NEW_START, { prev: A }));
    if (edited) await editTask(s.db, (await s.one()).id, { place: 'Home' }, NOW);
    const login = guess(null, { summary: 'Your appointment has changed, log in' });
    await s.read(login);
    expect(await s.one()).toMatchObject({ needsCheck: 2, startsAt: NEW_START });
    await answerYes(s);
    await s.read(login);
    expect((await s.one()).needsCheck).toBe(0);
    expect(await s.items()).toHaveLength(1);
  });

  test('a mail with the time of a guessed day is its double; Yes gives the item that time', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess(null, { due: '2026-09-30' }));
    await s.read({ kind: 'reminder', at: NEW_START, received: '2026-09-19T14:00:00Z' });
    await answerYes(s);
    expect(await open(s)).toEqual([[NEW_START, 'changed']]);
    expect((await s.one()).dueAt).toBeNull();
  });

  test('a doubtful older move hides no confirmation without asking', async () => {
    const s = await setupRef();
    await s.read({ kind: 'reminder', at: NEW_START, received: LAST });
    await s.read(guess(NEW_START, { prev: A, sure: 0.6, received: '2026-09-19T10:00:00Z' }));
    await s.read(conf('14:30', { received: earlier }));
    expect(await open(s)).toEqual([[A, null], [NEW_START, null]]);
  });

  test('a confident move read after a newer guess moves the start that No gives back', async () => {
    const s = await setupRef();
    await s.read(conf('14:30', { received: earlier }));
    await s.read(guess('2026-10-07T10:00', { received: LAST }));
    await s.read(guess(NEW_START, { prev: A }));
    await answerNo(s);
    expect(await open(s)).toEqual([[NEW_START, null]]);
  });

  test('an older move from the new start does not move the double of an open question: it is added', async () => {
    const s = await guessThen({ kind: 'reminder', at: NEW_START, received: LAST });
    await s.read(guess('2026-10-07T10:00', { prev: NEW_START, received: earlier }));
    expect(await open(s)).toEqual([[NEW_START, null], [NEW_START, 'changed'], ['2026-10-07T10:00', 'changed']]);
  });

  test('the removed double hides no later appointment at its start', async () => {
    const { s } = await guessThenReminder();
    await answerYes(s);
    await s.read({ kind: 'changed_or_cancelled', prev: NEW_START, at: '2026-10-07T10:00', received: '2026-09-19T15:00:00Z' });
    await s.read({ at: NEW_START, received: '2026-09-19T16:00:00Z' });
    expect((await s.items()).filter((i) => i[2] === 'open')).toEqual([['2026-10-07T10:00', 'changed', 'open'], [NEW_START, null, 'open']]);
  });

  test('No keeps the double: two items at their own times', async () => {
    const { s } = await guessThenReminder();
    await answerNo(s);
    expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], [NEW_START, null, 'open']]);
    expect(await reminders(s)).toHaveLength(2);
  });

  test('Yes keeps a double the owner edited', async () => {
    const { s } = await guessThenReminder();
    await editTask(s.db, (await s.db.select().from(tasks).orderBy(tasks.id))[1].id, { notes: 'mine' }, NOW);
    await answerYes(s);
    expect((await s.items()).map((i) => i[2])).toEqual(['open', 'open']);
    expect((await s.one()).place).toBeNull();
  });

  test('Yes also joins an item that was at the new start before the question: one appointment', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read({ at: NEW_START });
    await s.read(guess(NEW_START, { prev: '2026-09-23T14:30', sure: 0.6 }));
    await s.read({ kind: 'reminder', at: NEW_START, received: '2026-09-19T14:00:00Z' });
    await answerYes(s);
    expect(await s.items()).toEqual([[NEW_START, 'changed', 'open'], [NEW_START, null, 'dismissed']]);
  });

  // C10 final review. A 23 Sep 14:30 and C = NEW_START are both known, and then one mail says that A moved to C.
  describe('a confident move to a start where another item stands', () => {
    const toC: Read = { kind: 'changed_or_cancelled', prev: '2026-09-23T14:30', at: NEW_START, received: '2026-09-19T13:00:00Z' };
    const cancelC: Read = { kind: 'changed_or_cancelled', cancelled: true, at: NEW_START, received: '2026-09-19T14:00:00Z' };
    test.each([['BK-77', 'BK-77'], [null, null], ['BK-77', null]])('leaves one item with one reminder; its cancellation leaves none (numbers %s, %s)', async (ref, other) => {
      const s = await setupRef();
      await s.read(conf('14:30', { ref }));
      await s.read({ at: NEW_START, ref: other, received: '2026-09-19T15:00:00Z' });
      await s.read({ ...toC, ref });
      expect(await s.items()).toEqual([[NEW_START, 'changed', 'open'], [NEW_START, null, 'dismissed']]);
      expect((await s.one()).mailAt).toBe('2026-09-19T15:00:00Z'); // the later mail of the two
      expect(await reminders(s)).toHaveLength(1);
      await s.read({ ...cancelC, ref, received: '2026-09-19T16:00:00Z' });
      expect(await s.items()).toEqual([[NEW_START, 'cancelled', 'open'], [NEW_START, null, 'dismissed']]);
      expect(await reminders(s)).toEqual([]);
    });
    test('another number or a cancelled item at that start stays', async () => {
      const numbers = await setupRef();
      await numbers.read(conf('14:30'));
      await numbers.read({ at: NEW_START, ref: 'BK-88' });
      await numbers.read(toC);
      expect((await numbers.items()).map((i) => i[2])).toEqual(['open', 'open']);
      const gone = await setupRef();
      await gone.read(conf('14:30'));
      await gone.read({ at: NEW_START });
      await gone.read({ ...cancelC, received: '2026-09-19T12:00:00Z' });
      await gone.read(toC);
      expect(await gone.items()).toEqual([[NEW_START, 'changed', 'open'], [NEW_START, 'cancelled', 'open']]);
    });
    // The sheet saves every field, so the start is in the patch when the owner only added a note.
    test.each([['a note', { notes: 'mine' }], ['the sheet with a note', { startsAt: NEW_START, notes: 'mine' }]])('of an item the owner edited (%s) and the moved one the edited one stays, with what it lacked', async (_, patch) => {
      const s = await setupRef();
      await s.read(conf('14:30', { place: 'Kerkstraat 1' }));
      await s.read({ at: NEW_START, ref: null, place: null });
      await editTask(s.db, 2, patch, NOW);
      await s.read(toC);
      expect(await s.items()).toEqual([[NEW_START, 'changed', 'dismissed'], [NEW_START, 'changed', 'open']]);
      expect((await s.db.select().from(tasks).orderBy(tasks.id))[1]).toMatchObject({ notes: 'mine', place: 'Kerkstraat 1', bookingRef: 'bk-77', mailAt: toC.received, movedFrom: '2026-09-23T14:30', needsCheck: 0 });
      expect(await reminders(s)).toHaveLength(1);
      const two = await s.db.select().from(tasks);
      await s.read(toC);
      await s.read(conf('14:30')); // an older mail about the old start
      expect((await s.db.select().from(tasks)).map((t) => ({ ...t, updatedAt: 0 }))).toEqual(two.map((t) => ({ ...t, updatedAt: 0 })));
      await s.read(cancelC);
      expect((await s.items())[1]).toEqual([NEW_START, 'cancelled', 'open']);
      expect(await reminders(s)).toEqual([]);
    });
    test.each([['another day', '2026-09-29T10:00'], ['another time of that day', '2026-09-30T16:00']])('an appointment of %s that the owner moved to that start by hand stays beside it', async (_, start) => {
      const s = await setupRef();
      await s.read(conf('14:30', { ref: null }));
      await s.read({ at: start, ref: null });
      await editTask(s.db, 2, { startsAt: NEW_START }, NOW);
      await s.read({ ...toC, ref: null });
      expect(await s.items()).toEqual([[NEW_START, 'changed', 'open'], [NEW_START, null, 'open']]);
      expect(await reminders(s)).toHaveLength(2);
    });
    test('a move that asks joins nothing until Yes', async () => {
      const s = await setupRef();
      await s.read(conf('14:30'));
      await s.read({ at: NEW_START });
      await s.read({ ...toC, sure: 0.6 });
      expect((await s.items()).map((i) => i[2])).toEqual(['open', 'open']);
      await answerNo(s);
      expect(await s.items()).toEqual([['2026-09-23T14:30', null, 'open'], [NEW_START, null, 'open']]);
    });
  });

  test('Yes fills nothing the owner left empty on an edited item', async () => {
    const { s } = await guessThenReminder();
    await editTask(s.db, (await s.one()).id, { notes: 'mine' }, NOW);
    await answerYes(s);
    expect((await s.items()).map((i) => i[2])).toEqual(['open', 'dismissed']);
    expect(await s.one()).toMatchObject({ place: null, notes: 'mine', bookingRef: 'bk-77' });
  });

  test.each([['moves it on to 7 Oct', { at: '2026-10-07T10:00' }, ['2026-10-07T10:00', 'changed']], ['cancels it', { at: null, cancelled: true }, [NEW_START, 'cancelled']]])('a mail that names no day and %s finds the one appointment ahead beside its double; No still gives back the first start', async (_, says, want) => {
    const { s } = await guessThenReminder();
    await s.read({ kind: 'changed_or_cancelled', received: '2026-09-19T16:00:00Z', ...says });
    expect(await s.items()).toEqual([[...want, 'open'], [NEW_START, null, 'open']]);
    expect((await s.one()).needsCheck).toBe(2);
    await answerNo(s);
    expect((await s.items())[0]).toEqual(['2026-09-23T14:30', null, 'open']);
  });

  test('Yes to a move and then a cancellation takes the double too: no reminder is left; a booking made after it stays', async () => {
    const { s } = await guessThenReminder();
    await s.read({ kind: 'changed_or_cancelled', at: null, cancelled: true, received: '2026-09-19T16:00:00Z' });
    await answerYes(s);
    expect(await s.items()).toEqual([[NEW_START, 'cancelled', 'open'], [NEW_START, null, 'dismissed']]);
    expect(await reminders(s)).toEqual([]);
    await s.read({ at: NEW_START, ref: null, received: '2026-09-19T17:00:00Z' });
    expect((await s.items())[2]).toEqual([NEW_START, null, 'open']);
  });

  // From the sequence test at 3 mails.
  test('a doubtful move beside a cancelled appointment asks on its own item, so No leaves the cancellation', async () => {
    const s = await setupRef();
    await s.read({ at: NEW_START });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, at: NEW_START, received: '2026-09-19T12:00:00Z' });
    await s.read({ kind: 'changed_or_cancelled', prev: '2026-09-23T14:30', at: NEW_START, sure: 0.6, received: '2026-09-19T13:00:00Z' });
    expect(await s.items()).toEqual([[NEW_START, 'cancelled', 'open'], [NEW_START, 'changed', 'open']]);
    await answerTaskCheck(s.db, 2, false, NOW);
    expect(await s.items()).toEqual([[NEW_START, 'cancelled', 'open'], [NEW_START, 'changed', 'dismissed']]);
    expect(await reminders(s)).toEqual([]);
  });

  test('an edited item moved from "23 Sep" keeps the time it had: a move of another appointment of that day is not its own', async () => {
    const s = await setupRef();
    await s.read({ at: '2026-09-23T15:00', ref: null });
    await editTask(s.db, 1, { startsAt: '2026-09-23T15:00', notes: 'mine' }, NOW);
    await s.read({ kind: 'changed_or_cancelled', prev: '2026-09-23', at: NEW_START, ref: null, received: '2026-09-19T12:00:00Z' });
    expect(await s.one()).toMatchObject({ change: 'changed', mailDay: NEW_START, movedFrom: '2026-09-23T15:00' });
    await s.read({ kind: 'changed_or_cancelled', prev: '2026-09-23T10:00', at: '2026-10-07T10:00', ref: null, received: '2026-09-19T13:00:00Z' });
    expect(await s.items()).toEqual([['2026-09-23T15:00', 'changed', 'open'], ['2026-10-07T10:00', 'changed', 'open']]);
    expect((await s.one()).mailDay).toBe(NEW_START);
  });

  test('a move takes the item that stands on its old start before an edited one that only came from that day', async () => {
    const s = await setupRef();
    await s.read({ kind: 'changed_or_cancelled', prev: '2026-09-23', at: '2026-10-07T10:00', ref: null });
    await editTask(s.db, 1, { startsAt: '2026-10-07T10:00', notes: 'mine' }, NOW);
    await s.read({ at: '2026-09-23T10:00', ref: null, received: '2026-09-19T12:00:00Z' });
    await s.read({ kind: 'changed_or_cancelled', prev: '2026-09-23T10:00', at: NEW_START, ref: null, received: '2026-09-19T13:00:00Z' });
    expect(await s.items()).toEqual([['2026-10-07T10:00', 'changed', 'open'], [NEW_START, 'changed', 'open']]);
  });

  test('a confident move back to the old start of an open question: the item itself goes back, nothing is made beside it', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess(NEW_START, { prev: '2026-09-23T14:30', sure: 0.6 }));
    await s.read({ kind: 'changed_or_cancelled', prev: NEW_START, at: '2026-09-23T14:30', received: '2026-09-19T16:00:00Z' });
    expect(await s.items()).toEqual([['2026-09-23T14:30', 'changed', 'open']]);
    expect((await s.one()).needsCheck).toBe(0);
  });

  test('the old start gets its item before the question is cleared: a run stopped in between loses neither', async () => {
    const s = await setupRef();
    await s.read(conf('14:30'));
    await s.read(guess(NEW_START, { prev: '2026-09-23T14:30', sure: 0.6 }));
    const order: string[] = [];
    const [insert, update] = [taskRepo.insertTask, taskRepo.updateTask];
    const spies = [
      jest.spyOn(taskRepo, 'insertTask').mockImplementation(async (db, t) => { order.push(`insert ${t.startsAt}`); return insert(db, t); }),
      jest.spyOn(taskRepo, 'updateTask').mockImplementation(async (db, id, patch, now) => { if (patch.needsCheck === 0) order.push('clear'); return update(db, id, patch, now); }),
    ];
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, at: NEW_START, received: '2026-09-19T16:00:00Z' });
    spies.forEach((x) => x.mockRestore());
    expect(order.slice(0, 2)).toEqual(['insert 2026-09-23T14:30', 'clear']);
    expect(await s.items()).toEqual([[NEW_START, 'cancelled', 'open'], ['2026-09-23T14:30', null, 'open']]);
  });

  test('an item that only a doubtful mail had made is settled too by a mail that cancels its start, and joined with another there', async () => {
    const s = await setupRef();
    const row = { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Visit', summary: null, sender: 'care@dentist.nl', startsAt: NEW_START, endsAt: null, dueAt: null, place: null, urgency: 0, confidence: 0.6, createdAt: 't', sourceRef: null, bookingRef: 'bk-77', mailAt: '2026-09-18T08:00:00Z' } as const;
    await insertTask(s.db, { ...row, needsCheck: 1, change: 'changed', movedFrom: '2026-09-23T14:30' });
    await insertTask(s.db, { ...row, needsCheck: 0, change: null });
    await s.read({ kind: 'changed_or_cancelled', cancelled: true, at: NEW_START });
    expect(await s.items()).toEqual([[NEW_START, 'cancelled', 'open'], [NEW_START, null, 'dismissed']]);
    expect((await s.one()).needsCheck).toBe(0);
  });

  test('a repeat after two items at one start became one adds nothing', async () => {
    const s = await setupRef();
    const reminder: Read = { kind: 'reminder', at: NEW_START };
    const move2 = guess(NEW_START, { prev: '2026-09-23T14:30' });
    await s.read(reminder);
    await s.read(conf('14:30'));
    await s.read(move2);
    const two = await s.items();
    expect(two).toEqual([[NEW_START, null, 'dismissed'], [NEW_START, 'changed', 'open']]); // the move joined them
    await s.read(move2);
    await s.read({ ...reminder, received: later });
    expect(await s.items()).toEqual(two);
  });

  test('a doubtful repeat of a cancellation does not ask, so No cannot bring the appointment back', async () => {
    const s = await setupRef();
    const cancel = conf('14:30', { kind: 'changed_or_cancelled', cancelled: true, received: later });
    await s.read(conf('14:30'));
    await s.read(cancel);
    await s.read({ ...cancel, sure: 0.6, summary: 'In other words' });
    expect(await s.items()).toEqual([['2026-09-23T14:30', 'cancelled', 'open']]);
    expect((await s.one()).needsCheck).toBe(0);
  });
});

// C10 final review: a run reads newest first, and saves in order of arrival, so what the last mail says of an appointment holds.
describe('one run saves its appointment mails in order of arrival', () => {
  const A = '2026-09-23T14:30';
  const C = '2026-09-30T10:00';
  type Says = { kind?: string; at?: string | null; prev?: string; cancelled?: boolean; sure?: number };
  const confirm = (at: string): Says => ({ at });
  const moveAtoC: Says = { kind: 'changed_or_cancelled', prev: A, at: C };
  const cancel = (at: string): Says => ({ kind: 'changed_or_cancelled', at, cancelled: true });
  async function world() {
    const { db } = await setupTriage();
    await upsertSender(db, { addressPattern: 'care@dentist.nl', displayName: 'Dentist', kindHint: null, status: 'active', seeded: 0 }, 't'); // listed with the payment mails
    let n = 0;
    const { onTaskSaved } = require('@/services/alerts/tasks') as typeof import('@/services/alerts/tasks');
    const onTask = jest.fn(onTaskSaved);
    /** One sync over these mails, given in order of arrival (an hour apart; `same`: at one time) and listed newest first. */
    const run = async (says: Says[], o: { same?: boolean; deps?: object; more?: MailMessage[]; provider?: (p: MailProvider) => MailProvider } = {}) => {
      const bySubject = new Map(says.map((s) => [`m${++n}`, s]));
      const mails = [...bySubject.keys()].map((id) => mail(id, 'care@dentist.nl', id, 'x'));
      mails.forEach((m, i) => { m.receivedAt = new Date(Date.parse('2026-09-18T08:00:00Z') + (n - mails.length + (o.same ? 0 : i)) * 3600_000).toISOString(); });
      const { provider } = mailbox([...mails.reverse(), ...(o.more ?? [])]);
      const fetchImpl = (async (_u: string, init: { body: string }) => {
        const s = bySubject.get(/SUBJECT: (\w+)/.exec(JSON.parse(init.body).messages[1].content)![1])!;
        const reply = { ...TASK, title: 'Visit', summary: null, startsAt: s.at ?? null, previousStartsAt: s.prev ?? null, cancelled: !!s.cancelled, reference: null };
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(reply) } }] }) };
      }) as unknown as typeof fetch;
      const triageFetch = jev(Object.fromEntries([...bySubject].map(([id, s]) => [id, { appointment: [s.kind ?? 'new', s.sure ?? 0.9] as [string, number] }]))).f;
      return syncMail(db, await fresh(db), NOW, { provider: o.provider ? o.provider(provider) : provider, tokenFor, fetchImpl, triageFetch, onTask, ...o.deps });
    };
    const open = async () => (await db.select().from(tasks).orderBy(tasks.id)).filter((t) => t.status === 'open').map((t) => [t.startsAt, t.change]);
    const keys = async () => (await db.select().from(alerts)).map((a) => a.dedupeKey).sort();
    return { db, run, open, keys, onTask };
  }

  test('A known, then moved to C and cancelled at C: nothing is live at C and no reminder is left', async () => {
    const w = await world();
    await w.run([confirm(A)]);
    await w.run([moveAtoC, cancel(C)]);
    expect(await w.open()).toEqual([[C, 'cancelled']]);
    expect((await w.keys()).filter((k) => k.startsWith('appointment_soon'))).toEqual([]);
  });

  test.each([['the confirmation first', [confirm(C), moveAtoC]], ['the move first', [moveAtoC, confirm(C)]]])('A known, then C confirmed and A moved to C, %s: one item at C', async (_, says) => {
    const w = await world();
    await w.run([confirm(A)]);
    await w.run(says);
    expect(await w.open()).toEqual([[C, 'changed']]);
    expect((await w.keys()).filter((k) => k.startsWith('appointment_soon'))).toHaveLength(1);
  });

  test('two mails of one time are saved in the reverse of the listing, which is newest first', async () => {
    const w = await world();
    await w.run([confirm(A)]);
    await w.run([moveAtoC, cancel(C)], { same: true });
    expect(await w.open()).toEqual([[C, 'cancelled']]);
  });

  test('confirmed and cancelled within 48 hours in one run: no urgent alert; each item is looked at once, after all saves', async () => {
    const w = await world();
    const soon = '2026-09-21T09:00';
    const r = await w.run([confirm(soon), cancel(soon)]);
    expect(await w.open()).toEqual([[soon, 'cancelled']]);
    expect(await w.keys()).toEqual([]);
    expect(w.onTask).toHaveBeenCalledTimes(1);
    expect(r.tasks).toBe(2);
  });

  const order = { ...fx('bol-order').message, receivedAt: '2026-09-12T08:00:00Z' };
  test('the token goes in the payment path after two mails were read: both are saved, and the error goes on', async () => {
    const w = await world();
    const broken = (p: MailProvider): MailProvider => ({ ...p, getMessage: async (t, id) => { if (id === order.id) throw new MailAuthError('gmail_api'); return p.getMessage(t, id); } });
    await expect(w.run([confirm(A), confirm(C)], { more: [order], provider: broken })).rejects.toThrow(MailAuthError);
    expect(await w.open()).toEqual([[A, null], [C, null]]);
    expect((await rows(w.db)).filter((m) => m.id !== order.id).every((m) => m.triaged)).toBe(true);
    expect(w.onTask).toHaveBeenCalledTimes(2);
  });

  test('once no more mail can be triaged the list is saved at once, before the slow payment mails that follow', async () => {
    const w = await world();
    let clock = 0;
    let savedBefore = -1;
    const slow = (p: MailProvider): MailProvider => ({ ...p, getMessage: async (t, id) => { if (id === order.id) savedBefore = (await w.open()).length; else clock = 60_000; return p.getMessage(t, id); } });
    await w.run([confirm(A)], { more: [order], provider: slow, deps: { clock: () => clock } });
    expect(savedBefore).toBe(1);
  });

  test('a mail counts as triaged only once it is saved; a save that fails is marked too and does not stop the others', async () => {
    const w = await world();
    const seen: boolean[] = [];
    const real = taskRepo.insertTask;
    const spy = jest.spyOn(taskRepo, 'insertTask').mockImplementation(async (db, t) => {
      seen.push((await rows(w.db)).find((m) => m.id === (t.startsAt === A ? 'm1' : 'm2'))!.triaged);
      if (t.startsAt === A) throw new Error('disk full');
      return real(db, t);
    });
    await w.run([confirm(A), confirm(C)]);
    spy.mockRestore();
    expect(seen).toEqual([false, false]);
    expect(await w.open()).toEqual([[C, null]]);
    expect((await rows(w.db)).every((m) => m.triaged)).toBe(true);
  });
});

// C10 final review: "Dentist 23 Sep 14:30", the owner fills in a note, and the dentist confirms a second visit that day.
describe('an item the owner edited and another time of its day', () => {
  const FROM = 'care@dentist.nl';
  async function edited(patch: Parameters<typeof editTask>[2], mailDay?: string) {
    const { db } = await setupTriage();
    const id = (await insertTask(db, { source: 'mail', mailMessageId: null, kind: 'appointment', title: 'Visit', summary: null, sender: FROM, startsAt: '2026-09-23T14:30', endsAt: null, dueAt: null, place: null, urgency: 0, confidence: 0.9, needsCheck: 0, change: null, createdAt: 't', sourceRef: null, mailAt: '2026-09-18T08:00:00Z' }))!;
    await editTask(db, id, patch, NOW);
    if (mailDay) await db.update(tasks).set({ mailDay }).where(eq(tasks.id, id));
    let n = 0;
    const read = async (kind: string, o: object, sure = 0.9) => {
      const m = mail(`e${++n}`, FROM, `e${n}`, 'x', { receivedAt: `2026-09-19T0${n}:00:00Z` });
      await syncMail(db, await fresh(db), NOW, { provider: mailbox([m]).provider, tokenFor, fetchImpl: model({ ...TASK, title: 'Visit', place: null, summary: null, reference: null, ...o }).f, triageFetch: jev({ [m.subject]: { appointment: [kind, sure] } }).f });
    };
    const items = async () => (await db.select().from(tasks).orderBy(tasks.id)).map((t) => [t.startsAt, t.change, t.mailDay]);
    return { db, id, read, items };
  }
  // The sheet saves every field, so the start is in the patch even when the owner only added a note.
  const note = { startsAt: '2026-09-23T14:30', dueAt: null, notes: 'bring card' };
  const moved = { startsAt: '2026-09-24T09:00' };

  test.each([['a note', note, '2026-09-23T14:30'], ['another start', moved, '2026-09-24T09:00']])('after %s, a confirmation at another time is its own item, a repeat of the first is not', async (_, patch, start) => {
    const e = await edited(patch);
    await e.read('new', { startsAt: '2026-09-23T16:00' });
    await e.read('reminder', { startsAt: '2026-09-23T14:30' });
    expect(await e.items()).toEqual([[start, null, '2026-09-23T14:30'], ['2026-09-23T16:00', null, null]]);
    await e.read('changed_or_cancelled', { startsAt: '2026-09-23T14:30', cancelled: true });
    expect(await e.items()).toEqual([[start, 'cancelled', '2026-09-23T14:30'], ['2026-09-23T16:00', null, null]]);
  });

  test('a row stored with the day alone takes any time of that day, as before, and learns the time a change mail names', async () => {
    const e = await edited(moved, '2026-09-23');
    await e.read('new', { startsAt: '2026-09-23T16:00' });
    expect(await e.items()).toEqual([['2026-09-24T09:00', null, '2026-09-23']]);
    await e.read('changed_or_cancelled', { startsAt: '2026-09-25T11:00', previousStartsAt: '2026-09-23T14:30' });
    expect(await e.items()).toEqual([['2026-09-24T09:00', 'changed', '2026-09-25T11:00']]);
    await e.read('new', { startsAt: '2026-09-25T15:00' });
    expect(await e.items()).toHaveLength(2);
  });

  test('a repeat of a change on a row with the day alone says nothing again; it only learns the time', async () => {
    const e = await edited(moved);
    const change = { startsAt: '2026-09-25T11:00', previousStartsAt: '2026-09-23T14:30' };
    await e.read('changed_or_cancelled', change);
    await e.db.update(tasks).set({ mailDay: '2026-09-25' });
    const before = await e.db.select().from(alerts);
    await e.read('changed_or_cancelled', change);
    expect(await e.items()).toEqual([['2026-09-24T09:00', 'changed', '2026-09-25T11:00']]);
    expect(await e.db.select().from(alerts)).toEqual(before);
    await e.read('changed_or_cancelled', { startsAt: null, dueAt: '2026-09-25', previousStartsAt: '2026-09-23T14:30' });
    expect((await e.items())[0][2]).toBe('2026-09-25T11:00'); // a mail with the day alone does not take the time away
  });

  test('No to a second change keeps the chip that tells of the first: the item stands where the owner has it', async () => {
    const e = await edited(note);
    await e.read('changed_or_cancelled', { startsAt: '2026-09-30T10:00', previousStartsAt: '2026-09-23T14:30' });
    await e.read('changed_or_cancelled', { startsAt: '2026-10-02T10:00' });
    expect((await e.db.select().from(tasks))[0].needsCheck).toBe(2);
    await answerTaskCheck(e.db, e.id, false, NOW);
    expect(await e.items()).toEqual([['2026-09-23T14:30', 'changed', '2026-09-30T10:00']]);
  });

  test('No to the only change of an edited item takes its chip away', async () => {
    const e = await edited(moved);
    await e.read('changed_or_cancelled', { startsAt: '2026-10-02T10:00' });
    await answerTaskCheck(e.db, e.id, false, NOW);
    expect(await e.items()).toEqual([['2026-09-24T09:00', null, '2026-09-23T14:30']]);
  });
});
