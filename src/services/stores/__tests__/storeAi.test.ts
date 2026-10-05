import { eq } from 'drizzle-orm';
import { decidePair, pairDecision, recordVariant, removeAlias, resolveStore, setAlias } from '@/data/repos/stores';
import { llmCalls, merchantRules, transactions } from '@/data/schema';
import { bandsFor } from '@/integrations/classifier';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { classifierFetch, type Pick, type Sent } from '@/test-utils/classifierFetch';
import { CYCLE, NOW, TODAY, storeDb } from '@/test-utils/storeFixture';
import { log } from '@/lib/log';
import { listStores, storeDetail } from '../queries';
import { answerSuggestion, candidatePairs, pendingSuggestions, refineStores } from '../storeAi';
import { PAYEE_TYPE_TASK, STORE_LABEL_TASK, STORE_MATCH_TASK, STORE_NAME_TASK } from '../storeQuestions';

let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async (id: string) => (id === 'typesafe' ? mockKey : null)) }));
beforeEach(() => { mockKey = 'ts-key'; });

// Winkels Task 5 (stores spec §2.5.1, .2, .5, .6): the classifier for name matching, payee type, best name and best label.
// Code owns the flow; the bands decide; the owner's choices always win; nothing but names, categories, dates,
// amounts and item kinds leaves the phone.

type Answers = { match?: number; find?: [string, number]; type?: [string, number]; name?: [string, number]; label?: [string, number] };
/** The classifier's fake answers (neutral): every match yes/no, payee-type, name and label Choice gets the given value. */
function jev(a: Answers, sent: Sent[]): typeof fetch {
  const pick: Pick = (id, q, state) => {
    if (id.startsWith('match_')) return { yes: a.match ?? 0.1 };
    if (id.startsWith('find_')) {
      // Only Kruidvat.nl's question finds an answer: the fake knows one pair, Kruidvat.nl and the named store.
      if (!a.find || !/kruidvat\.nl/i.test(JSON.stringify(state?.[id] ?? ''))) return { choice: 'none', confidence: 0.3 };
      const opt = (q.kind === 'choice' ? Object.entries(q.options).find(([, v]) => v === a.find![0])?.[0] : undefined) ?? 'none';
      return { choice: opt, confidence: a.find[1] };
    }
    if (id.startsWith('type_')) return a.type ? { choice: a.type[0], confidence: a.type[1] } : { choice: 'shop', confidence: 0.3 };
    if (id.startsWith('name_')) {
      if (!a.name) return { choice: 'none', confidence: 0.3 };
      const opt = (q.kind === 'choice' ? Object.entries(q.options).find(([, v]) => v === a.name![0])?.[0] : undefined) ?? 'none';
      return { choice: opt, confidence: a.name[1] };
    }
    if (id.startsWith('label_')) return a.label ? { choice: a.label[0], confidence: a.label[1] } : { choice: 'unknown', confidence: 0.3 };
    return undefined;
  };
  return classifierFetch(pick, sent);
}
const questionsOf = (sent: any[], prefix: string) => sent.flatMap((b) => Object.keys(b.questions).filter((k) => k.startsWith(prefix)));

test('bands come from config: act at 0.80, ask from 0.50', () => {
  for (const task of [STORE_MATCH_TASK, PAYEE_TYPE_TASK, STORE_NAME_TASK, STORE_LABEL_TASK]) expect(bandsFor(task)).toEqual({ act: 0.8, ask: 0.5 });
});

