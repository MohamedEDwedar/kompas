import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { MAIL_TASK_PROMPT } from '@/integrations/llm/prompts/mailTask';
import { log } from '@/lib/log';
import { extractTask } from '../extractTask';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key: the model classifies (Task 4b)

// Mail triage spec §4.3: an appointment or action mail → one call to the owner's model (mailTask@v5) for title,
// summary, dates, place and action; dates are validated against the mail's receipt.

/** A fetch that answers each chat call with the next content (a string is sent as-is), and keeps what was sent. */
function llmWith(...contents: unknown[]) {
  const sent: { messages: { role: string; content: string }[] }[] = [];
  const f = (async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    const c = contents[Math.min(sent.length - 1, contents.length - 1)];
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: typeof c === 'string' ? c : JSON.stringify(c) } }] }) };
  }) as unknown as typeof fetch;
  return { f, sent };
}

async function db() {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  return db;
}

// Monday 28 Sep 2026, 10:15 in Amsterdam.
const H = { from: 'Tandartspraktijk Zuid <afspraken@tandarts-zuid.nl>', subject: 'Uw afspraak op woensdag', receivedAt: '2026-09-28T08:15:00.000Z' };
const TEXT = 'Beste Jan, uw controle is woensdag 30 september om 14:30 bij Tandartspraktijk Zuid, Kerkstraat 1. Bel 06-12345678 bij verhindering.';
const ANSWER: Record<string, string | boolean | null> = {
  title: 'Tandarts controle',
  summary: 'Controle bij de tandarts op woensdag 30 september om 14:30.',
  startsAt: '2026-09-30T14:30',
  endsAt: '2026-09-30T15:00',
  previousStartsAt: null,
  dueAt: null,
  place: 'Tandartspraktijk Zuid, Kerkstraat 1',
  action: null,
  cancelled: false,
  reference: null,
};

test('maps a model answer and sends the domain, redacted subject and text, and the Amsterdam receipt time', async () => {
  const d = await db();
  const { f, sent } = llmWith(ANSWER);
  expect(await extractTask(d, H, TEXT, { fetchImpl: f })).toEqual(ANSWER);
  expect(sent).toHaveLength(1);
  const [system, user] = sent[0].messages;
  expect(system.content).toBe(MAIL_TASK_PROMPT.system);
  expect(user.content).toContain('FROM: tandarts-zuid.nl');
  expect(user.content).not.toContain('afspraken@');
  expect(user.content).toContain('SUBJECT: Uw afspraak op woensdag');
  expect(user.content).toContain('RECEIVED: 2026-09-28 10:15 (Monday)');
  expect(user.content).toContain('Bel [tel] bij verhindering.');
  expect(user.content).toContain('Beste [naam-1], uw controle');
  expect(user.content).not.toContain('Jan');
  const [call] = await d.select().from(llmCalls);
  expect(call).toMatchObject({ task: 'mailTask', promptVersion: 'mailTask@v5', ok: 1 });
});

// Follow-up to the privacy fix: addresses and greeting names are masked on the wire as numbered placeholders and
// put back on the phone, so the saved task still says where to go.
test('the model sees no address or name; the saved task has them back', async () => {
  const d = await db();
  const text = 'Beste Jan,\nUw afspraak is woensdag 30 september om 14:30 op Kerkstraat 12, 1234 AB Utrecht. Tot dan.';
  const { f, sent } = llmWith({ ...ANSWER, title: 'Afspraak [naam-1]', summary: 'Afspraak op [adres-1] Utrecht.', place: '[adres-1] Utrecht', action: null });
  const x = await extractTask(d, H, text, { fetchImpl: f });
  const user = sent[0].messages[1].content;
  expect(user).not.toMatch(/Kerkstraat|1234 AB|Jan\b/);
  expect(user).toContain('op [adres-1] Utrecht');
  expect(user).toContain('Beste [naam-1],');
  expect(sent[0].messages[0].content).toMatch(/copy them exactly/);
  expect(x).toMatchObject({ title: 'Afspraak Jan', summary: 'Afspraak op Kerkstraat 12, 1234 AB Utrecht.', place: 'Kerkstraat 12, 1234 AB Utrecht' });
});

test('a placeholder the phone cannot restore (one the model invents) is dropped, never shown', async () => {
  const d = await db();
  const { f } = llmWith({ ...ANSWER, place: '[adres-4]', title: 'Controle bij [naam-7], tandarts' });
  const x = (await extractTask(d, H, 'Afspraak op Kerkstraat 12, 1234 AB Utrecht.', { fetchImpl: f }))!;
  expect(x.place).toBeNull();
  expect(x.title).toBe('Controle bij, tandarts');
  expect(x.title).not.toMatch(/\[(naam|adres)-\d+\]/);
});

test('a restored title still fits its 60 characters', async () => {
  const d = await db();
  const { f } = llmWith({ ...ANSWER, title: 'Afspraak op [adres-1] bij de tandarts voor controle' });
  const x = await extractTask(d, H, 'Kom naar Prinses Margrietlaan 104-2, 1234 AB Utrecht.', { fetchImpl: f });
  expect(x!.title.length).toBeLessThanOrEqual(60);
  expect(x!.title).toMatch(/^Afspraak op Prinses Margrietlaan 104-2, 1234 AB/);
});

