import { sql } from 'drizzle-orm';
import { listMessages, threadIdFor } from '@/data/repos/chat';
import { setSetting } from '@/data/repos/settings';
import { setAlias } from '@/data/repos/stores';
import { goals, liabilities, commitments, shareMembers, wishlist } from '@/data/schema';
import { textOf } from '@/integrations/model';
import { classifierFetch, type Sent } from '@/test-utils/classifierFetch';
import { CYCLE, NOW, storeDb } from '@/test-utils/storeFixture';
import { runChat, type ChatEvent, type ChatLlm } from '../chat';

// K-1 and K-8 (known problems, part three): what goes to the owner's model holds a code where a person's name stands, and the owner reads the name. K-16: a first name on
// its own. K-17: the name field of a person's payment, also when it is a surname only. The people are made up.
let mockKey: string | null = null;
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockKey : null) }));
beforeEach(() => { mockKey = null; });

const PRIVATE = /lisa|anker|\bmus\b|kees|voorbeeld|zwartkruis|zeldenrust|eigenaar|noor|\broos\b|sluis/i;
const CODE = /^\[p-\d+\]$/;
type Messages = Parameters<ChatLlm>[0];
type Reply = Awaited<ReturnType<ChatLlm>>;
const RANGE = { from: CYCLE.start, to: CYCLE.end };

/** People paid by transfer (known by account and by name), shops paid by card, the owner, somebody of the household, and what the owner typed about them. */
async function household() {
  const s = await storeDb();
  const { db, bank, rule, receipt, catId } = s;
  await setSetting(db, 'payday', 24);
  const sepa = (name: string, text = 'fiets') => ({ descriptionRaw: `SEPA Overboeking   Naam: ${name}   Omschrijving: ${text}`, displayName: name, counterpartyName: name });
  await rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await rule('name:BAKKERIJ JANSEN', 'Bakkerij Jansen', 'boodschappen');
  for (const [key, cat] of [['iban:NL01TEST0000000001', 'hobby'], ['name:KEES VOORBEELD', 'uiteten']] as const) await rule(key, key.startsWith('iban') ? 'Lisa Anker' : 'Kees Voorbeeld', cat);
  const cat = { hobby: await catId('hobby'), out: await catId('uiteten'), food: await catId('boodschappen'), home: await catId('wonen') };
  await bank('iban:NL01TEST0000000001', '2026-09-01', -4501, { ...sepa('Lisa Anker'), categoryId: cat.hobby });
  await bank('iban:NL02TEST0000000002', '2026-09-02', -4502, { ...sepa('Lisa Mus'), categoryId: cat.hobby });
  await bank('iban:NL03TEST0000000003', '2026-09-03', -4503, { ...sepa('Jansen'), categoryId: cat.hobby });
  await bank('iban:NL04TEST0000000004', '2026-09-04', -4504, { ...sepa('Hr. Zwartkruis'), categoryId: cat.hobby });
  await bank('iban:NL05TEST0000000005', '2026-09-05', -4505, { ...sepa('M. Zeldenrust'), displayName: 'Mama', categoryId: cat.hobby });
  await bank('iban:NL06TEST0000000006', '2026-09-06', -4506, { ...sepa('Albert Sluis'), categoryId: cat.hobby });
  await bank('iban:NL07TEST0000000007', '2026-09-07', -4507, { ...sepa('Ziggo Services B.V.'), categoryId: cat.home });
  await bank('iban:NL08TEST0000000008', '2026-09-08', -4508, { ...sepa('Roos Bloem'), categoryId: cat.hobby });
  await bank('transfer:own', '2026-09-09', -4509, sepa('S. Eigenaar', 'sparen'));
  for (const d of [10, 11, 12, 13, 14, 15]) await bank('name:KEES VOORBEELD', `2026-09-${d}`, -500, { descriptionRaw: '/TRTP/iDEAL/NAME/Kees Voorbeeld via Tikkie/REMI/lunch', displayName: 'Kees Voorbeeld', counterpartyName: 'Kees Voorbeeld via Tikkie', categoryId: cat.out });
  await bank('name:ALBERT HEIJN', '2026-09-16', -4516, { displayName: 'Albert Heijn', categoryId: cat.food });
  await bank('name:BAKKERIJ JANSEN', '2026-09-17', -4517, { displayName: 'Bakkerij Jansen', categoryId: cat.food });
  await db.insert(shareMembers).values({ id: 'n', name: 'Noor', color: 'x', publicKey: 'x', joinedAt: 't' });
  const cost = (label: string, o: object = {}) => db.insert(commitments).values({ label, amountCents: 5000, cadence: 'monthly', dueDay: 21, categoryId: cat.home, confirmed: 1, active: 1, ...o });
  await cost('Huur Lisa Anker');
  await cost('Les van Kees', { cadence: 'quarterly', dueMonth: 9, endDate: '2027-01-01', type: 'other', provider: 'Kees Voorbeeld' });
  await db.insert(goals).values({ label: 'Cadeau Noor', targetCents: 10000, monthlyContributionCents: 1000, isBuffer: 0, active: 1 });
  await db.insert(liabilities).values({ label: 'Lening van Kees', provider: 'other', openingBalanceCents: 10000, currentBalanceCents: 9000, updatedAt: 't' });
  await receipt('Fotoshop Zuid', '2026-09-10', 1500, { lines: 1 });
  await db.run(sql`update receipt_items set name = 'Fotoalbum Lisa'`);
  return s;
}
type Db = Awaited<ReturnType<typeof household>>['db'];