describe('candidatePairs', () => {
  // The owner's statements (Oct 2026): AH, AH - Jan Linders and AH to go are Albert Heijn; the initials pair them, Jev decides.
  test('a name written as the initials of another', () => {
    const stores = [{ key: 'name:ALBERT HEIJN', name: 'Albert Heijn' }, { key: 'name:AH - JAN LINDERS', name: 'Ah - Jan Linders' }, { key: 'name:AH TO GO RTDA', name: 'Ah To Go Rtda' }, { key: 'name:ACTION', name: 'Action' }];
    expect(candidatePairs(stores, [], [])).toEqual(expect.arrayContaining([['name:AH - JAN LINDERS', 'name:ALBERT HEIJN'], ['name:AH TO GO RTDA', 'name:ALBERT HEIJN']]));
    expect(candidatePairs(stores, [], []).some((p) => p.includes('name:ACTION'))).toBe(false);
  });
  test('a shared first word, a Jaro-Winkler ≥ 0.85, or a document and an unlinked bank row on the same day and amount', () => {
    const stores = [
      { key: 'name:BAKKERIJ VAN DIJK', name: 'Bakkerij Van Dijk' },
      { key: 'name:BAKKERIJ JANSEN', name: 'Bakkerij Jansen' },
      { key: 'name:KRUIDVAT', name: 'Kruidvat' },
      { key: 'name:KRUIDVAT.NL', name: 'Kruidvat.nl' },
      { key: 'name:JUMBO', name: 'Jumbo' },
      { key: 'iban:NL00RABO0123456789', name: 'Coolblue B.V.' },
      { key: 'name:COOLBLUE', name: 'Coolblue' },
    ];
    const pairs = candidatePairs(stores, [{ key: 'name:ZEEMAN', date: '2026-09-12', cents: 1299 }], [{ key: 'iban:NL11INGB0000000001', date: '2026-09-12', cents: 1299 }, { key: 'name:JUMBO', date: '2026-09-12', cents: 999 }]);
    expect(pairs).toEqual(expect.arrayContaining([
      ['name:BAKKERIJ JANSEN', 'name:BAKKERIJ VAN DIJK'],
      ['name:KRUIDVAT', 'name:KRUIDVAT.NL'],
      ['iban:NL00RABO0123456789', 'name:COOLBLUE'],
      ['iban:NL11INGB0000000001', 'name:ZEEMAN'],
    ]));
    expect(pairs).toHaveLength(4);
  });
});

async function shops() {
  const s = await storeDb();
  const { bank, rule, db } = s;
  await rule('name:KRUIDVAT', 'Kruidvat', 'verzorging');
  await rule('name:KRUIDVAT.NL', 'Kruidvat.nl', 'verzorging');
  await bank('name:KRUIDVAT', '2026-09-12', -899);
  await bank('name:KRUIDVAT.NL', '2026-09-14', -2450);
  await rule('name:LIDL', 'Lidl Veghel', 'boodschappen');
  await bank('name:LIDL', '2026-09-15', -3120);
  await recordVariant(db, 'name:LIDL', 'LIDL VEGHEL', 'bank', '2026-09-15');
  await recordVariant(db, 'name:LIDL', 'Lidl', 'app', '2026-09-15');
  await recordVariant(db, 'name:LIDL', 'Lidl Veghel', 'ai', '2026-09-15');
  for (let i = 0; i < 4; i++) await recordVariant(db, 'name:LIDL', 'LIDL VEGHEL', 'bank', '2026-09-16');
  // A payee filed under Overig: ambiguous, so its type is asked.
  await rule('name:VERENIGING X', 'Vereniging X', 'overig');
  await bank('name:VERENIGING X', '2026-09-07', -1500);
  // A private person paid by transfer: its name and IBAN never leave the phone.
  await bank('iban:NL99BANK0000009876', '2026-09-06', -2500, { displayName: 'Q. Zwartkruis', counterpartyName: 'Q. Zwartkruis', counterpartyIban: 'NL99BANK0000009876', descriptionRaw: 'SEPA Overboeking IBAN: NL99BANK0000009876 Naam: Q. Zwartkruis Omschrijving: tweedehands fiets' });
  await recordVariant(db, 'iban:NL99BANK0000009876', 'Q. Zwartkruis', 'bank', '2026-09-06');
  return s;
}

