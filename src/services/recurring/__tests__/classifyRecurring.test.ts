import { eq } from 'drizzle-orm';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount, type NewTransaction } from '@/data/repos/import';
import { listRecorded } from '@/test-utils/recorded';
import { listDismissedKeys, saveCommitment, upsertCandidates } from '@/data/repos/planWrite';
import { getRules } from '@/data/repos/rules';
import { listTransactionsLite } from '@/data/repos/transactions';
import { getSetting } from '@/data/repos/settings';
import { commitments, incomeSources, llmCalls } from '@/data/schema';
import { detectRecurring } from '@/engine/recurring';
import { CLASSIFIER_TASKS } from '@/integrations/ai/route';
import { aiCallsPerTask } from '@/i18n/compose';
import { runEval } from '@/integrations/classifier/eval/run';
import { areaById } from '@/integrations/classifier/eval/areas';
import { detectRecurringCandidates } from '@/services/sync/steps/detectRecurring';
import { classifierFetch, type Pick } from '@/test-utils/classifierFetch';
import { failingClassifierFetch } from '@/integrations/classifier/testing';
import { CONTRACT_GUESSES } from '@/engine/fixedContract';
import { contractQuestion, kindQuestion, NOT_A_FIXED_COST, SPEND_KINDS, INCOME_KINDS } from '../recurringQuestions';
import type { Db } from '@/data/db';

// H1 (Jev everywhere, spec §2): what kind of recurring payment or income a candidate is. Transfers to people, own
// savings and regular shopping at ≥ 0.80 are not proposed as fixed costs; "sure" needs the formula and the kind at
// ≥ 0.80; income roles follow the kind at ≥ 0.80, else the month rules. Without a key, exactly today's candidates.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : null) }));
beforeEach(() => { mockKey = 'ts-key'; });

const now = new Date('2026-09-29T12:00:00+02:00');
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
interface Row { key: string; name: string; cents: number; date: string; desc: string }
const monthly = (key: string, name: string, cents: number, day: number, desc: (m: number) => string, months = 6): Row[] =>
  Array.from({ length: months }, (_, i) => ({ key, name, cents, date: iso(2026, 9 - i, day), desc: desc(9 - i) }));

const TIKKIE = monthly('name:TIKKIE', 'Tikkie', -4500, 28, (m) => `/TRTP/iDEAL/IBAN/NL44ABNA0000000001/NAME/AAB INZ TIKKIE/REMI/Tikkie ID 00041233778${m}, Boodschappen huis maand ${m}, Sanne de Boer, NL12INGB0001234567`);
const NETFLIX = monthly('name:NETFLIX', 'Netflix', -1399, 3, () => 'SEPA Incasso Naam: Netflix International B.V. Omschrijving: Netflix Monthly');
const SALARY = monthly('iban:NL00RABO0000077777', 'Werkgever B.V.', 245000, 24, (m) => `SEPA Overboeking Naam: Werkgever B.V. Omschrijving: Salaris maand ${m}`);
const HOLIDAY_PAY: Row[] = [2024, 2025, 2026].map((y) => ({ key: 'name:WERKGEVER VT', name: 'Werkgever B.V.', cents: 196000, date: iso(y, 6, 24), desc: `SEPA Overboeking Naam: Werkgever B.V. Omschrijving: Vakantietoeslag ${y}` }));
const PARTNER = monthly('iban:NL55INGB0009999999', 'M. Jansen', 300000, 2, () => 'SEPA Overboeking IBAN: NL55INGB0009999999 Naam: M. Jansen Omschrijving: Bijdrage huishouden');

async function bank(rows: Row[]): Promise<Db> {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const txs: NewTransaction[] = rows.map((t, i) => ({
    accountId, bookingDate: t.date, valueDate: t.date, amountCents: t.cents, currency: 'EUR', counterpartyName: t.name, counterpartyIban: null,
    descriptionRaw: t.desc, merchantKey: t.key, displayName: t.name, source: 'camt', externalRef: null, dedupeHash: `h${i}`, needsReview: 0, createdAt: '2026-09-29T00:00:00.000Z',
  }));
  await insertTransactions(db, txs);
  return db;
}