/** One question. `play` answers for the model: it gets what was sent so far and the number of the round. */
async function ask(db: Db, question: string, play: (sent: Messages, round: number) => Reply, o: { allow?: boolean; classifier?: typeof fetch } = {}) {
  const seen: Messages[] = [];
  const events: ChatEvent[] = [];
  const llm: ChatLlm = async (messages) => { seen.push(structuredClone(messages)); return play(messages, seen.length); };
  const answer = await runChat(db, question, { ctx: { db, now: NOW, payday: 24, lang: 'nl' }, llm, classifierFetch: o.classifier, onEvent: (e) => { events.push(e); if (e.type === 'confirm') e.resolve(o.allow ?? true); } });
  const last = seen[seen.length - 1];
  const spoken = last.filter((m) => m.role !== 'system');
  return { answer, events, sent: spoken, wire: JSON.stringify(spoken), system: textOf(last[0]), results: last.filter((m) => m.role === 'tool').map((m) => JSON.parse(textOf(m))) };
}
const call = (name: string, args: object = {}): Reply => ({ content: null, toolCalls: [{ id: `${name}-1`, name, arguments: JSON.stringify(args) }] });
/** Calls one tool, then answers from its result. */
const once = (name: string, args: object = {}, answer: (result: any) => string = () => 'ok') => (sent: Messages, round: number): Reply =>
  (round === 1 ? call(name, args) : { content: answer(JSON.parse(textOf(sent[sent.length - 1]))) });
const merchants = (r: any): Record<number, string | null> => Object.fromEntries(r.rows.map((x: any) => [-x.amount_cents, x.merchant]));
const words = (sent: Messages) => sent.filter((m) => m.role === 'user').map(textOf);