test('each kind is asked of Jev and logged under its own task; five kinds in one sync', async () => {
  const { db } = await shops();
  const sent: any[] = [];
  await refineStores(db, NOW, { fetch: jev({}, sent) });
  expect(questionsOf(sent, 'match_').length).toBeGreaterThan(0);
  expect(questionsOf(sent, 'find_').length).toBeGreaterThan(0);
  expect(questionsOf(sent, 'type_').length).toBeGreaterThan(0);
  expect(questionsOf(sent, 'name_').length).toBeGreaterThan(0);
  expect(questionsOf(sent, 'label_').length).toBeGreaterThan(0);
  const tasks = (await db.select({ task: llmCalls.task, pv: llmCalls.promptVersion, ok: llmCalls.ok }).from(llmCalls)).map((r) => `${r.task}:${r.pv}:${r.ok}`).sort();
  expect(tasks).toEqual(['payeeType:payeeType@v1:1', 'storeLabel:storeLabel@v1:1', 'storeMatch:storeFind@v1:1', 'storeMatch:storeMatch@v1:1', 'storeName:storeName@v1:1']);
  // One request per kind: no request mixes kinds.
  for (const b of sent) expect(new Set(Object.keys(b.questions).map((k) => k.split('_')[0])).size).toBe(1);
});

test('the request state holds no IBAN, no person\'s name and no description', async () => {
  const { db } = await shops();
  const sent: any[] = [];
  await refineStores(db, NOW, { fetch: jev({}, sent) });
  const wire = JSON.stringify(sent);
  expect(wire).not.toMatch(/NL99BANK|NL00ABNA|Zwartkruis|tweedehands|Overboeking|SEPA/);
  expect(wire).toContain('(name withheld)');
});

describe('match bands', () => {
  test.each([
    [0.49, 'nothing', false, false],
    [0.5, 'suggestion', false, true],
    [0.79, 'suggestion', false, true],
    [0.8, 'alias', true, false],
  ])('%s → %s', async (p, _what, merged, suggested) => {
    const { db } = await shops();
    await refineStores(db, NOW, { fetch: jev({ match: p }, []) });
    expect((await resolveStore(db, 'name:KRUIDVAT.NL')) === (await resolveStore(db, 'name:KRUIDVAT'))).toBe(merged);
    const d = await pairDecision(db, 'name:KRUIDVAT', 'name:KRUIDVAT.NL');
    expect(d).toMatchObject({ same: p >= 0.5, source: 'ai', confidence: p, answered: false });
    const sugg = [...(await pendingSuggestions(db, 'name:KRUIDVAT')), ...(await pendingSuggestions(db, 'name:KRUIDVAT.NL'))];
    expect(sugg.length > 0).toBe(suggested);
  });
});

test('a suggestion answered Ja joins the two for good; Nee keeps them apart for good', async () => {
  const { db } = await shops();
  await refineStores(db, NOW, { fetch: jev({ match: 0.6 }, []) });
  const [s] = await pendingSuggestions(db, 'name:KRUIDVAT.NL');
  expect(s).toMatchObject({ otherName: expect.any(String), confidence: 0.6 });
  await answerSuggestion(db, 'name:KRUIDVAT.NL', s.otherKey, false, NOW);
  expect(await pendingSuggestions(db, 'name:KRUIDVAT.NL')).toEqual([]);
  expect(await pairDecision(db, 'name:KRUIDVAT', 'name:KRUIDVAT.NL')).toMatchObject({ same: false, source: 'manual', answered: true });
  await answerSuggestion(db, 'name:KRUIDVAT.NL', s.otherKey, true, NOW); // the owner changes their mind
  expect(await resolveStore(db, s.otherKey)).toBe(await resolveStore(db, 'name:KRUIDVAT.NL'));
});

