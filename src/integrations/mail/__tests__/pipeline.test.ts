import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { redactReversible } from '../redact';
import { htmlToText, redact, classifyByRules, classify, extract, type MailMessage } from '../index';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key: the model classifies (Task 4b)

// Phase 6c Task 5 (phone spec §25.4, build spec §27.5): rules first, the LLM only when they cannot tell; the
// extraction reply is zod-checked. LLM replies are recorded in tests/fixtures/mail/llm.
const fixture = (n: string) => require(`../../../../tests/fixtures/mail/${n}.json`) as { class: 'purchase'; message: MailMessage; expected: unknown };
const bol = fixture('bol-order');

/** A fetch that answers each chat call with the next body, and keeps what was sent. */
function llmWith(...bodies: unknown[]) {
  const sent: { messages: { role: string; content: string }[] }[] = [];
  const f = (async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    const body = bodies[Math.min(sent.length - 1, bodies.length - 1)];
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(body) } }] }) };
  }) as unknown as typeof fetch;
  return { f, sent };
}

async function db() {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  return db;
}

test('htmlToText drops styles, tracking pixels, quoted replies and unsubscribe footers but keeps totals', () => {
  const t = htmlToText(bol.message.html!);
  expect(t).toContain('Totaal € 103,00');
  expect(t).not.toMatch(/unsubscribe|afmelden/i);
  expect(t).not.toContain('<');
  expect(t).not.toContain('color:red');
  const z = htmlToText(fixture('zalando-refund').message.html!);
  expect(z).toContain('€ 39,95');
  expect(z).not.toMatch(/schreef|Eerder bericht|retour is aangemeld/);
});

test('redact masks addresses, phone numbers, IBANs and BSN-valid 9-digit numbers only', () => {
  expect(redact('mail me at jan@example.com or 06-12345678, IBAN NL91ABNA0417164300')).toBe('mail me at [email] or [tel], IBAN [iban]');
  expect(redact('bel +31 20 123 4567 of 030-3103018')).toBe('bel [tel] of [tel]');
  expect(redact('BSN 111222333, bestelling 123456789 en 1027443188, totaal € 103,00')).toBe('BSN [num], bestelling 123456789 en 1027443188, totaal € 103,00');
});

test('S5: redact masks IBANs written with spaces, in lower case, or from another country', () => {
  expect(redact('Rekening NL91 ABNA 0417 1643 00 is bijgeschreven')).toBe('Rekening [iban] is bijgeschreven');
  expect(redact('naar nl91abna0417164300.')).toBe('naar [iban].');
  expect(redact('DE89 3704 0044 0532 0130 00 en BE68539007547034')).toBe('[iban] en [iban]');
  expect(redact('Bestelling NL-0042 op 12 maart, totaal € 103,00')).toBe('Bestelling NL-0042 op 12 maart, totaal € 103,00');
});

test('redact masks the name in a salutation line', () => {
  expect(redact('Beste Jan,\nuw pakket komt morgen.')).toBe('Beste …,\nuw pakket komt morgen.');
  expect(redact('Geachte heer De Vries,\n\nHierbij')).toBe('Geachte …,\n\nHierbij');
  expect(redact('Hallo Sanne-Marie, je bestelling')).toBe('Hallo …, je bestelling');
  expect(redact('  Hi Tom,')).toBe('  Hi …,');
  expect(redact('Dear Ms. Jansen,\nThanks')).toBe('Dear …,\nThanks');
  expect(redact('Beste klant, uw afspraak')).toBe('Beste …, uw afspraak');
  // Only a salutation that opens a line; the words mid-sentence and a bare "Hallo," stay.
  expect(redact('Dit is de beste keuze, zeker weten. Hallo, welkom')).toBe('Dit is de beste keuze, zeker weten. Hallo, welkom');
});

test('redact masks a Dutch postcode and the street and house number before it', () => {
  expect(redact('Kerkstraat 12, 1234 AB Amsterdam')).toBe('[adres] Amsterdam');
  expect(redact('Afleveradres: Van Heemstralaan 7a\n1234AB Utrecht')).toBe('Afleveradres: [adres] Utrecht');
  expect(redact('postcode 5461 KL')).toBe('postcode [adres]');
  expect(redact('Prins Hendrikkade 104-2, 1011 AJ AMSTERDAM')).toBe('[adres] AMSTERDAM');
});