// Answers by the candidate's name as sent (`state.r<n>.name`); the kind of contract by `<path>_contract`.
type Kinds = Record<string, { choice: string; confidence: number; contract?: [string, number] }>;
const kinds = (answers: Kinds): Pick => (id, _q, state) => {
  const path = id.replace(/_contract$/, '');
  const a = answers[state[path]?.name];
  if (!a) return undefined;
  if (!id.endsWith('_contract')) return { choice: a.choice, confidence: a.confidence };
  const [choice, confidence] = a.contract ?? ['none', 0.9];
  return { choice, confidence };
};
const offline = (async () => { throw new Error('should not be called'); }) as unknown as typeof fetch;
const fixedCosts = async (db: Db) => (await db.select().from(commitments)).map((c) => c.label);
const candidates = async (db: Db) => (await listRecorded(db)).map((c) => [c.kind, c.name, c.sure, c.role]);

describe('H1: fixed costs', () => {
  test('Review Focus 1: a monthly Tikkie to a housemate is not proposed as a fixed cost', async () => {
    const db = await bank([...TIKKIE, ...NETFLIX]);
    const sent: any[] = [];
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(kinds({ Tikkie: { choice: 'transfer_to_person', confidence: 0.9, contract: ['none', 0.9] }, Netflix: { choice: 'subscription', confidence: 0.95 } }), sent) });
    expect(await fixedCosts(db)).toEqual(['Netflix']);
    // One fan-out request; the housemate's name and IBANs never leave the phone.
    expect(sent).toHaveLength(1);
    const body = JSON.stringify(sent[0]);
    expect(body).not.toMatch(/Sanne|Boer|NL12INGB|NL44ABNA|iban:/);
    const tikkie = Object.values<any>(sent[0].state).find((s) => s.name === 'Tikkie');
    expect(tikkie).toEqual({ name: 'Tikkie', direction: 'out', category: 'overboeking', cadence: 'monthly', amount: 45, dates: expect.arrayContaining(['2026-09-28']), descriptions: [expect.stringContaining('[naam], IBAN'), expect.any(String)] });
    expect(tikkie.dates).toHaveLength(6);
  });

  test('a Tikkie recorded before the key was set is withdrawn once Jev is sure; one the owner edited is never asked about', async () => {
    const db = await bank([...TIKKIE, ...NETFLIX]);
    mockKey = null;
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: offline });
    expect(await fixedCosts(db)).toEqual(['Tikkie', 'Netflix']);
    const [nf] = await db.select().from(commitments).where(eq(commitments.label, 'Netflix'));
    await saveCommitment(db, { id: nf.id, label: 'Netflix', amountCents: nf.amountCents, cadence: nf.cadence, dueDay: nf.dueDay, dueMonth: nf.dueMonth, categoryId: nf.categoryId }); // the owner edited it
    mockKey = 'ts-key';
    const sent: any[] = [];
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(kinds({ Tikkie: { choice: 'transfer_to_person', confidence: 0.9 } }), sent) });
    expect(await fixedCosts(db)).toEqual(['Netflix']);
    expect(Object.values<any>(sent[0].state).map((s) => s.name)).toEqual(['Tikkie']);
  });

  test('a Netflix subscription is proposed and sure; the kind and the contract answer are kept with it', async () => {
    const db = await bank(NETFLIX);
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(kinds({ Netflix: { choice: 'subscription', confidence: 0.95, contract: ['other_contract', 0.93] } }), []) });
    expect(await candidates(db)).toEqual([['commitment', 'Netflix', true, null]]);
    const [row] = await db.select().from(commitments);
    expect(JSON.parse(row.detectedJson!)).toMatchObject({ sure: true, kind: 'subscription', kindConfidence: 0.95, contract: 'other_contract', contractConfidence: 0.93 });
  });

  test.each([
    [0.8, false, true],
    [0.79, true, false],
    [0.5, true, false],
    [0.49, true, false],
  ] as const)('band edge %s: Tikkie proposed %s; Netflix sure %s', async (confidence, tikkieProposed, netflixSure) => {
    const db = await bank([...TIKKIE, ...NETFLIX]);
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(kinds({ Tikkie: { choice: 'transfer_to_person', confidence }, Netflix: { choice: 'subscription', confidence } }), []) });
    expect((await fixedCosts(db)).includes('Tikkie')).toBe(tikkieProposed);
    const netflix = (await listRecorded(db)).find((c) => c.name === 'Netflix')!;
    expect(netflix.sure).toBe(netflixSure);
    // A proposed Tikkie below the act band waits for the owner, never marked sure.
    if (tikkieProposed) expect((await listRecorded(db)).find((c) => c.name === 'Tikkie')!.sure).toBe(false);
  });

  test.each([...NOT_A_FIXED_COST])('%s at 0.80 is not proposed', async (kind) => {
    const db = await bank(NETFLIX);
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(kinds({ Netflix: { choice: kind, confidence: 0.8 } }), []) });
    expect(await fixedCosts(db)).toEqual([]);
  });

  test('the answer is kept until a new payment arrives: a re-run asks nothing', async () => {
    const db = await bank([...TIKKIE, ...NETFLIX]);
    const pick = kinds({ Tikkie: { choice: 'transfer_to_person', confidence: 0.9 }, Netflix: { choice: 'subscription', confidence: 0.95 } });
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(pick, []) });
    const sent: any[] = [];
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(pick, sent) });
    expect(sent).toHaveLength(0);
    expect(await fixedCosts(db)).toEqual(['Netflix']);
    expect(await candidates(db)).toEqual([['commitment', 'Netflix', true, null]]);
  });
});