test('a decided pair is not asked again', async () => {
  const { db } = await shops();
  const first: any[] = [];
  await refineStores(db, NOW, { fetch: jev({ match: 0.3 }, first) });
  expect(questionsOf(first, 'match_')).toHaveLength(1);
  const second: any[] = [];
  await refineStores(db, NOW, { fetch: jev({ match: 0.95 }, second) });
  expect(questionsOf(second, 'match_')).toHaveLength(0);
  expect(await resolveStore(db, 'name:KRUIDVAT.NL')).toBe('name:KRUIDVAT.NL');
});

// Review Focus 3: a split after an AI merge sticks; the next sync never re-merges it.
test('a manual split after an AI merge is never re-merged by a later 0.95 answer', async () => {
  const { db } = await shops();
  await refineStores(db, NOW, { fetch: jev({ match: 0.9 }, []) });
  const joined = await resolveStore(db, 'name:KRUIDVAT.NL');
  const other = joined === 'name:KRUIDVAT' ? 'name:KRUIDVAT.NL' : 'name:KRUIDVAT';
  expect(await resolveStore(db, other)).toBe(await resolveStore(db, joined));
  // The owner splits (sh-store-split): the alias goes, a manual "not the same" stays.
  await removeAlias(db, other);
  await decidePair(db, 'name:KRUIDVAT', 'name:KRUIDVAT.NL', false, 'manual', NOW);
  const sent: any[] = [];
  await refineStores(db, NOW, { fetch: jev({ match: 0.95 }, sent) });
  expect(questionsOf(sent, 'match_')).toHaveLength(0);
  expect(await resolveStore(db, 'name:KRUIDVAT')).toBe('name:KRUIDVAT');
  expect(await resolveStore(db, 'name:KRUIDVAT.NL')).toBe('name:KRUIDVAT.NL');
  // Even an AI decision written straight away cannot undo it.
  await decidePair(db, 'name:KRUIDVAT', 'name:KRUIDVAT.NL', true, 'ai', NOW, 0.99);
  expect(await setAlias(db, 'name:KRUIDVAT.NL', 'name:KRUIDVAT', 'ai', 0.99, NOW)).toBe(false);
  expect(await pairDecision(db, 'name:KRUIDVAT', 'name:KRUIDVAT.NL')).toMatchObject({ same: false, source: 'manual' });
});

describe('payee type', () => {
  const listed = async (db: any) => (await listStores(db, { cycle: CYCLE, sort: 'az', query: '', today: TODAY })).map((r) => r.key);
  test('person at 0.85 takes an ambiguous key out of Winkels; at 0.70 it stays', async () => {
    const a = await shops();
    await refineStores(a.db, NOW, { fetch: jev({ type: ['person', 0.85] }, []) });
    expect(await listed(a.db)).not.toContain('name:VERENIGING X');
    const b = await shops();
    await refineStores(b.db, NOW, { fetch: jev({ type: ['person', 0.7] }, []) });
    expect(await listed(b.db)).toContain('name:VERENIGING X');
  });
  test('a transfer payee Jev calls a shop is a store; asked once', async () => {
    const { db } = await shops();
    expect(await listed(db)).not.toContain('iban:NL99BANK0000009876'); // the rules alone: a person
    const sent: any[] = [];
    await refineStores(db, NOW, { fetch: jev({ type: ['shop', 0.9] }, sent) });
    expect(await listed(db)).toContain('iban:NL99BANK0000009876');
    const again: any[] = [];
    await refineStores(db, NOW, { fetch: jev({ type: ['person', 0.99] }, again) });
    expect(questionsOf(again, 'type_')).toHaveLength(0);
  });
});