test('redact leaves dates, times, amounts and order numbers alone', () => {
  const plain = [
    'Uw afspraak is op 12-10-2026 om 14:30 uur, € 1.234,56 of 1234,56 EUR.',
    'OP 30 SEPT 2026 OM 14:30 EN 2026 OP TIJD, 1030 AM, € 2026,00',
    'Bestelling 4402 is verzonden op 2026-09-28T10:15, totaal 49,95. Levering tussen 9:00 en 17:00.',
    'Kerkstraat 1. Bel ons op werkdagen.',
    'Factuur 2026 NL-0042 van 12 sept.',
  ];
  for (const t of plain) expect(redact(t)).toBe(t);
  expect(redact('Beste Jan, uw afspraak is op 30-09-2026 om 14:30 voor € 45,00.')).toBe('Beste …, uw afspraak is op 30-09-2026 om 14:30 voor € 45,00.');
});

test('rules classify the obvious cases without an LLM', () => {
  expect(classifyByRules({ from: 'noreply@bol.com', subject: 'Je bestelling 1027443188 is bevestigd' })).toBe('purchase');
  expect(classifyByRules({ from: 'no-reply@thuisbezorgd.nl', subject: 'Bestelbevestiging #88213' })).toBe('purchase');
  expect(classifyByRules({ from: 'no-reply@klarna.com', subject: 'Betaal in 3 delen: je betaalplan' })).toBe('bnpl');
  expect(classifyByRules({ from: 'no-reply@klarna.com', subject: 'Nieuw: 20% korting bij partners' })).toBe('marketing');
  expect(classifyByRules({ from: 'info@netflix.com', subject: 'Je factuur van Netflix', kindHint: 'invoice' })).toBe('invoice');
  expect(classifyByRules({ from: 'noreply@bol.com', subject: 'Je pakket is onderweg' })).toBe('shipping');
  expect(classifyByRules({ from: 'noreply@bol.com', subject: 'Je bestelling is verzonden' })).toBe('shipping');
  expect(classifyByRules({ from: 'noreply@zalando.nl', subject: 'Je geld is teruggestort' })).toBe('refund');
  expect(classifyByRules({ from: 'noreply@tikkie.me', subject: 'Je Tikkie is betaald' })).toBe('receipt');
  expect(classifyByRules({ from: 'x@unknown.example', subject: 'Hoi' })).toBeNull();
});

test('classify asks the model only when the rules cannot tell, with redacted text capped at 600 characters', async () => {
  const d = await db();
  const none = llmWith({ class: 'other' });
  expect(await classify(d, { from: 'noreply@bol.com', subject: 'Je bestelling 1 is bevestigd' }, 'x', { fetchImpl: none.f })).toBe('purchase');
  expect(none.sent).toHaveLength(0);
  const one = llmWith({ class: 'receipt' });
  expect(await classify(d, { from: 'x@shop.example', subject: 'Hoi' }, `Mail jan@example.com ${'a'.repeat(900)}`, { fetchImpl: one.f })).toBe('receipt');
  const user = JSON.parse(one.sent[0].messages[1].content.split('\n')[0]);
  expect(user.text).toMatch(/^Mail \[email\] a+$/);
  expect(user.text.length).toBe(600);
});

test('extract parses each fixture into the expected structure (recorded LLM)', async () => {
  const d = await db();
  for (const name of ['bol-order', 'coolblue-klarna', 'thuisbezorgd-order', 'netflix-invoice-price-change', 'zalando-refund']) {
    const fx = fixture(name);
    const { f } = llmWith(require(`../../../../tests/fixtures/mail/llm/${name}.json`));
    const [e] = await extract(d, fx.message, fx.class, { fetchImpl: f });
    expect(e).toEqual(fx.expected);
  }
});

