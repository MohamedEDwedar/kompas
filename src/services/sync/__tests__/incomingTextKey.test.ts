import { makeTestDb } from '@/data/__tests__/testDb';
import { asc } from 'drizzle-orm';
import { insertConnection } from '@/data/repos/bankConnections';
import { insertMailAccount, upsertSender } from '@/data/repos/mail';
import { insertReceipt } from '@/data/repos/receipts';
import { setSetting } from '@/data/repos/settings';
import { accounts, commitments, mailSenders, settings, shareMembers, tasks, textTranslations, transactions } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { seedTaxonomy } from '@/data/seed';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { BankAggregator, BankTransaction } from '@/integrations/bank/types';
import { fakeClassifierFetch } from '@/integrations/classifier/testing';
import { setTaskConfig } from '@/integrations/model';
import { mailbox, orderMail } from '@/test-utils/mailFixture';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';
import { switchOn } from '@/test-utils/translationOn';

// Incoming texts are translated only once the owner turned that on (S-52). The owner has had a key of an AI model all along, so a
// whole sync of the real app, with a bank, a mailbox, the owner's model and the classifier set up and every kind of text there
// is, must ask nobody anything more than it did before the step existed. Every name is made up.
type Db = ReturnType<typeof makeTestDb>['db'];
let mockDb: Db;
// The orchestrator keeps the database it was made with: each world hands it another one through this.
const mockHandle = new Proxy({}, { get: (_t, p) => { const v = (mockDb as unknown as Record<PropertyKey, unknown>)[p]; return typeof v === 'function' ? v.bind(mockDb) : v; } });
jest.mock('@/data/db', () => ({ getDb: () => mockHandle }));
let mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
let mockAggregator: BankAggregator;
jest.mock('@/integrations/bank/credentials', () => ({ aggregatorFromStore: async () => mockAggregator }));
jest.mock('@/integrations/backup/BackupService', () => ({ maybeBackup: async () => 'skipped' }));
jest.mock('@/platform/registry', () => ({ ...jest.requireActual('@/platform/registry'), notifications: () => ({ ensurePermission: async () => false, permissionState: async () => 'denied', ensureChannels: async () => {}, cancelAllKompas: async () => {}, schedule: async () => 'x', list: async () => [], onTap: () => () => {} }) }));
let mockMail: ReturnType<typeof mailbox>;
jest.mock('@/integrations/mail/sync', () => {
  const actual = jest.requireActual('@/integrations/mail/sync');
  return { ...actual, runMailStep: (db: unknown, now: Date, o: object) => actual.runMailStep(db, now, { ...o, provider: mockMail.provider, tokenFor: mockMail.tokenFor }) };
});
// The step itself, the real one, or none: the app as it was before.
let mockStep = true;
const mockRuns: Promise<unknown>[] = [];
jest.mock('@/services/translate/step', () => {
  const actual = jest.requireActual('@/services/translate/step');
  return { translateIncoming: (db: unknown, o: object) => { const r = mockStep ? actual.translateIncoming(db, o) : Promise.resolve({ stored: 0 }); mockRuns.push(r); return r; } };
});
import { useSession } from '@/state/session';
import { resetSyncThrottle, runAppSync } from '../appSync';

const NOW = new Date('2026-11-20T10:00:00Z');
const FAKE_ONLY = ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as const;
beforeAll(() => { jest.useFakeTimers({ now: NOW, doNotFake: [...FAKE_ONLY] }); });
afterAll(() => { jest.useRealTimers(); });

const booked = (n: number, over: Partial<BankTransaction>): BankTransaction => ({ reference: `r${n}`, amountCents: -1000 - n, currency: 'EUR', booked: true, bookingDate: '2026-11-1' + (n % 9), valueDate: null, counterpartyName: null, counterpartyIban: null, remittance: [], bankCode: null, ...over });
const BANK = [
  booked(1, { counterpartyName: 'Verhuurder Zuid B.V.', counterpartyIban: 'NL44RABO0123456789', remittance: ['SEPA Overboeking', 'IBAN: NL44RABO0123456789', 'Naam: Verhuurder Zuid B.V.', 'Omschrijving: Huur november'] }),
  booked(2, { counterpartyName: 'Kees Voorbeeld', counterpartyIban: 'NL12ABNA0123456789', remittance: ['SEPA Overboeking', 'IBAN: NL12ABNA0123456789', 'Naam: Kees Voorbeeld', 'Omschrijving: Cadeau verjaardag'] }),
  booked(3, { counterpartyName: 'Anna Bakker', counterpartyIban: 'NL54INGB0000000503', amountCents: -80000, remittance: ['SEPA Overboeking', 'IBAN: NL54INGB0000000503', 'Naam: Anna Bakker', 'Omschrijving: Huur garage november'] }),
  booked(4, { remittance: ['BEA, Betaalpas', 'DORPSWINKEL 12,PAS123', 'NR:8H2K3L, 13.11.26/14:31', 'VEGHEL'] }),
];

