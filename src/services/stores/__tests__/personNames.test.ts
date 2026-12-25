import { addWish } from '@/data/repos/wishlist';
import { setSetting } from '@/data/repos/settings';
import { commitments, transactions } from '@/data/schema';
import { descriptionSamples, withheldName } from '@/integrations/ai/samples';
import { categoriseMerchants } from '@/integrations/llm/tasks/categorise';
import { runTool } from '@/integrations/llm/tools';
import '@/integrations/llm/tools/read';
import type { Extraction } from '@/integrations/mail/extract';
import { matchInvoice } from '@/integrations/mail/match';
import { setTaskConfig } from '@/integrations/model';
import { detectRecurringCandidates } from '@/services/sync/steps/detectRecurring';
import { matchWishes } from '@/services/sync/steps/matchWishes';
import { classifierFetch, type Sent } from '@/test-utils/classifierFetch';
import { CYCLE, NOW, storeDb, TODAY } from '@/test-utils/storeFixture';
import { findStore } from '../find';
import { storeInsightInput } from '../insight';
import { refineStores } from '../storeAi';

// Known problems, part two: a word of a person's name can read as a legal form, and then the name left the phone. One test for every place that sends a payee's name,
// to the classifier or to the owner's model. The people are made up.
let mockKey: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : 'sk') }));
beforeEach(() => { mockKey = 'ts-key'; });

const PEOPLE = ['J. van As', 'Ab de Vries', 'Maria de Sa', 'Hr B.V. Zwartkruis', 'bunq B.V. inz. L. Mus'];
const LEAK = /van as|\bab\b|vries|maria|zwartkruis|l\. mus/i;
const COMPANY = 'Ziggo Services B.V.';
const nameKey = (name: string) => `name:${name.toUpperCase()}`;
const ibanKey = (i: number) => `iban:NL0${i}TEST000000000${i}`;

/** A transfer to each of them and to a company, keyed by its name (`name`) or by its account (`iban`). */
async function transfers(by: 'name' | 'iban', o: { filed?: boolean } = {}) {
  const s = await storeDb();
  const payees = [...PEOPLE, COMPANY].map((name, i) => ({ name, key: by === 'name' ? nameKey(name) : ibanKey(i + 1) }));
  for (const [i, p] of payees.entries()) {
    if (o.filed) await s.rule(p.key, p.name, by === 'name' ? 'overig' : 'hobby'); // a transfer to an account that is filed under Other is no shop
    await s.bank(p.key, `2026-09-0${i + 1}`, -4500 - i, { descriptionRaw: `SEPA Overboeking   Naam: ${p.name}   Omschrijving: fiets`, displayName: p.name, counterpartyName: p.name });
  }
  return { ...s, payees, keys: payees.map((p) => p.key), people: payees.slice(0, -1) };
}
const kinds = ['name', 'iban'] as const;

test.each(PEOPLE)('samples: %s is masked in a description, and as a label', (name) => {
  expect(descriptionSamples(ibanKey(1), [{ descriptionRaw: `Betaling aan ${name} voor fiets`, displayName: name }])).toEqual(['Betaling aan [naam] voor fiets']);
  expect(withheldName(ibanKey(1), name)).toBe(true); // what a fixed cost is called when an invoice is matched (mail/match.ts)
  expect(withheldName(ibanKey(1), COMPANY)).toBe(false);
});

test.each(kinds)('categorise on the classifier (%s)', async (by) => {
  const { db, keys } = await transfers(by);
  const sent: Sent[] = [];
  await categoriseMerchants(db, keys, { fetchImpl: classifierFetch(() => undefined, sent) });
  const wire = JSON.stringify(sent.map((r) => r.state)); // the questions have made-up names of their own
  expect(wire).not.toMatch(LEAK);
  expect([wire.includes('(name withheld)'), wire.includes(COMPANY)]).toEqual([true, true]);
});