test('extract sends only redacted text: no address, phone number or IBAN reaches the model', async () => {
  const d = await db();
  const { f, sent } = llmWith(require('../../../../tests/fixtures/mail/llm/bol-order.json'));
  await extract(d, bol.message, 'purchase', { fetchImpl: f });
  const body = JSON.stringify(sent[0].messages);
  expect(body).not.toContain('klantenservice@bol.com');
  expect(body).not.toContain('030-3103018');
  expect(body).toContain('[email]');
  expect(body).toContain('Totaal € 103,00');
});

test('extract retries once on schema failure and then throws', async () => {
  const d = await db();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined); // the adapter's expected 'llm invalid output'
  const { f, sent } = llmWith({ garbage: true }, { garbage: true });
  await expect(extract(d, bol.message, 'purchase', { fetchImpl: f })).rejects.toThrow(/schema/);
  expect(sent).toHaveLength(2);
  expect((await d.select().from(llmCalls))[0]).toEqual(expect.objectContaining({ task: 'mailExtract', promptVersion: 'mailExtract@v2', ok: 0 }));
});

test('redactReversible numbers names and addresses so the phone can put them back; the rest stays masked for good', () => {
  const r = redactReversible('Beste Jan,\nUw afspraak is op Kerkstraat 12, 1234 AB Utrecht. Beste Jan, tot dan.\nBel 06-12345678 of mail jan@example.com, IBAN NL91ABNA0417164300.\nVan Heemstralaan 7a\n5678CD Tilburg');
  expect(r.text).toBe('Beste [naam-1],\nUw afspraak is op [adres-1] Utrecht. Beste Jan, tot dan.\nBel [tel] of mail [email], IBAN [iban].\n[adres-2] Tilburg');
  expect(r.restore('[adres-1] Utrecht')).toBe('Kerkstraat 12, 1234 AB Utrecht');
  expect(r.restore('Afspraak met [naam-1] op [adres-2]')).toBe('Afspraak met Jan op Van Heemstralaan 7a 5678CD');
  // A placeholder the model made up stays as written; a masked phone or e-mail never comes back.
  expect(r.restore('[adres-9] of [naam-3], [tel]')).toBe('of, [tel]'); // unknown placeholders are dropped; fixed masks stay
  // The same address twice is one placeholder.
  expect(redactReversible('Kerkstraat 12, 1234 AB en Kerkstraat 12, 1234 AB').text).toBe('[adres-1] en [adres-1]');
});

test('extract drops a non-EUR, empty-total or implausibly dated extraction (K3)', async () => {
  const d = await db();
  const info = jest.spyOn(require('@/lib/log').log, 'info').mockImplementation(() => undefined);
  const base = require('../../../../tests/fixtures/mail/llm/bol-order.json')[0];
  const run = async (o: object) => (await extract(d, bol.message, 'purchase', { fetchImpl: llmWith([{ ...base, ...o }]).f })).length;
  expect(await run({})).toBe(1);
  expect(await run({ currency: 'USD' })).toBe(0);
  expect(await run({ total_cents: 0 })).toBe(0);
  expect(await run({ purchased_at: '2020-01-01' })).toBe(0);
  expect(await run({ purchased_at: '2030-01-01' })).toBe(0);
  expect(await run({ purchased_at: null })).toBe(1);
  // Up to 60 days before the mail an order is kept, marked: it may only update a stored order (C10). A refund is not.
  const early = (o: object) => extract(d, bol.message, 'purchase', { fetchImpl: llmWith([{ ...base, ...o }]).f });
  expect((await early({ purchased_at: '2026-09-08' }))[0].backdated).toBe(true);
  expect((await early({ purchased_at: '2026-09-11' }))[0].backdated).toBeUndefined();
  expect(await early({ purchased_at: '2026-07-01' })).toEqual([]);
  expect(await early({ purchased_at: '2026-09-08', kind: 'refund' })).toEqual([]);
  expect(info.mock.calls.map((c) => c[1])).toEqual([{ reason: 'currency' }, { reason: 'total' }, { reason: 'date' }, { reason: 'date' }, { reason: 'date' }, { reason: 'date' }]); // codes only
});