// Stores follow-up 3 (for Jev everywhere): the payee type of every `iban:` key is asked once and kept with its
// confidence; the exclusion from Winkels still follows the verdict of ambiguous keys only.
describe('payee type for every iban: key', () => {
  const { payeeTypeOf } = require('../queries');
  const { MAX_PAYEE_TYPES_PER_SYNC } = require('../storeQuestions');
  const typeIds = (sent: any[]) => sent.filter((b) => Object.keys(b.questions)[0]?.startsWith('type_'));
  const askedNames = (sent: any[]) => typeIds(sent).flatMap((b) => Object.values<any>(b.state).map((s) => s.name));

  test('every iban: key is asked, also one outside Winkels or with an order; the type is stored; the reader works', async () => {
    const { db, bank, rule } = await shops();
    const { insertOwnPurchase } = require('@/test-utils/ownPurchase');
    const { purchases } = require('@/data/schema');
    // Salary: never a store (income), asked anyway for Jev everywhere.
    await rule('iban:NL00INGB0000000055', 'Werkgever B.V.', 'inkomen');
    await bank('iban:NL00INGB0000000055', '2026-08-24', 250000, { displayName: 'Werkgever B.V.', counterpartyName: 'Werkgever B.V.' });
    // A web shop paid by iDEAL with its order linked: a store by the rules, not ambiguous.
    await rule('iban:NL00RABO0000000077', 'Coolblue B.V.', 'elektronica');
    const tx = await bank('iban:NL00RABO0000000077', '2026-09-02', -9800, { displayName: 'Coolblue B.V.', counterpartyName: 'Coolblue B.V.' });
    const pid = await insertOwnPurchase(db, { source: 'mail', merchant: 'Coolblue', merchantKey: 'name:COOLBLUE', orderId: '7', purchasedAt: '2026-09-02', totalCents: 9800, paymentMethod: 'ideal', categoryId: null, messageRef: 'gmail_api:1:c7', rawJson: null, dedupeHash: 'mail:c7', items: [], status: 'matched' }, NOW);
    await db.update(purchases).set({ transactionId: tx }).where(eq(purchases.id, pid));
    expect(await payeeTypeOf(db, 'iban:NL00RABO0000000077')).toBeNull();
    const sent: any[] = [];
    await refineStores(db, NOW, { fetch: jev({ type: ['bill', 0.92] }, sent) });
    expect(askedNames(sent)).toEqual(expect.arrayContaining(['Werkgever B.V.', 'Coolblue B.V.', '(name withheld)']));
    expect(await payeeTypeOf(db, 'iban:NL00INGB0000000055')).toEqual({ type: 'bill', confidence: 0.92 });
    expect(await payeeTypeOf(db, 'iban:NL00RABO0000000077')).toEqual({ type: 'bill', confidence: 0.92 });
    expect(await payeeTypeOf(db, 'iban:NL99BANK0000009876')).toEqual({ type: 'bill', confidence: 0.92 });
    const listed = (await listStores(db, { cycle: CYCLE, sort: 'az', query: '', today: TODAY })).map((r) => r.key);
    expect(listed).toContain('iban:NL00RABO0000000077'); // not ambiguous: its type decides nothing here
    expect(listed).not.toContain('iban:NL99BANK0000009876'); // ambiguous: a confident bill is excluded, as before
  });

  test('asked once: a stored type is not asked again', async () => {
    const { db } = await shops();
    await refineStores(db, NOW, { fetch: jev({ type: ['person', 0.6] }, []) });
    const again: any[] = [];
    await refineStores(db, NOW, { fetch: jev({ type: ['shop', 0.99] }, again) });
    expect(typeIds(again)).toHaveLength(0);
    expect(await payeeTypeOf(db, 'iban:NL99BANK0000009876')).toEqual({ type: 'person', confidence: 0.6 });
  });

  test('the per-sync cap holds, oldest unasked first; the rest come next sync', async () => {
    const { db, bank } = await storeDb();
    const n = MAX_PAYEE_TYPES_PER_SYNC + 5;
    const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
    for (let i = n - 1; i >= 0; i--) {
      const iban = `NL00TEST${String(i).padStart(10, '0')}`;
      await bank(`iban:${iban}`, day(i), -1000, { displayName: `Winkel ${i} B.V.`, counterpartyName: `Winkel ${i} B.V.` });
    }
    const first: any[] = [];
    await refineStores(db, NOW, { fetch: jev({ type: ['shop', 0.9] }, first) });
    const firstNames = askedNames(first);
    expect(firstNames).toHaveLength(MAX_PAYEE_TYPES_PER_SYNC);
    expect(firstNames).toEqual(expect.arrayContaining(['Winkel 0 B.V.', `Winkel ${MAX_PAYEE_TYPES_PER_SYNC - 1} B.V.`]));
    expect(firstNames).not.toContain(`Winkel ${n - 1} B.V.`);
    const second: any[] = [];
    await refineStores(db, NOW, { fetch: jev({ type: ['shop', 0.9] }, second) });
    expect(askedNames(second).sort()).toEqual(Array.from({ length: 5 }, (_, k) => `Winkel ${MAX_PAYEE_TYPES_PER_SYNC + k} B.V.`).sort());
  });
});