test.each(kinds)("categorise on the owner's model (%s)", async (by) => {
  mockKey = null;
  const { db, keys } = await transfers(by);
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const bodies: unknown[] = [];
  const fetchImpl = (async (_u: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '[]' } }] }) };
  }) as unknown as typeof fetch;
  await categoriseMerchants(db, keys, { fetchImpl });
  expect(bodies.length).toBeGreaterThan(0);
  // The prompt's own examples have such a name in them; the owner's rows are on one line.
  const { messages } = bodies[0] as { messages: { content: string }[] };
  const rows = messages.flatMap((m) => m.content.split('\n')).find((l) => l.startsWith('MERCHANTS:'));
  expect(rows).toContain('ref:');
  expect(rows).not.toMatch(LEAK);
});

test.each(kinds)('the shops: names, payee types and labels (%s)', async (by) => {
  const { db } = await transfers(by, { filed: true });
  const sent: unknown[] = [];
  await refineStores(db, NOW, { fetch: classifierFetch(() => undefined, sent as never[]) });
  const wire = JSON.stringify(sent);
  expect(wire).toContain('(name withheld)');
  expect(wire).not.toMatch(LEAK);
});

test.each(kinds)("a shop's sentence (%s)", async (by) => {
  const { db, people, keys } = await transfers(by, { filed: true });
  for (const p of people) expect((await storeInsightInput(db, p.key, { cycle: CYCLE, today: TODAY }))!.store).toBe('(name withheld)');
  expect((await storeInsightInput(db, keys[keys.length - 1], { cycle: CYCLE, today: TODAY }))!.store).toBe(COMPANY);
});

test.each(kinds)('the suggestions for a shop that is not found (%s)', async (by) => {
  const { db } = await transfers(by, { filed: true });
  const r = await findStore(db, 'fgriesz', { cycle: CYCLE, today: TODAY });
  expect(r).toEqual({ suggestions: [COMPANY] });
});

test.each(kinds)("the Assistant's question about one shop (%s)", async (by) => {
  const { db } = await transfers(by, { filed: true });
  for (const store of ['van as', 'ab de', 'maria', 'zwartkruis']) {
    const r = await runTool('store_spend', JSON.stringify({ store }), { db, now: NOW, payday: 24, lang: 'nl' });
    if (!r.ok) throw new Error(r.error);
    expect(JSON.parse(r.json)).toMatchObject({ store: { key: null, name: '(name withheld)' }, link: null });
    expect(r.json).not.toMatch(LEAK);
  }
});

test('a payment that comes back every month', async () => {
  const { db, bank } = await storeDb();
  for (const [i, name] of PEOPLE.entries()) {
    for (const m of [4, 5, 6, 7, 8, 9]) await bank(ibanKey(i + 1), `2026-0${m}-1${i}`, -50000 - i * 1000, { descriptionRaw: `SEPA Overboeking   Naam: ${name}   Omschrijving: huur ${m}`, displayName: name, counterpartyName: name });
  }
  const sent: unknown[] = [];
  await detectRecurringCandidates(db, NOW, undefined, { fetchImpl: classifierFetch(() => undefined, sent as never[]) });
  const wire = JSON.stringify(sent);
  expect(wire).toContain('(name withheld)');
  expect(wire).not.toMatch(LEAK);
});

test('a payment that can be a wish', async () => {
  const { db } = await transfers('iban');
  await addWish(db, { label: 'Lamp', amountCents: 4500 }, new Date('2026-08-20T10:00:00Z'));
  const ids = (await db.select({ id: transactions.id }).from(transactions)).map((t) => t.id);
  const sent: unknown[] = [];
  await matchWishes(db, ids, NOW, { fetchImpl: classifierFetch(() => undefined, sent as never[]) });
  const wire = JSON.stringify(sent);
  expect(wire).toContain('(name withheld)');
  expect(wire).not.toMatch(LEAK);
});

