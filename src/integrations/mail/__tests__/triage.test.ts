import { makeTestDb } from '@/data/__tests__/testDb';
import { bandOf, changeKind, taskWanted, triageMail, triageState, TRIAGE_QUESTIONS, type Triage } from '../triage';
import { CHANGE_QUESTION, TRIAGE_PROMPT_VERSION } from '../triageQuestions';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async () => null) }));

// Mail triage spec §4.2–4.3 with the T5 rulings: one Jev request per mail with five atomic questions, combined
// in code into act / check / ignore decisions.

const reply = (body: unknown) =>
  ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body }) as unknown as Response;

const choice = (c: string, confidence: number) => ({ type: 'choice', choice: c, confidence, probabilities: { [c]: confidence, none: 1 - confidence } });
const score = (s: number, confidence = 0.8) => ({ type: 'score', score: s, confidence, legend: {}, probabilities: { '0': 0.1, '1': 0.2, '2': 0.3, '3': 0.4 } });
const noul = (n: number) => ({ type: 'noul', noul: n });

/** A recorded-shape Jev reply: an energy bill due this week (values made up, shape from docs/typesafe.md). */
const FIXTURE = {
  model: 'jev-1.13.0',
  answers: {
    payment: choice('invoice', 0.91),
    appointment: choice('none', 0.88),
    needs_action: noul(0.83),
    urgency: score(2.4, 0.7),
    is_bulk: noul(0.04),
  },
  usage: { input_tokens: 412, output_tokens: 0 },
};

describe('bandOf', () => {
  test.each([
    [0.49, 'ignore'],
    [0.5, 'check'],
    [0.79, 'check'],
    [0.8, 'act'],
    [0, 'ignore'],
    [1, 'act'],
  ] as const)('%s → %s', (c, band) => expect(bandOf(c)).toBe(band));
});

describe('triageState', () => {
  // 23:30 UTC on 27 Sep is already 28 Sep in Amsterdam (CEST); both days are Amsterdam days (T6 ruling).
  const NOW = new Date('2026-09-29T08:00:00Z');
  const RECEIVED = '2026-09-27T23:30:00Z';

  test('keeps the display name and domain, drops the local part, and masks IBAN and phone in the text', () => {
    const s = triageState({ from: 'Energie Direct <jan.jansen@energiedirect.nl>', subject: 'Uw factuur', receivedAt: RECEIVED }, 'Betaal op NL91ABNA0417164300 of bel 06-12345678.', NOW);
    expect(s.mail.from).toBe('Energie Direct (energiedirect.nl)');
    expect(JSON.stringify(s)).not.toContain('jan.jansen');
    expect(s.mail.subject).toBe('Uw factuur');
    expect(s.mail.text).toBe('Betaal op [iban] of bel [tel].');
  });

  test('carries the Amsterdam day the mail arrived and today, so urgency is judged against dates', () => {
    const s = triageState({ from: 'a@b.nl', subject: 's', receivedAt: RECEIVED }, 't', NOW);
    expect(s.mail.received).toBe('2026-09-28');
    expect(s.today).toBe('2026-09-29');
  });

  test('a bare address keeps only its domain; the text is cut at 600 characters', () => {
    const s = triageState({ from: 'noreply@tandarts.nl', subject: 'Afspraak', receivedAt: RECEIVED }, 'a'.repeat(900), NOW);
    expect(s.mail.from).toBe('tandarts.nl');
    expect(s.mail.text).toHaveLength(600);
  });

  test('a display name that is itself an address is masked', () => {
    expect(triageState({ from: '"jan@x.nl" <jan@x.nl>', subject: '', receivedAt: RECEIVED }, '', NOW).mail.from).toBe('[email] (x.nl)');
  });

  test('a mail with no text body keeps an empty text', () => {
    expect(triageState({ from: 'a@b.nl', subject: 'Uitnodiging', receivedAt: RECEIVED }, '', NOW)).toEqual({ mail: { from: 'b.nl', subject: 'Uitnodiging', received: '2026-09-28', text: '' }, today: '2026-09-29' });
  });
});