describe('best name', () => {
  const nameOf = async (db: any) => (await storeDetail(db, 'name:LIDL', { cycle: CYCLE, today: TODAY }))!;
  test('the winner at 0.90 becomes the display name', async () => {
    const { db } = await shops();
    await refineStores(db, NOW, { fetch: jev({ name: ['Lidl', 0.9] }, []) });
    expect(await nameOf(db)).toMatchObject({ name: 'Lidl', nameSource: 'ai' });
    const [r] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:LIDL'));
    expect([r.source, r.promptVersion]).toEqual(['llm', 'storeName@v1']);
  });
  test('below 0.80 the store app\'s spelling wins over the most seen one', async () => {
    const { db } = await shops();
    await refineStores(db, NOW, { fetch: jev({ name: ['LIDL VEGHEL', 0.6] }, []) });
    expect((await nameOf(db)).name).toBe('Lidl');
  });
  test('the owner\'s name is never replaced, and the candidates are only the store\'s own spellings', async () => {
    const { db, rule } = await shops();
    await rule('name:LIDL', 'Mijn Lidl', 'boodschappen', 'manual');
    const sent: any[] = [];
    await refineStores(db, NOW, { fetch: jev({ name: ['Lidl', 0.99] }, sent) });
    expect((await nameOf(db)).name).toBe('Mijn Lidl');
    expect(questionsOf(sent, 'name_')).toHaveLength(0);
  });
  test('re-asked only when a new spelling appears', async () => {
    const { db } = await shops();
    const first: any[] = [];
    await refineStores(db, NOW, { fetch: jev({}, first) });
    const n = questionsOf(first, 'name_').length;
    expect(n).toBeGreaterThan(0);
    const second: any[] = [];
    await refineStores(db, NOW, { fetch: jev({}, second) });
    expect(questionsOf(second, 'name_')).toHaveLength(0);
    await recordVariant(db, 'name:LIDL', 'Lidl Plus', 'app', '2026-09-18');
    const third: any[] = [];
    await refineStores(db, NOW, { fetch: jev({}, third) });
    expect(questionsOf(third, 'name_')).toHaveLength(1);
    const q = third.find((b) => Object.keys(b.questions).some((k) => k.startsWith('name_')));
    expect(Object.values(q.questions)[0]).toMatchObject({ kind: 'choice' });
    expect(Object.values((Object.values(q.questions)[0] as any).options)).toEqual(expect.arrayContaining(['Lidl', 'LIDL VEGHEL', 'Lidl Veghel', 'Lidl Plus']));
  });
});