// K-2: a payee known by name only (a payment service collected, or the file has no account numbers). A person cannot collect a direct debit, so that is a company's name;
// of a transfer or a payment request it may be a person's.
describe('a payee known by its name only', () => {
  const FRIEND = { name: 'Kees Voorbeeld', key: 'name:KEES VOORBEELD', text: '/TRTP/iDEAL/IBAN/NL13ABNA0506417344/BIC/ABNANL2A/NAME/Kees Voorbeeld via Tikkie/REMI/huis' };
  const LANDLORD = { name: 'Q. Zwartkruis', key: 'name:Q. ZWARTKRUIS', text: 'SEPA Overboeking   Naam: Q. Zwartkruis   Omschrijving: incasso huur' }; // the word in the owner's own text is no direct debit
  const DIRECT = [
    { name: 'Netflix', key: 'name:NETFLIX', text: 'SEPA Incasso Naam: Netflix International B.V. Omschrijving: Netflix Monthly' },
    { name: 'Vattenfall', key: 'name:VATTENFALL', text: '/TRTP/SEPA Incasso algemeen doorlopend/CSID/NL12ZZZ000000000000/NAME/Vattenfall/MARF/1/REMI/termijn' },
    { name: 'Odido', key: 'name:ODIDO', text: 'Incasso · Naam: Odido Omschrijving: factuur Incassant ID: NL34ZZZ111111111111' },
  ];
  const payees = [FRIEND, LANDLORD, ...DIRECT];
  const PRIVATE = /kees|voorbeeld|zwartkruis/i;
  const all = (wire: string) => { expect(wire).not.toMatch(PRIVATE); expect(wire).toContain('(name withheld)'); for (const d of DIRECT) expect(wire).toContain(`"${d.name}"`); };

  test('a payment that comes back every month', async () => {
    const { db, bank } = await storeDb();
    for (const [i, p] of payees.entries()) for (const m of [4, 5, 6, 7, 8, 9]) await bank(p.key, `2026-0${m}-1${i}`, -5000 - i * 1000, { descriptionRaw: p.text, displayName: p.name });
    const sent: Sent[] = [];
    await detectRecurringCandidates(db, NOW, undefined, { fetchImpl: classifierFetch(() => undefined, sent) });
    all(JSON.stringify(sent.map((r) => r.state)));
  });

  test('a payment that can be a wish', async () => {
    const { db, bank } = await storeDb();
    const ids: number[] = [];
    for (const p of payees) ids.push(await bank(p.key, '2026-09-05', -4500, { descriptionRaw: p.text, displayName: p.name }));
    await addWish(db, { label: 'Lamp', amountCents: 4500 }, new Date('2026-08-20T10:00:00Z'));
    const sent: Sent[] = [];
    await matchWishes(db, ids, NOW, { fetchImpl: classifierFetch(() => undefined, sent) });
    all(JSON.stringify(sent.map((r) => r.state)));
  });

  test('the fixed costs an invoice can belong to', async () => {
    const { db, bank, catId } = await storeDb();
    await setSetting(db, 'mailTriage', true);
    for (const p of [...payees, { name: 'Sportclub', key: 'name:SPORTCLUB', text: '' }]) { // the last one never had a payment: nothing says that it is a person
      if (p.text) await bank(p.key, '2026-09-05', -4500, { descriptionRaw: p.text, displayName: p.name });
      await db.insert(commitments).values({ label: p.name, amountCents: 4500, cadence: 'monthly', dueDay: 5, categoryId: await catId('wonen'), confirmed: 1, active: 1, merchantKey: p.key });
    }
    const invoice = { kind: 'invoice', merchant: 'Voorbeeldwinkel', order_id: 'F-1', purchased_at: '2026-09-18', total_cents: 9700, currency: 'EUR', payment_method: 'unknown', items: [], bnpl: null, subscription: null } as unknown as Extraction;
    const sent: Sent[] = [];
    await matchInvoice(db, invoice, 'Afzender', { fetch: classifierFetch(() => undefined, sent) });
    const labels = Object.values((sent[0].questions.invoice as unknown as { options: Record<string, { facts?: { label: string } }> }).options).flatMap((o) => (o.facts ? [o.facts.label] : []));
    expect(labels.sort()).toEqual(['(name withheld)', '(name withheld)', 'Netflix', 'Odido', 'Sportclub', 'Vattenfall']);
  });
});