describe('what the tools give', () => {
  test.each<[string, object]>([
    ['query_transactions', RANGE], ['get_commitments', {}], ['get_upcoming', { days: 30 }], ['get_calendar', { months: 3 }], ['get_fixed_with_end_date', {}], ['get_liabilities', {}],
    ['get_goals', {}], ['get_leaks', {}], ['get_receipt_items', RANGE], ['store_spend', { store: '[p-1]' }], // the one in the question
  ])('%s: codes in place of names', async (name, args) => {
    const { db } = await household();
    const r = await ask(db, 'laat Lisa Anker zien', once(name, args));
    expect(r.wire).not.toMatch(PRIVATE);
    expect(JSON.stringify(r.results)).toMatch(/\[p-\d+\]/);
  });

  test('the name of a payment is a code as a whole for a person, a surname only too, and stands as it is for a company (K-17)', async () => {
    const { db } = await household();
    const r = await ask(db, 'laat zien', once('query_transactions', RANGE));
    const m = merchants(r.results[0]);
    for (const cents of [4501, 4502, 4503, 4504, 4505, 4506, 4508, 4509, 500]) expect(m[cents]).toMatch(CODE);
    expect([m[4507], m[4516], m[4517]]).toEqual(['Ziggo Services B.V.', 'Albert Heijn', 'Bakkerij Jansen']);
    expect(new Set([4501, 4502, 4503, 4504, 4505, 4506, 4508, 4509, 500].map((c) => m[c])).size).toBe(9); // everybody their own
  });

  test('a row that is not named yet gives no name, and never the description', async () => {
    const { db, bank } = await household();
    await bank('', '2026-09-18', -4518, { descriptionRaw: 'SEPA Overboeking   Naam: Piet Onbekend   Omschrijving: huur', displayName: null, merchantKey: '' });
    const r = await ask(db, 'laat zien', once('query_transactions', RANGE));
    expect(merchants(r.results[0])[4518]).toBeNull();
    expect(r.wire).not.toMatch(/Onbekend|Overboeking/);
  });

  test('an error of a tool', async () => {
    const { db } = await household();
    const r = await ask(db, 'laat zien', (sent, round) => (round === 1 ? call('get_commitments') : round === 2 ? call('simulate_plan', { commitment_removals: [`Auto ${/\[p-\d+\]/.exec(textOf(sent[sent.length - 1]))![0]}`] }) : { content: 'ok' }));
    expect(r.results[1]).toEqual({ ok: false, error: expect.stringMatching(/unknown fixed cost Auto \[p-\d+\]/) });
    expect(r.wire).not.toMatch(PRIVATE);
  });
});