describe('best label', () => {
  const catOf = async (db: any) => (await storeDetail(db, 'name:KRUIDVAT', { cycle: CYCLE, today: TODAY }))!.categoryKey;
  test('at 0.85 the category changes and the rows follow; at 0.60 nothing changes', async () => {
    const a = await shops();
    await refineStores(a.db, NOW, { fetch: jev({ label: ['gezondheid', 0.85] }, []) });
    expect(await catOf(a.db)).toBe('gezondheid');
    const [r] = await a.db.select().from(merchantRules).where(eq(merchantRules.merchantKey, 'name:KRUIDVAT'));
    expect(r.promptVersion).toBe('storeLabel@v1');
    const rows = await a.db.select({ c: transactions.categoryId }).from(transactions).where(eq(transactions.merchantKey, 'name:KRUIDVAT'));
    expect(rows.every((x) => x.c === r.categoryId)).toBe(true);
    const b = await shops();
    await refineStores(b.db, NOW, { fetch: jev({ label: ['gezondheid', 0.6] }, []) });
    expect(await catOf(b.db)).toBe('verzorging');
  });
  test('never over the owner\'s category', async () => {
    const { db, rule } = await shops();
    await rule('name:KRUIDVAT', 'Kruidvat', 'verzorging', 'manual');
    await refineStores(db, NOW, { fetch: jev({ label: ['gezondheid', 0.99] }, []) });
    expect(await catOf(db)).toBe('verzorging');
  });
});

// Stores follow-up 2: a `name:` key built from a SEPA transfer's "Naam:" line may be a private person's, like an
// `iban:` key: its name leaves the phone only when it carries a legal form (isBusinessName).
describe('names from a transfer\'s "Naam:" line', () => {
  async function payees() {
    const s = await storeDb();
    const { bank, rule, db } = s;
    const sepa = (name: string) => ({ descriptionRaw: `SEPA Overboeking   Naam: ${name}   Omschrijving: fiets`, counterpartyName: null, displayName: name });
    await rule('name:J. DE VRIES', 'J. de Vries', 'overig');
    await bank('name:J. DE VRIES', '2026-09-03', -4500, sepa('J. de Vries'));
    await recordVariant(db, 'name:J. DE VRIES', 'J. de Vries', 'bank', '2026-09-03');
    await recordVariant(db, 'name:J. DE VRIES', 'J DE VRIES', 'bank', '2026-09-04');
    await rule('name:J. DE WIT', 'J. De Wit', 'overig'); // a card payment: shares the first word
    await bank('name:J. DE WIT', '2026-09-05', -1200, { descriptionRaw: 'BEA, Betaalpas   J. DE WIT,PAS1   NR:X, 05.09.26/10:00', displayName: 'J. De Wit' });
    await rule('name:ZIGGO SERVICES B.V.', 'Ziggo Services B.V.', 'overig');
    await bank('name:ZIGGO SERVICES B.V.', '2026-09-01', -5200, { descriptionRaw: 'SEPA Incasso algemeen doorlopend   Naam: Ziggo Services B.V.   Machtiging: 1', displayName: 'Ziggo Services B.V.' });
    await rule('name:AH TO GO', 'Ah To Go', 'overig');
    await bank('name:AH TO GO', '2026-09-06', -645, { descriptionRaw: 'BEA, Betaalpas   AH TO GO 4412,PAS1   NR:X, 06.09.26/12:00', displayName: 'Ah To Go' });
    return s;
  }
  const typeState = (sent: any[]) => sent.filter((b) => Object.keys(b.questions)[0]?.startsWith('type_')).flatMap((b) => Object.values<any>(b.state));

  test('a transfer-derived "J. de Vries" is withheld in every kind of question', async () => {
    const { db } = await payees();
    const sent: any[] = [];
    await refineStores(db, NOW, { fetch: jev({}, sent) });
    expect(JSON.stringify(sent)).not.toMatch(/Vries|VRIES/);
    expect(typeState(sent).map((s) => s.name)).toContain('(name withheld)');
    expect(questionsOf(sent, 'match_').length).toBe(0); // the only candidate pair had the withheld name in it
  });
  test('a transfer-derived "Ziggo Services B.V." and a card payment "Ah To Go" are sent', async () => {
    const { db } = await payees();
    const sent: any[] = [];
    await refineStores(db, NOW, { fetch: jev({}, sent) });
    const names = typeState(sent).map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['Ziggo Services B.V.', 'Ah To Go', 'J. De Wit']));
  });
  test('the insight input withholds a transfer-derived private name', async () => {
    const { db, rule } = await payees();
    await rule('name:J. DE VRIES', 'J. de Vries', 'hobby');
    const { storeInsightInput } = require('../insight');
    expect((await storeInsightInput(db, 'name:J. DE VRIES', { cycle: CYCLE, today: TODAY })).store).toBe('(name withheld)');
    expect((await storeInsightInput(db, 'name:AH TO GO', { cycle: CYCLE, today: TODAY })).store).toBe('Ah To Go');
  });
});