describe('TRIAGE_QUESTIONS', () => {
  test('five atomic questions: two choices, a four-level score and two nouls, in English', () => {
    expect(Object.keys(TRIAGE_QUESTIONS).sort()).toEqual(['appointment', 'is_bulk', 'needs_action', 'payment', 'urgency']);
    const q = TRIAGE_QUESTIONS;
    expect(q.payment.type).toBe('choice');
    expect(q.payment.type === 'choice' && Object.keys(q.payment.criteria)).toEqual(['none', 'purchase', 'receipt', 'bnpl', 'invoice', 'refund', 'shipping']);
    expect(q.appointment.type === 'choice' && Object.keys(q.appointment.criteria)).toEqual(['none', 'new', 'changed_or_cancelled', 'reminder', 'needs_booking']);
    expect(q.urgency.type === 'score' && q.urgency.criteria).toHaveLength(4);
    expect(q.needs_action.type).toBe('noul');
    expect(q.is_bulk.type).toBe('noul');
    // Every question points at the structured state by path.
    for (const [, v] of Object.entries(q)) expect(JSON.stringify(v.instructions)).toMatch(/`mail(\.\w+)?`/);
    // Urgency is judged against the dates in the state, not the model's own idea of today.
    expect(q.urgency.instructions).toContain('`mail.received`');
    expect(q.urgency.instructions).toContain('`today`');
    expect(TRIAGE_PROMPT_VERSION).toBe('triage@v2');
  });
});

describe('triageMail', () => {
  test('sends the five questions over the structured state in one request and maps the reply', async () => {
    const { db } = makeTestDb();
    const sent: any[] = [];
    const f = (async (_u: string, init: any) => { sent.push(JSON.parse(init.body)); return reply(FIXTURE); }) as unknown as typeof fetch;
    const t = await triageMail(db, 'k', { from: 'Energie Direct <klant@energiedirect.nl>', subject: 'Uw factuur', receivedAt: '2026-09-28T08:00:00Z' }, 'Betaal € 84,20 voor 3 oktober.', new Date('2026-09-28T09:00:00Z'), f);
    expect(sent).toHaveLength(1);
    expect(sent[0].state).toEqual({ mail: { from: 'Energie Direct (energiedirect.nl)', subject: 'Uw factuur', received: '2026-09-28', text: 'Betaal € 84,20 voor 3 oktober.' }, today: '2026-09-28' });
    expect(sent[0].questions).toEqual(JSON.parse(JSON.stringify(TRIAGE_QUESTIONS)));
    expect(t).toEqual<Triage>({
      payment: { cls: 'invoice', band: 'act', confidence: 0.91 },
      appointment: { kind: 'none', band: 'act', confidence: 0.88 },
      action: { needed: 0.83, band: 'act', level: 'this_week' },
      bulk: 0.04,
    });
  });

  test('a mail with empty text still asks Jev on sender and subject', async () => {
    const { db } = makeTestDb();
    const sent: any[] = [];
    const f = (async (_u: string, init: any) => {
      sent.push(JSON.parse(init.body));
      return reply({ answers: { ...FIXTURE.answers, payment: choice('none', 0.95), appointment: choice('new', 0.62), needs_action: noul(0.2), urgency: score(0.6) } });
    }) as unknown as typeof fetch;
    const t = await triageMail(db, 'k', { from: 'agenda@kapper.nl', subject: 'Uitnodiging: knippen do 1 okt 10:00', receivedAt: '2026-09-28T08:00:00Z' }, '', new Date('2026-09-28T09:00:00Z'), f);
    expect(sent[0].state.mail.text).toBe('');
    expect(t.appointment).toEqual({ kind: 'new', band: 'check', confidence: 0.62 });
    expect(t.action).toEqual({ needed: 0.2, band: 'ignore', level: 'can_wait' });
  });

  test('a Jev failure propagates (the mail step decides what to do)', async () => {
    const { db } = makeTestDb();
    const f = (async () => ({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) })) as unknown as typeof fetch;
    await expect(triageMail(db, 'k', { from: 'a@b.nl', subject: 's', receivedAt: '2026-09-28T08:00:00Z' }, 't', new Date('2026-09-28T09:00:00Z'), f)).rejects.toThrow('typesafe 500');
  });
});