describe('what the owner reads', () => {
  test('the names, in the answer and in the thread that is kept', async () => {
    const { db } = await household();
    const r = await ask(db, 'laat zien', once('query_transactions', RANGE, (x) => { const m = merchants(x); return `Je betaalde ${m[4501]} en ${m[4503]}; ${m[4504]}'s les kostte € 45,04.`; }));
    expect(r.answer).toBe("Je betaalde Lisa Anker en Jansen; Hr. Zwartkruis's les kostte € 45,04.");
    const kept = await listMessages(db, threadIdFor(NOW));
    expect(kept.map((x) => x.role)).toEqual(['user', 'tool_call', 'tool_result', 'assistant']);
    expect(kept[3].content).toBe(r.answer);
    expect(JSON.stringify(kept)).not.toMatch(/\[p-/);
  });

  test('also when the model writes a code in another form', async () => {
    const { db } = await household();
    const r = await ask(db, 'laat zien', once('query_transactions', RANGE, (x) => { const n = /\d+/.exec(merchants(x)[4501]!)![0]; return `[P-${n}], p-${n}, [ p‑${n} ] en [p-${n.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)])}]`; }));
    expect(r.answer).toBe('Lisa Anker, Lisa Anker, Lisa Anker en Lisa Anker');
  });

  test('a code the model made up is not shown', async () => {
    const { db } = await household();
    const r = await ask(db, 'laat zien', once('query_transactions', RANGE, (x) => `Je betaalde ${merchants(x)[4501]} en [p-99] samen, [Person 4], [persoon-2] en p-77.`));
    expect(r.answer).toMatch(/^Je betaalde Lisa Anker en samen/);
    expect(r.answer).not.toMatch(/\[|\]|\d/);
  });
});

describe("the owner's question", () => {
  test('a name in it, in small letters too, and earlier questions and answers of the day', async () => {
    const { db } = await household();
    const first = await ask(db, 'hoeveel kreeg lisa anker?', once('store_spend', { store: 'x' }, () => 'niets'));
    expect(words(first.sent)[0]).toMatch(/^hoeveel kreeg \[p-\d+\]\?$/);
    await ask(db, 'en in augustus?', once('query_transactions', RANGE, (x) => `Aan ${merchants(x)[4501]} en ${merchants(x)[500]}.`));
    const third = await ask(db, 'en Mama?', once('query_transactions', RANGE));
    expect(third.wire).not.toMatch(PRIVATE);
    expect(third.wire).not.toMatch(/mama/i);
    // One name, one code, in the first question, the answer after it and the rows.
    const code = /kreeg (\[p-\d+\])/.exec(words(third.sent)[0])![1];
    expect(textOf(third.sent.filter((m) => m.role === 'assistant')[1])).toContain(`Aan ${code} en [p-`);
    expect(merchants(third.results[0])[4501]).toBe(code);
  });

  test('two persons with one first name: a code of its own, and the rows of both (K-16)', async () => {
    const { db } = await household();
    let asked = '';
    const r = await ask(db, 'wat betaalde ik aan lisa?', (sent, round) => {
      if (round === 1) { asked = /\[p-\d+\]/.exec(words(sent)[0])![0]; return call('query_transactions', { ...RANGE, merchant: asked }); }
      const m = merchants(JSON.parse(textOf(sent[sent.length - 1])));
      return { content: `Aan ${asked}: ${m[4501]} en ${m[4502]}.` };
    });
    const m = merchants(r.results[0]);
    expect(Object.keys(m)).toEqual(['4501', '4502']);
    expect(new Set([asked, m[4501], m[4502]]).size).toBe(3);
    expect(r.answer).toBe('Aan lisa: Lisa Anker en Lisa Mus.');
    const kept = await listMessages(db, threadIdFor(NOW));
    expect(kept.find((x) => x.role === 'tool_call')!.content).toContain('"merchant":"lisa"');
  });

  test('a shop with the first name or the surname of somebody stays whole; the first name alone does not (K-16, K-17)', async () => {
    const { db } = await household();
    const r = await ask(db, 'vergelijk albert heijn, Bakkerij Jansen en albert', () => ({ content: 'ok' }));
    expect(words(r.sent)[0]).toMatch(/^vergelijk albert heijn, Bakkerij Jansen en \[p-\d+\]$/);
  });

  test('outside the question a first name counts with a capital only, and a surname of somebody never (K-16, K-17)', async () => {
    const { db } = await household();
    const rows = [['Cadeau Kees', 1], ['roos voor in de tuin', 2], ['Feest familie Mus', 3], ['Rozen', 4]] as const;
    for (const [label, n] of rows) await db.insert(goals).values({ label, targetCents: n, monthlyContributionCents: 0, isBuffer: 0, active: 1 });
    const r = await ask(db, 'laat zien', once('get_goals'));
    const label = (n: number) => r.results[0].goals.find((g: any) => g.target_cents === n).label;
    expect(label(1)).toMatch(/^Cadeau \[p-\d+\]$/);
    expect([label(2), label(3), label(4)]).toEqual(['roos voor in de tuin', 'Feest familie Mus', 'Rozen']);
  });

  test('text that looks like a code comes back as it was typed', async () => {
    const { db } = await household();
    const r = await ask(db, 'wat is [p-1] en p-12?', (sent) => ({ content: words(sent)[0] }));
    expect(r.answer).toBe('wat is [p-1] en p-12?');
  });

  test('TypeSafe gets the codes as well', async () => {
    mockKey = 'ts-key';
    const { db } = await household();
    const sent: Sent[] = [];
    await ask(db, 'hoeveel moet ik Kees Voorbeeld en noor nog?', () => ({ content: 'ok' }), { classifier: classifierFetch(() => undefined, sent) });
    expect((sent[0].state as { question: string }).question).toMatch(/^hoeveel moet ik \[p-\d+\] en \[p-\d+\] nog\?$/);
  });
});

describe('what the model asks for', () => {
  test('a code is the name again before a tool runs', async () => {
    const { db } = await household();
    const r = await ask(db, 'zonder huur?', (sent, round) => (round === 1 ? call('get_commitments') : round === 2 ? call('simulate_plan', { commitment_removals: [JSON.parse(textOf(sent[sent.length - 1])).commitments.find((c: any) => c.label.startsWith('Huur')).label] }) : { content: 'ok' }));
    expect(r.results[0].commitments.map((c: any) => c.label)).toEqual(expect.arrayContaining([expect.stringMatching(/^Huur \[p-\d+\]$/)]));
    expect(r.results[1]).toEqual(expect.objectContaining({ free_cents: expect.any(Number) }));
  });

  test('the owner is asked with the name, and it is stored', async () => {
    const { db } = await household();
    const r = await ask(db, 'zet een cadeau voor Lisa Anker van 20 euro op mijn wensen', (sent, round) => (round === 1 ? call('add_to_wishlist', { label: `Cadeau ${/\[p-\d+\]/.exec(words(sent)[0])![0]}`, amount_cents: 2000 }) : { content: 'Toegevoegd.' }));
    expect(r.events.find((e) => e.type === 'confirm')).toMatchObject({ args: { label: 'Cadeau Lisa Anker', amount_cents: 2000 } });
    expect((await db.select().from(wishlist)).map((w) => w.label)).toEqual(['Cadeau Lisa Anker']);
    expect(r.wire).not.toMatch(PRIVATE);
  });

  test.each(['[p-99]', '[Person 1]', '[persoon-2]', 'p-99'])('a code it made up or changed (%s) reaches no tool: it reads an error, and the owner is not asked', async (made) => {
    const { db } = await household();
    const read = await ask(db, 'laat zien', once('query_transactions', { ...RANGE, merchant: made }));
    expect(read.results[0]).toEqual({ ok: false, error: expect.stringContaining('unknown code') });
    const write = await ask(db, 'zet het op mijn wensen', once('add_to_wishlist', { label: `Cadeau ${made}`, amount_cents: 2000 }));
    expect(write.results[0]).toEqual({ ok: false, error: expect.stringContaining('unknown code') });
    expect(write.events.some((e) => e.type === 'confirm')).toBe(false);
    expect(await db.select().from(wishlist)).toEqual([]);
  });

  test('the prompt says what a code is', async () => {
    const { db } = await household();
    expect((await ask(db, 'hoi', () => ({ content: 'hoi' }))).system).toContain('[p-0]'); // a code that nobody is given (M-2)
  });
});

// The privacy review of these codes (K-22): what it found, in the Assistant itself.
describe('what the review found', () => {
  test.each([['kees', 500], ['mama', 4505], ['jansen', 4503]])('%s, typed in small letters: the answer has it as it was typed, and goes out as a code with the next question (C-1)', async (name, cents) => {
    const { db } = await household();
    const first = await ask(db, `wat betaalde ik aan ${name}?`, (sent, round) => {
      const code = /\[p-\d+\]/.exec(words(sent)[0])![0];
      return round === 1 ? call('query_transactions', { ...RANGE, merchant: code }) : { content: `Aan ${code} betaalde je dit.` };
    });
    expect(Object.keys(merchants(first.results[0]))).toContain(String(cents));
    expect(first.answer).toBe(`Aan ${name} betaalde je dit.`);
    const next = await ask(db, 'en vorige maand?', () => ({ content: 'ok' }));
    expect(textOf(next.sent.find((m) => m.role === 'assistant')!)).toMatch(/^Aan \[p-\d+\] betaalde je dit\.$/);
    expect(next.wire).not.toMatch(new RegExp(name, 'i'));
  });

  test('the same name in the error of a tool, inside one question (C-1)', async () => {
    const { db } = await household();
    const r = await ask(db, 'wat als ik kees niet meer betaal?', (sent, round) => (round === 1 ? call('simulate_plan', { commitment_removals: [/\[p-\d+\]/.exec(words(sent)[0])![0]] }) : { content: 'ok' }));
    expect(r.results[0]).toEqual({ ok: false, error: expect.stringMatching(/unknown fixed cost \[p-\d+\];/) });
    expect(r.wire).not.toMatch(PRIVATE);
  });

  test('a shop with something like a code in its name is shown as it is called, and found by it (I-2)', async () => {
    const { db, bank } = await household();
    await bank('name:PARKEERGARAGE P-1', '2026-09-18', -4518, { displayName: 'Parkeergarage P-1' });
    let shop = '';
    const r = await ask(db, 'parkeerde lisa ergens?', (sent, round) => {
      if (round === 1) return call('query_transactions', RANGE);
      if (round === 2) { shop = merchants(JSON.parse(textOf(sent[sent.length - 1])))[4518]!; return call('query_transactions', { ...RANGE, merchant: shop }); }
      return { content: `Bij ${shop}.` };
    });
    expect(shop).toMatch(/^Parkeergarage \[p-\d+\]$/);
    expect(Object.keys(merchants(r.results[1]))).toEqual(['4518']);
    expect(r.answer).toBe('Bij Parkeergarage P-1.');
  });

  test('a payment without a key is a person\'s: its name is a code, and protects nobody (M-1)', async () => {
    const { db } = await household();
    await db.run(sql`update transactions set merchant_key = ''`); // "Reset shops", until the next sync
    const r = await ask(db, 'laat Lisa Anker zien', once('query_transactions', RANGE));
    expect(r.wire).not.toMatch(PRIVATE);
  });

  test('a model that copies the example of the prompt names nobody (M-2)', async () => {
    const { db } = await household();
    const r = await ask(db, 'laat zien', once('query_transactions', RANGE, () => 'Je betaalde [p-0].'));
    expect(r.answer).toBe('Je betaalde.');
    expect(r.system).not.toContain('[p-1]');
  });

  test('no link to a shop that has the name of a person (M-3)', async () => {
    const { db, receipt } = await household();
    await receipt('Lisa Anker', '2026-09-02', 700, { lines: 1 });
    await setAlias(db, 'name:LISA ANKER', 'iban:NL01TEST0000000001', 'link', null, NOW);
    const r = await ask(db, 'hoeveel bij Lisa Anker?', once('store_spend', { store: '[p-1]' }));
    expect(r.results[0]).toMatchObject({ store: { name: '[p-1]' }, link: null });
    expect(r.wire).not.toMatch(/anker/i);
  });

  test.each(['mama', 'حسن'])('a payee shown as %s, whom the owner never typed: the answer that names them goes out as a code with the next question (N-1, K-27)', async (name) => {
    const { db } = await household();
    await db.run(sql`update transactions set display_name = ${name} where display_name = 'Mama'`);
    const first = await ask(db, 'laat mijn betalingen zien', once('query_transactions', RANGE, (x) => `Aan ${merchants(x)[4505]} betaalde je € 45,05.`));
    expect(first.answer).toBe(`Aan ${name} betaalde je € 45,05.`);
    const next = await ask(db, 'en vorige maand?', () => ({ content: 'ok' }));
    expect(textOf(next.sent.find((m) => m.role === 'assistant')!)).toMatch(/^Aan \[p-\d+\] betaalde je € 45,05\.$/);
    expect(next.wire).not.toContain(name);
  });

  test('a fixed cost that Kompas named after its payee: a code in the list, and in the answer that goes along with the next question; "Huur" stays (K-28)', async () => {
    const { db, bank } = await household();
    await db.run(sql`update transactions set display_name = 'mama' where display_name = 'Mama'`);
    await bank('iban:NL09TEST0000000009', '2026-09-18', -90000, { displayName: 'Huur', counterpartyName: 'Huur' });
    await db.run(sql`update commitments set label = 'mama' where label = 'Les van Kees'`);
    await db.run(sql`update commitments set label = 'Huur' where label = 'Huur Lisa Anker'`);
    const first = await ask(db, 'wat zijn mijn vaste lasten?', once('get_commitments', {}, (x) => `${x.commitments.map((c: any) => c.label).sort().join(' en ')} per maand.`));
    expect(first.results[0].commitments.map((c: any) => c.label).sort()).toEqual(['Huur', expect.stringMatching(CODE)]);
    expect(first.answer).toBe('Huur en mama per maand.');
    const next = await ask(db, 'en vorige maand?', () => ({ content: 'ok' }));
    expect(textOf(next.sent.find((m) => m.role === 'assistant')!)).toMatch(/^Huur en \[p-\d+\] per maand\.$/);
  });

  test('a payee that is renamed today: the old name in an earlier answer goes out as a code (M-6)', async () => {
    const { db } = await household();
    const first = await ask(db, 'laat zien', once('query_transactions', RANGE, (x) => `Aan ${merchants(x)[4505]} en bij ${merchants(x)[4516]}.`));
    expect(first.answer).toBe('Aan Mama en bij Albert Heijn.');
    await db.run(sql`update transactions set display_name = 'Oma' where display_name = 'Mama'`);
    const next = await ask(db, 'en nu?', () => ({ content: 'ok' }));
    expect(textOf(next.sent.find((m) => m.role === 'assistant')!)).toMatch(/^Aan \[p-\d+\] en bij Albert Heijn\.$/);
  });
});
