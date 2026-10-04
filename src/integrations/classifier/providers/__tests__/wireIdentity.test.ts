import fs from 'node:fs';
import path from 'node:path';
import { buildBatch, classify, type Batch } from '@/integrations/classifier';
import { TEST_REQUEST } from '@/hooks/useTriageSettings';
import { categoryQuestion, creditQuestion, itemQuestion, providerQuestion, subcategoryQuestion } from '@/integrations/ai/classifyQuestions';
import { ADVICE_QUESTION, LANGUAGE_QUESTION } from '@/integrations/llm/guardQuestions';
import { CHANGE_QUESTION as CHAT_CHANGE_QUESTION, INTENT_QUESTION } from '@/integrations/llm/chatQuestions';
import { methodQuestion, refundQuestion } from '@/integrations/mail/extractQuestions';
import { kindHintQuestion, transactionalQuestion } from '@/integrations/mail/senderQuestions';
import { CHANGE_QUESTION, TRIAGE_QUESTIONS } from '@/integrations/mail/triageQuestions';
import { productQuestion } from '@/integrations/receipts/productQuestions';
import { contractQuestion, kindQuestion } from '@/services/recurring/recurringQuestions';
import { equivalenceQuestion, listWordQuestion } from '@/services/shopping/shoppingQuestions';
import { LABEL_EXCLUDED, labelQuestion, matchQuestion, nameQuestion, payeeTypeQuestion } from '@/services/stores/storeQuestions';
import { wishQuestion } from '@/services/wishes/wishQuestions';
import taxonomy from '@/data/seed/taxonomy.json';

// Byte identity (classifier layer restructure): for a representative request from every questions file, the exact
// HTTP request TypeSafe Jev receives — URL, method, headers and the body string — as captured from the code before
// the restructure (__fixtures__/wire-requests.json, taken from the old client). The questions are now neutral and go
// through classify() and the Jev adapter; a change here changes what Jev reads.

const FIXTURE = path.join(__dirname, '../__fixtures__/wire-requests.json');
const KEY = 'ts-key';

// Winkels' store questions (storeAi.ts): the four requests refineStores sent for origin/main's storeAi test fixture
// (`shops()`), captured from the old client before the move onto classify(). The label options are the seeded
// categories a store can have, in seed order, as refineStores builds them.
const labelOptions = taxonomy.filter((c) => (c.kind === 'variable' || c.kind === 'fixed') && !LABEL_EXCLUDED.has(c.key)).map((c) => ({ key: c.key, label: c.name }));
const storeSide = (name: string, date: string, amount: number) => ({ name, sources: ['bank'], category: 'Verzorging', sample: { date, amount } });

const LIST_WORD_FACTS = [{ name: 'Halfvolle melk', unit: 'l', lastStore: 'Albert Heijn', lastBought: '2026-09-20' }, { name: 'Melkchocolade', unit: 'pc', lastStore: null, lastBought: null }];
const mailState = { mail: { from: 'Energie Direct (energiedirect.nl)', subject: 'Uw factuur', received: '2026-09-27', text: 'Betaal € 84,20 voor 12 oktober.' }, today: '2026-09-28' };

