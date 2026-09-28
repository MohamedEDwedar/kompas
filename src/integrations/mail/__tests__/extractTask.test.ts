import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import { setTaskConfig } from '@/integrations/llm/settings';
import { MAIL_TASK_PROMPT } from '@/integrations/llm/prompts/mailTask';
import { log } from '@/lib/log';
import { extractTask } from '../extractTask';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key: the model classifies (Task 4b)

// Mail triage spec §4.3: an appointment or action mail → one call to the owner's model (mailTask@v1) for title,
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
  dueAt: null,
  place: 'Tandartspraktijk Zuid, Kerkstraat 1',
  action: null,
  cancelled: false,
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
  expect(user.content).toContain('Beste …, uw controle');
  expect(user.content).not.toContain('Jan');
  const [call] = await d.select().from(llmCalls);
  expect(call).toMatchObject({ task: 'mailTask', promptVersion: 'mailTask@v1', ok: 1 });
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
  expect(r).toEqual({ title: 'Tandarts', summary: null, startsAt: '2026-09-30T14:30', endsAt: null, dueAt: null, place: null, action: null, cancelled: false });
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
  expect(warn).toHaveBeenCalledWith('mail task extraction failed', expect.objectContaining({ code: 'invalid-json' }));
  warn.mockRestore();
});