describe('taskWanted', () => {
  const t = (p: Partial<{ appt: [Triage['appointment']['kind'], number]; action: [number, Triage['action']['level']] }> = {}): Triage => {
    const [kind, ac] = p.appt ?? ['none', 0.95];
    const [needed, level] = p.action ?? [0.1, 'none'];
    return {
      payment: { cls: 'none', band: 'act', confidence: 0.9 },
      appointment: { kind, band: bandOf(ac), confidence: ac },
      action: { needed, band: bandOf(needed), level },
      bulk: 0.1,
    };
  };

  test('appointment new at 0.9 → appointment, no check', () => {
    expect(taskWanted(t({ appt: ['new', 0.9] }))).toEqual({ kind: 'appointment', needsCheck: false, urgency: 0, change: false, confidence: 0.9 });
  });

  test('appointment at 0.6 → appointment that needs a check', () => {
    expect(taskWanted(t({ appt: ['reminder', 0.6] }))).toMatchObject({ kind: 'appointment', needsCheck: true });
  });

  test('appointment at 0.4 with an action today at 0.85 → action, urgency 3', () => {
    expect(taskWanted(t({ appt: ['new', 0.4], action: [0.85, 'today'] }))).toEqual({ kind: 'action', needsCheck: false, urgency: 3, change: false, confidence: 0.85 });
  });

  test('an appointment carries the urgency too', () => {
    expect(taskWanted(t({ appt: ['needs_booking', 0.8], action: [0.9, 'this_week'] }))).toMatchObject({ kind: 'appointment', urgency: 2 });
  });

  test('action this_week at the band edges: 0.49 ignored, 0.50 and 0.79 checked, 0.80 acted on', () => {
    expect(taskWanted(t({ action: [0.49, 'this_week'] }))).toBeNull();
    expect(taskWanted(t({ action: [0.5, 'this_week'] }))).toMatchObject({ kind: 'action', needsCheck: true, urgency: 2 });
    expect(taskWanted(t({ action: [0.79, 'this_week'] }))).toMatchObject({ kind: 'action', needsCheck: true });
    expect(taskWanted(t({ action: [0.8, 'this_week'] }))).toMatchObject({ kind: 'action', needsCheck: false });
  });

  test('appointment at the band edges', () => {
    expect(taskWanted(t({ appt: ['new', 0.49] }))).toBeNull();
    expect(taskWanted(t({ appt: ['new', 0.5] }))).toMatchObject({ needsCheck: true });
    expect(taskWanted(t({ appt: ['new', 0.79] }))).toMatchObject({ needsCheck: true });
    expect(taskWanted(t({ appt: ['new', 0.8] }))).toMatchObject({ needsCheck: false });
  });

  test('an action that can wait → null', () => {
    expect(taskWanted(t({ action: [0.95, 'can_wait'] }))).toBeNull();
  });

  test('changed_or_cancelled → change true', () => {
    expect(taskWanted(t({ appt: ['changed_or_cancelled', 0.85] }))).toMatchObject({ kind: 'appointment', change: true });
  });

  test('all none → null', () => {
    expect(taskWanted(t())).toBeNull();
  });
});

// Review B4: a change mail without a model gets one more question, only that one.
describe('changeKind', () => {
  const H = { from: 'Kapper <agenda@kapper.nl>', subject: 'Uw afspraak is geannuleerd', receivedAt: '2026-09-19T08:00:00Z' };
  const NOW = new Date('2026-09-20T10:00:00Z');
  function reply(choice: string, confidence: number) {
    const sent: { questions: Record<string, unknown>; state: unknown }[] = [];
    const f = (async (_u: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ answers: { change: { type: 'choice', choice, confidence, probabilities: { [choice]: confidence } } } }) };
    }) as unknown as typeof fetch;
    return { f, sent };
  }

  test('asks the change question alone, over the same state as the triage', async () => {
    const { db } = makeTestDb();
    const { f, sent } = reply('cancelled', 0.9);
    expect(await changeKind(db, 'k', H, 'Helaas moeten wij uw afspraak annuleren.', NOW, f)).toBe('cancelled');
    expect(Object.keys(sent[0].questions)).toEqual(['change']);
    expect(sent[0].questions.change).toEqual(CHANGE_QUESTION);
    expect(sent[0].state).toEqual(triageState(H, 'Helaas moeten wij uw afspraak annuleren.', NOW));
  });

  test('an answer below the check band counts as other', async () => {
    const { db } = makeTestDb();
    expect(await changeKind(db, 'k', H, '', NOW, reply('cancelled', 0.4).f)).toBe('other');
    expect(await changeKind(db, 'k', H, '', NOW, reply('moved', 0.6).f)).toBe('moved');
  });
});