/** The app with everything set up (`key`: Google's too) and the switch as the owner left it; `requests`: what left the phone, address and body. */
async function world(o: { step: boolean; key?: boolean; on?: 'model' | 'google' }) {
  const { db } = makeTestDb();
  mockDb = db;
  mockStep = o.step;
  mockRuns.length = 0;
  mockKeys = new Map([['typesafe', 'T-KEY'], ['deepseek', 'M-KEY'], ...(o.key ? [['google-translate', 'G-KEY'] as [string, string]] : [])]);
  useSession.setState({ lang: 'en' });
  await seedTaxonomy(db);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  await setSetting(db, 'payday', 25);
  if (o.key) await setSetting(db, 'translate.keyState', 'works');
  if (o.on) await switchOn(db, o.on);
  await db.insert(shareMembers).values({ id: 'a', name: 'Noor', color: 'c1', publicKey: 'k', joinedAt: 't' });
  const connectionId = await insertConnection(db, { aggregator: 'fake', aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil: '2027-01-01T00:00:00Z', sessionIdRef: 's' });
  await db.insert(accounts).values({ provider: 'fake', externalId: 'acct-1', iban: 'NL00ABNA0000000001', name: 'Betaalrekening', connectionId, createdAt: 't' });
  // A fixed cost paid to a person: the one payment to a person whose text may ever go.
  await db.insert(commitments).values({ label: 'Garage', amountCents: 80000, cadence: 'monthly', dueDay: 13, categoryId: (await categoryIdByKey(db, CATEGORY_KEY.other))!, confirmed: 1, active: 1, merchantKey: 'iban:NL54INGB0000000503' });
  mockAggregator = { id: 'fake', transactions: async () => ({ items: BANK, cursor: null }), balances: async () => [{ type: 'closing_booked', cents: 100000 }] } as unknown as BankAggregator;
  await insertMailAccount(db, { provider: 'gmail_api', address: 'a@b.nl', display: 'a', status: 'connected', secretRef: 's', createdAt: 't' });
  await upsertSender(db, { addressPattern: 'noreply@shop.nl', displayName: 'Shop', kindHint: 'purchase', status: 'active', seeded: 1 }, 't');
  await db.update(mailSenders).set({ status: 'active' });
  mockMail = mailbox([orderMail({ day: '2026-11-15', items: [{ name: 'Zwarte leren jas', qty: 1, unit_price_cents: 10000, line_total_cents: 10000, discount_cents: 0 }] })]);
  await insertReceipt(db, { source: 'ah', externalId: 'r1', merchant: 'Dorpswinkel', store: null, purchasedAt: '2026-11-14', totalCents: 250, imagePath: null, rawJson: null, rawSource: null, checkNote: null }, [{ name: 'Verse volle melk', qty: 1, unitPriceCents: 250, lineTotalCents: 250, discountCents: 0 }]);
  await db.insert(tasks).values({ source: 'mail', kind: 'appointment', title: 'Gesprek met juf Marieke', summary: 'Tienminutengesprek', sender: 'school@b.nl', startsAt: '2026-11-25T10:30', confidence: 0.9, createdAt: 't' });
  const requests: string[] = [];
  const others = fakeClassifierFetch(() => ({}), mockMail.fetchImpl);
  const translators = translateFetch({ model: (items) => items.map((i) => ({ id: i.id, text: `${i.ORIGINAL}.` })) }, newCalls(), others);
  const forThem = (url: string, body: string) => url.includes('translation') || body.includes('MACHINE'); // the service, and the question to the model
  global.fetch = (async (url: string, init?: RequestInit) => { requests.push(`${init?.method ?? 'GET'} ${String(url)} ${String(init?.body ?? '')}`); return (forThem(String(url), String(init?.body)) ? translators : others)(url, init as RequestInit); }) as unknown as typeof fetch;
  const sync = async () => {
    resetSyncThrottle();
    const s = await runAppSync('manual');
    await Promise.allSettled(mockRuns);
    await new Promise((r) => setImmediate(r));
    return s;
  };
  return { db, sync, requests };
}

test.each([[false], [true]])('before the owner turned it on (a key of Google that works: %s) a whole sync sends not one request more than before, and nothing is written about a text', async (key) => {
  const before = await world({ step: false });
  for (let i = 0; i < 2; i++) await before.sync();
  const now = await world({ step: true, key });
  const first = await now.sync();
  await now.sync();

  // The sync did its work: the bank and the mail came in, and the model and the classifier were asked.
  expect(first.steps.filter((s) => s.status === 'error')).toEqual([]);
  const rows = await now.db.select().from(transactions).orderBy(asc(transactions.id));
  expect(rows.filter((r) => r.source === 'fake').map((r) => [r.counterpartyName, r.commitmentId != null])).toEqual([['Verhuurder Zuid B.V.', false], ['Kees Voorbeeld', false], ['Anna Bakker', true], [null, false]]);
  expect(now.requests.length).toBeGreaterThan(0);

  expect(now.requests).toEqual(before.requests);
  expect(await now.db.select().from(textTranslations)).toEqual([]);
  expect(rows.map((r) => r.textSource)).toEqual(rows.map(() => null));
  expect((await now.db.select().from(settings)).map((s) => s.key).filter((k) => k.startsWith('translate.'))).toEqual(key ? ['translate.keyState'] : []);
});

test.each(['model', 'google'] as const)('the same sync once it is on does send texts, so the comparison above notices one (%s)', async (engine) => {
  const before = await world({ step: false });
  await before.sync();
  const now = await world({ step: true, key: true, on: engine });
  await now.sync();
  expect(now.requests.slice(0, before.requests.length)).toEqual(before.requests);
  const more = now.requests.slice(before.requests.length);
  // Google hears of nothing unless the owner chose it; the classifier neither.
  expect(more.some((r) => /translation\./.test(r.split(' ')[1]))).toBe(engine === 'google');
  if (engine === 'model') expect(new Set(more.map((r) => r.split(' ')[1]))).toEqual(new Set(['https://api.deepseek.com/v1/chat' + '/completions']));
  const all = more.join('\n');
  expect(all).toContain('Huur november'); // the company, and with a word less the fixed cost
  expect(all).toContain('Zwarte leren jas');
  expect(all).toContain('Tienminutengesprek');
  expect(all).not.toMatch(/Cadeau|Voorbeeld|Bakker|Marieke|Noor\b|NL\d{2}|80000/);
});