test('no key: no call and no change', async () => {
  mockKey = null;
  const { db } = await shops();
  const f = jest.fn();
  expect(await refineStores(db, NOW, { fetch: f as unknown as typeof fetch })).toEqual({ merged: 0, asked: 0, named: 0, labelled: 0, excluded: 0 });
  expect(f).not.toHaveBeenCalled();
  expect(await db.select().from(llmCalls)).toEqual([]);
});

test('a refused key is marked and nothing changes; 429 changes nothing and logs', async () => {
  const { db } = await shops();
  const warn = jest.spyOn(log, 'warn');
  expect(await refineStores(db, NOW, { fetch: failingClassifierFetch('rateLimited') })).toEqual({ merged: 0, asked: 0, named: 0, labelled: 0, excluded: 0 });
  expect(warn.mock.calls.some((c) => String(c[0]).startsWith('stores:'))).toBe(true);
  expect(await db.select().from(merchantRules).where(eq(merchantRules.promptVersion, 'storeName@v1'))).toEqual([]);
  await refineStores(db, NOW, { fetch: failingClassifierFetch('auth') });
  const { getSetting } = require('@/data/repos/settings');
  expect(await getSetting(db, 'mailTriage.keyRefused')).toBe(true);
  warn.mockRestore();
});

// Jev finds a shop's other spellings itself: each store once picks among every other store (or none). No name rule
// nominates the pair; the bands decide as for a match; the owner's "not the same" always wins.
describe('find', () => {
  test('every store is asked once, against every other store; at 0.90 the two become one store', async () => {
    const { db } = await shops();
    const sent: any[] = [];
    await refineStores(db, NOW, { fetch: jev({ find: ['Kruidvat', 0.9] }, sent) });
    const finds = sent.flatMap((b) => Object.entries(b.questions).filter(([k]) => k.startsWith('find_')).map(([, q]) => q as any));
    expect(finds.length).toBeGreaterThan(2);
    for (const q of finds) expect(Object.keys(q.options)).toContain('none');
    expect(await resolveStore(db, 'name:KRUIDVAT.NL')).toBe(await resolveStore(db, 'name:KRUIDVAT'));
    const again: any[] = [];
    await refineStores(db, NOW, { fetch: jev({}, again) });
    expect(questionsOf(again, 'find_')).toHaveLength(0);
  });
  test('at 0.60 it is a suggestion for the owner; none changes nothing', async () => {
    const { db } = await shops();
    await refineStores(db, NOW, { fetch: jev({ find: ['Kruidvat', 0.6] }, []) });
    expect(await resolveStore(db, 'name:KRUIDVAT.NL')).toBe('name:KRUIDVAT.NL');
    expect([...(await pendingSuggestions(db, 'name:KRUIDVAT.NL')), ...(await pendingSuggestions(db, 'name:KRUIDVAT'))].length).toBeGreaterThan(0);
  });
  test('a pair the owner kept apart is never joined by a find', async () => {
    const { db } = await shops();
    await decidePair(db, 'name:KRUIDVAT', 'name:KRUIDVAT.NL', false, 'manual', NOW);
    await refineStores(db, NOW, { fetch: jev({ find: ['Kruidvat', 0.95] }, []) });
    expect(await resolveStore(db, 'name:KRUIDVAT.NL')).toBe('name:KRUIDVAT.NL');
  });
});