test('a start before the day before receipt or after 400 days becomes null, and so does an end before the start', async () => {
  const d = await db();
  const run = async (patch: Record<string, string | null>) => extractTask(d, H, TEXT, { fetchImpl: llmWith({ ...ANSWER, ...patch }).f });
  expect((await run({ startsAt: '2026-09-26T09:00', endsAt: null }))!.startsAt).toBeNull();
  expect((await run({ startsAt: '2026-09-27T09:00', endsAt: null }))!.startsAt).toBe('2026-09-27T09:00');
  expect((await run({ startsAt: '2027-11-02T09:00', endsAt: null }))!.startsAt).toBe('2027-11-02T09:00');
  expect((await run({ startsAt: '2027-11-03T09:00', endsAt: null }))!.startsAt).toBeNull();
  expect((await run({ startsAt: '2026-02-30T09:00', endsAt: null }))!.startsAt).toBeNull(); // not a calendar day
  expect((await run({ startsAt: '2026-09-30T25:00', endsAt: null }))!.startsAt).toBeNull();
  expect((await run({ endsAt: '2026-09-30T14:00' }))!.endsAt).toBeNull();
  expect((await run({ startsAt: null }))!.endsAt).toBeNull();
  expect((await run({ startsAt: null, endsAt: null, dueAt: '2028-01-01' }))!.dueAt).toBeNull();
  expect((await run({ startsAt: null, endsAt: null, dueAt: '2026-10-05' }))!.dueAt).toBe('2026-10-05');
});

// Review B1: a moved appointment names its old start, so the task it moves is found by that day.
test('a move keeps its previous start (a day alone too); an unreal one becomes null', async () => {
  const d = await db();
  const run = async (previousStartsAt: unknown) => (await extractTask(d, H, TEXT, { fetchImpl: llmWith({ ...ANSWER, previousStartsAt }).f }))!.previousStartsAt;
  expect(await run('2026-09-29T09:00')).toBe('2026-09-29T09:00');
  expect(await run('2026-09-29')).toBe('2026-09-29');
  expect(await run('2026-02-30')).toBeNull();
  expect(await run(null)).toBeNull();
});

test('a title over 60 characters is cut at a word; the summary is one line of at most 140', async () => {
  const d = await db();
  const title = 'Afspraak maken voor de jaarlijkse controle van de cv-ketel bij Feenstra Verwarming';
  const summary = `Feenstra vraagt\nje om ${'een afspraak te maken '.repeat(10)}`;
  const r = await extractTask(d, H, TEXT, { fetchImpl: llmWith({ ...ANSWER, title, summary }).f });
  expect(r!.title).toBe('Afspraak maken voor de jaarlijkse controle van de cv-ketel');
  expect(r!.title.length).toBeLessThanOrEqual(60);
  expect(r!.summary!.length).toBeLessThanOrEqual(140);
  expect(r!.summary).not.toContain('\n');
  const oneLine = summary.replace(/\s+/g, ' ');
  expect(oneLine.startsWith(r!.summary!)).toBe(true);
  expect(oneLine[r!.summary!.length]).toBe(' '); // cut at a word
});

test('blank optional strings become null; missing optional fields default', async () => {
  const d = await db();
  const r = await extractTask(d, H, TEXT, { fetchImpl: llmWith({ title: 'Tandarts', summary: '  ', place: '', startsAt: '2026-09-30T14:30' }).f });
  expect(r).toEqual({ title: 'Tandarts', summary: null, startsAt: '2026-09-30T14:30', endsAt: null, previousStartsAt: null, dueAt: null, place: null, action: null, cancelled: false, reference: null });
});

test('an empty text still extracts from the subject', async () => {
  const d = await db();
  const { f, sent } = llmWith({ ...ANSWER, place: null });
  expect(await extractTask(d, H, '', { fetchImpl: f })).toMatchObject({ title: 'Tandarts controle' });
  expect(sent[0].messages[1].content).toMatch(/SUBJECT: Uw afspraak op woensdag/);
});

test('no model configured → null, without a call', async () => {
  const { db: d } = makeTestDb();
  const { f, sent } = llmWith(ANSWER);
  expect(await extractTask(d, H, TEXT, { fetchImpl: f })).toBeNull();
  expect(sent).toHaveLength(0);
});

test('invalid JSON (after the one retry) → null, logged', async () => {
  const d = await db();
  const warn = jest.spyOn(log, 'warn');
  const { f, sent } = llmWith('Sorry, I cannot help with that.');
  expect(await extractTask(d, H, TEXT, { fetchImpl: f })).toBeNull();
  expect(sent).toHaveLength(2);
  expect(warn).toHaveBeenCalledWith('mail task extraction failed', expect.objectContaining({ code: 'invalid-output' }));
  warn.mockRestore();
});

// C10: the booking number. A masked or over-long one is no number, and never fails the rest of the answer.
test.each([
  [' BK-2026/77 ', 'BK-2026/77'],
  [48213, '48213'],
  ['[num]', null],
  ['BK-[tel]', null],
  ['A'.repeat(60), 'A'.repeat(60)],
  ['A'.repeat(61), null],
  ['', null],
  [{ no: 1 }, null],
])('reference %j is read as %j', async (given, read) => {
  const d = await db();
  const { f } = llmWith({ ...ANSWER, reference: given });
  expect(await extractTask(d, H, TEXT, { fetchImpl: f })).toMatchObject({ title: 'Tandarts controle', reference: read });
});

test('the prompt asks for a booking number, never a customer or account number', () => {
  expect(MAIL_TASK_PROMPT.system).toContain('"reference"');
  expect(MAIL_TASK_PROMPT.system).toMatch(/never a customer or account number/i);
});