/** Every case: the request as the call site builds it (state and questions). */
function cases(): Record<string, Batch> {
  const [method] = buildBatch(
    [{ state: { merchant: 'bol.com', total: 103 }, questions: (p: string) => ({ [p]: methodQuestion(p) }) }, { state: { merchant: 'Coolblue', total: 49.95 }, questions: (p: string) => ({ [p]: methodQuestion(p) }) }],
    (_: unknown, i: number) => `o${i}`,
    undefined,
    { shared: { mail: { from: 'bol.com', subject: 'Je bestelling', text: 'Betaald met iDEAL' } } },
  );
  const [senders] = buildBatch(
    [{ state: { domain: 'bol.com', name: 'bol.com', subjects: ['Je bestelling is bevestigd'] }, questions: (p: string) => ({ [p]: transactionalQuestion(p), [`${p}_kind`]: kindHintQuestion(p) }) }],
    (_: unknown, i: number) => `s${i}`,
  );
  const [products] = buildBatch(
    [{ state: { line: 'AH HV MELK', price: 1.29 }, questions: (p: string) => ({ [p]: productQuestion(p, 'Zuivel & eieren', ['halfvolle melk', 'new', 'yoghurt naturel']) }) }],
    (_: unknown, i: number) => `p${i}`,
    32_000,
    { shared: { store: 'Albert Heijn', lines: ['AH HV MELK'] }, maxQuestions: 100 },
  );
  const [wishes] = buildBatch(
    [{ state: { payment: { payee: 'Fietsenwinkel', description: 'Fiets', amount: 599, date: '2026-09-20' }, wish: { label: 'fiets', amount: 600, parkedOn: '2026-08-01' } }, questions: (p: string) => ({ [p]: wishQuestion(p) }) }],
    (_: unknown, i: number) => `w${i}`,
  );
  const [recurring] = buildBatch(
    [
      { state: { name: 'Netflix', direction: 'out', category: 'abonnementen', cadence: 'monthly', amount: 13.99, dates: ['2026-09-01'], descriptions: ['Netflix'] }, questions: (p: string) => ({ [p]: kindQuestion(p, 'out'), [`${p}_contract`]: contractQuestion(p) }) },
      { state: { name: 'Werkgever BV', direction: 'in', category: 'inkomen', cadence: 'monthly', amount: 2500, dates: ['2026-09-25'], descriptions: ['Salaris'] }, questions: (p: string) => ({ [p]: kindQuestion(p, 'in') }) },
    ],
    (_: unknown, i: number) => `r${i}`,
  );
  return {
    triage: { state: mailState, questions: TRIAGE_QUESTIONS },
    triageChange: { state: mailState, questions: { change: CHANGE_QUESTION } },
    connectionTest: TEST_REQUEST,
    categorise: {
      state: { m0: 'Albert Heijn', m1: 'Werkgever BV', m2: { payee: '(name withheld)', descriptions: ['Huur september'] } },
      questions: { m0: categoryQuestion('m0', 'out'), m1: categoryQuestion('m1', 'in'), m2: categoryQuestion('m2', 'out', true) },
    },
    subcategory: {
      state: { m0: 'Loetje', m1: { payee: '(name withheld)', descriptions: ['Taxi'] } },
      questions: { m0_sub: subcategoryQuestion('m0', 'uiteten'), m1_sub: subcategoryQuestion('m1', 'vervoer', true) },
    },
    payLater: {
      state: { m0: { payee: 'Klarna', descriptions: ['Klarna termijn 2 van 3'], payments: [{ date: '2026-09-01', amount: -33.33 }] } },
      questions: { m0_credit: creditQuestion('m0'), m0_provider: providerQuestion('m0') },
    },
    itemKinds: { state: { store: 'Albert Heijn', i0: 'AH HV MELK', i1: 'BANANEN' }, questions: { i0: itemQuestion('i0'), i1: itemQuestion('i1') } },
    receiptProduct: products,
    recurringKind: recurring,
    paymentMethod: method,
    refundMatch: {
      state: { refund: { merchant: 'bol.com', total: 19.99, date: '2026-09-20', items: ['Kabel'] } },
      questions: { refund: refundQuestion({ p1: { merchant: 'bol.com', date: '2026-09-10', total: 19.99, items: ['Kabel'] }, p2: { merchant: 'Zalando', date: '2026-09-05', total: 80, items: [] } }) },
    },
    senderDiscovery: senders,
    wishMatch: wishes,
    toneGuard: { state: { text: 'Je gaf € 120 uit aan boodschappen.' }, questions: { advice: ADVICE_QUESTION, language: LANGUAGE_QUESTION } },
    chatRouting: { state: { question: 'Past een aankoop van € 249?' }, questions: { intent: INTENT_QUESTION, wants_change: CHAT_CHANGE_QUESTION } },
    storeMatch: {
      state: { match_0: { a: storeSide('Kruidvat', '2026-09-12', 8.99), b: storeSide('Kruidvat.nl', '2026-09-14', 24.5) } },
      questions: { match_0: matchQuestion('match_0') },
    },
    payeeType: {
      state: {
        type_0: { name: '(name withheld)', paid_by: 'bank transfer or direct debit', category: null, payments: [{ date: '2026-09-06', amount: -25 }] },
        type_1: { name: 'Vereniging X', paid_by: 'card or named payment', category: 'Overig', payments: [{ date: '2026-09-07', amount: -15 }] },
      },
      questions: { type_0: payeeTypeQuestion('type_0'), type_1: payeeTypeQuestion('type_1') },
    },
    storeName: {
      state: { name_0: { candidates: [{ name: 'LIDL VEGHEL', seen_in: ['bank'], times: 5 }, { name: 'Lidl', seen_in: ['app'], times: 1 }, { name: 'Lidl Veghel', seen_in: ['ai'], times: 1 }] } },
      questions: { name_0: nameQuestion('name_0', ['LIDL VEGHEL', 'Lidl', 'Lidl Veghel']) },
    },
    storeLabel: {
      state: { label_0: { names: ['Kruidvat'] }, label_1: { names: ['Kruidvat.nl'] }, label_2: { names: ['LIDL VEGHEL', 'Lidl', 'Lidl Veghel'] }, label_3: { names: ['Vereniging X'] } },
      questions: Object.fromEntries([0, 1, 2, 3].map((i) => [`label_${i}`, labelQuestion(`label_${i}`, labelOptions)])),
    },
    // The shopping list (new with Task 5: captured from the current code, not the old client).
    listWord: {
      state: { word_0: { typed: 'milk', candidates: LIST_WORD_FACTS } },
      questions: { word_0: listWordQuestion('word_0', LIST_WORD_FACTS) },
    },
    productEquivalence: {
      state: { e0: { wanted: { name: 'Halfvolle melk', unit: 'l', size: 1 }, found: { title: 'AH Halfvolle melk', unit: 'l', size: 1.5 } } },
      questions: { e0: equivalenceQuestion('e0') },
    },
  };
}

interface Wire { url: string; method: string; headers: Record<string, string>; body: string }

/** The request the adapter sends for `req`, captured at the fetch (the reply is irrelevant here). */
async function send(req: Batch): Promise<Wire> {
  let seen: Wire | undefined;
  const f = (async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    seen = { url, method: init.method, headers: init.headers, body: init.body };
    return { ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) };
  }) as unknown as typeof fetch;
  const db = { insert: () => ({ values: () => Promise.resolve() }) } as never;
  await classify(db, { task: 'wireIdentity', promptVersion: 'test', ...req }, { key: KEY, fetch: f }).catch(() => undefined);
  if (!seen) throw new Error('no request sent');
  return seen;
}

const fixture: Record<string, Wire> = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

test('the capture covers every questions file', () => {
  expect(Object.keys(cases()).sort()).toEqual(Object.keys(fixture).sort());
});

test.each(Object.keys(cases()))('%s: the request Jev receives is byte-identical to the captured one', async (name) => {
  const got = await send(cases()[name]);
  expect(got.url).toBe(fixture[name].url);
  expect(got.method).toBe(fixture[name].method);
  expect(got.headers).toEqual(fixture[name].headers);
  expect(got.body).toBe(fixture[name].body);
});