describe('H1: income roles', () => {
  test('holiday pay in June is found by its kind, not by the month', async () => {
    const db = await bank([...SALARY, ...HOLIDAY_PAY]);
    // Both are named Werkgever B.V.: the answer goes by cadence.
    const pick: Pick = (id, _q, state) => (!state[id] ? undefined : state[id].cadence === 'yearly' ? { choice: 'holiday_pay', confidence: 0.88 } : { choice: 'salary', confidence: 0.95 });
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(pick, []) });
    expect((await listRecorded(db)).map((c) => [c.cadence, c.role])).toEqual([['monthly', 'primary-income'], ['yearly', 'vakantiegeld']]);
    // Today's month rule (May only) leaves a June payment without a role.
    const before = await bank([...SALARY, ...HOLIDAY_PAY]);
    mockKey = null;
    await detectRecurringCandidates(before, now, undefined, { fetchImpl: offline });
    expect((await listRecorded(before)).map((c) => [c.cadence, c.role])).toEqual([['monthly', 'primary-income'], ['yearly', null]]);
  });

  test('below 0.80 the month rules stay: a May payment named a benefit at 0.6 keeps the May rule, at 0.9 it loses it', async () => {
    const may: Row[] = [2024, 2025, 2026].map((y) => ({ key: 'name:WERKGEVER VT', name: 'Werkgever B.V.', cents: 196000, date: iso(y, 5, 24), desc: 'SEPA Overboeking Naam: Werkgever B.V.' }));
    for (const [confidence, choice, role] of [[0.6, 'benefit_or_allowance', 'vakantiegeld'], [0.9, 'benefit_or_allowance', null]] as const) {
      const db = await bank([...SALARY, ...may]);
      const pick: Pick = (id, _q, state) => (!state[id] ? undefined : state[id].cadence === 'yearly' ? { choice, confidence } : { choice: 'salary', confidence: 0.95 });
      await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(pick, []) });
      expect((await listRecorded(db)).find((c) => c.cadence === 'yearly')!.role).toBe(role);
    }
  });

  test('the main income is the largest salary, not a larger transfer from a person', async () => {
    const db = await bank([...SALARY, ...PARTNER]);
    const sent: any[] = [];
    const pick: Pick = (id, _q, state) => (!state[id] ? undefined : state[id].amount === 2450 ? { choice: 'salary', confidence: 0.96 } : { choice: 'transfer_to_person', confidence: 0.9 });
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(pick, sent) });
    const primary = (await db.select().from(incomeSources)).filter((s) => JSON.parse(s.detectedJson!).role === 'primary-income');
    expect(primary.map((s) => s.amountCents)).toEqual([245000]);
    // Income is never withdrawn; only fixed costs are. The person's name stays on the phone.
    expect(await db.select().from(incomeSources)).toHaveLength(2);
    expect(JSON.stringify(sent)).not.toMatch(/Jansen|NL55INGB/);
    expect(Object.values<any>(sent[0].state).map((s) => s.name)).toEqual(expect.arrayContaining(['Werkgever B.V.', '(name withheld)']));
    // Income gets the kind question only (no contract question), over the income kinds.
    const ids = Object.keys(sent[0].questions);
    expect(ids.every((id) => !id.endsWith('_contract'))).toBe(true);
    expect(Object.keys(sent[0].questions[ids[0]].options)).toEqual([...INCOME_KINDS]);
  });
});

describe('H1: without Jev', () => {
  // Today's pipeline, composed by hand: detector → merchant rules → confirm queue.
  async function today(db: Db) {
    const cs = detectRecurring(await listTransactionsLite(db), now);
    const rules = await getRules(db, [...new Set(cs.map((c) => c.merchantKey))]);
    for (const c of cs) {
      const rule = rules.get(c.merchantKey);
      if (rule) { c.suggestedCategoryId = rule.categoryId; c.displayName = rule.displayName; }
    }
    return upsertCandidates(db, cs, await listDismissedKeys(db));
  }
  const snapshot = async (db: Db) => ({
    fixed: (await db.select().from(commitments)).map(({ id: _, ...r }) => r),
    income: (await db.select().from(incomeSources)).map(({ id: _, ...r }) => r),
  });
  const ALL = [...TIKKIE, ...NETFLIX, ...SALARY, ...HOLIDAY_PAY, ...PARTNER];

  test('no key: exactly today\'s candidates, nothing sent, nothing logged', async () => {
    mockKey = null;
    const [a, b] = [await bank(ALL), await bank(ALL)];
    expect(await detectRecurringCandidates(a, now, undefined, { fetchImpl: offline })).toEqual(await today(b));
    expect(await snapshot(a)).toEqual(await snapshot(b));
    expect(await a.select().from(llmCalls)).toEqual([]);
    expect(await fixedCosts(a)).toContain('Tikkie');
  });

  test.each(['network', 401] as const)('Jev %s: today\'s candidates (no model prompt exists for this task)', async (failure) => {
    const [a, b] = [await bank(ALL), await bank(ALL)];
    const f = failingClassifierFetch(failure === 'network' ? 'network' : 'auth');
    await detectRecurringCandidates(a, now, undefined, { fetchImpl: f });
    mockKey = null;
    await today(b);
    expect(await snapshot(a)).toEqual(await snapshot(b));
    expect(await getSetting(a, 'mailTriage.keyRefused')).toBe(failure === 401 ? true : null);
    expect((await a.select().from(llmCalls)).map((c) => [c.task, c.ok])).toEqual([['recurringKind', 0]]);
  });
});

describe('H1: questions and logging', () => {
  test('the calls are logged as recurringKind, a Jev task, counted in Diagnose under its own label', async () => {
    const db = await bank(NETFLIX);
    await detectRecurringCandidates(db, now, undefined, { fetchImpl: classifierFetch(kinds({ Netflix: { choice: 'subscription', confidence: 0.95 } }), []) });
    expect((await db.select().from(llmCalls)).map((c) => [c.task, c.provider, c.promptVersion, c.ok])).toEqual([['recurringKind', 'typesafe', 'recurring.jev@v2', 1]]);
    expect(CLASSIFIER_TASKS).toContain('recurringKind');
    expect(aiCallsPerTask({ recurringKind: 2 }, 'en')).toBe('Per kind: Recognise fixed costs 2');
  });

  test('a payment gets the kind Choice over the spending kinds and the kind of contract', () => {
    expect(Object.keys((kindQuestion('r0', 'out') as any).options)).toEqual([...SPEND_KINDS]);
    expect(kindQuestion('r0', 'out').prompt).toContain('`r0.descriptions`');
    expect(Object.keys((contractQuestion('r0') as any).options)).toEqual([...CONTRACT_GUESSES]);
  });

  test('on the recorded H1 set (live Jev answers, Task 9) the act band is at least 90 % right', async () => {
    const { set, question, answers } = areaById('recurring');
    const r = await runEval(set, question, answers);
    expect(r.perBand.act.accuracy).toBeGreaterThanOrEqual(0.9);
  });
});
