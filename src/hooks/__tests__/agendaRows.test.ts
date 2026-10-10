import { buildAgenda, type AgendaPayment, type AgendaTask } from '@/engine/agenda';
import { DEMO_AGENDA, DEMO_AGENDA_DAY } from '@/data/demo/agenda';
import { paymentRoute } from '@/screens/agendaRoutes';
import { buildAgendaSections, pastRowOf } from '../agendaRows';

const today = '2026-10-05';
const now = new Date('2026-10-05T08:00:00Z');
const T = (o: Partial<AgendaTask>): AgendaTask => ({ id: 1, source: 'manual', kind: 'appointment', title: 'Dentist', startsAt: null, endsAt: null, dueAt: null, dueTime: null, place: null, notes: null, alertMode: null, status: 'open', urgency: 0, sender: '', ...o });
const rent: AgendaPayment = { key: 'pay:fixed_cost:1:2026-10-05', source: 'fixed_cost', label: 'Rent', amountCents: 115000, day: '2026-10-05', target: { type: 'commitment', id: 1 } };
const sections = (tasks: AgendaTask[], payments: AgendaPayment[] = [], lang: 'en' | 'nl' | 'ar' = 'en') =>
  buildAgendaSections(buildAgenda({ today, tasks, payments, filter: 'all' }), { lang, today, now });

test('section titles: Overdue, Today, Tomorrow, a dated day with its weekday, No date', () => {
  const s = sections([
    T({ id: 1, kind: 'action', dueAt: '2026-10-01' }), T({ id: 2, startsAt: '2026-10-05T09:00' }), T({ id: 3, startsAt: '2026-10-06T09:00' }),
    T({ id: 4, startsAt: '2026-10-08T09:00' }), T({ id: 5, kind: 'action' }),
  ]);
  expect(s.map((x) => x.title)).toEqual(['Overdue', 'Today', 'Tomorrow', 'Thu 8 Oct', 'No date']);
  expect(sections([T({ startsAt: '2026-10-08T09:00' })], [], 'nl')[0].title).toBe('do 8 okt');
  expect(sections([T({ startsAt: '2026-10-08T09:00' })], [], 'ar')[0].title).toMatch(/^الخميس /);
});

test('a timed typed row: hour, place, source, alert time; a payment row: all day, source, amount', () => {
  const [section] = sections([T({ startsAt: '2026-10-05T10:30', place: 'Centrum' })], [rent]);
  const [pay, appt] = section.rows; // the engine lists an all-day row before a timed one
  expect(appt.sub).toBe('10:30 · Centrum · Added by hand');
  expect(appt.alert).toBe('Alert 09:30');
  expect(pay).toMatchObject({ title: 'Rent', sub: 'All day · Fixed cost', tick: false });
  expect(pay.amount).toContain('1,150');
});

test('a to-do has a tick and, dated, says All day; overdue says "by <day>"; undated says only its source', () => {
  const s = sections([T({ id: 1, kind: 'action', dueAt: '2026-10-06' }), T({ id: 2, kind: 'action', dueAt: '2026-09-17', source: 'mail', sender: 'info@school.nl' }), T({ id: 3, kind: 'action' })]);
  expect(s.map((x) => x.title)).toEqual(['Overdue', 'Tomorrow', 'No date']);
  expect(s[0].rows[0]).toMatchObject({ sub: 'by 17 Sep · E-mail · School', tick: true, alert: null });
  expect(s[1].rows[0]).toMatchObject({ sub: 'All day · Added by hand', alert: 'Alert 09:00', tick: true });
  expect(s[2].rows[0].sub).toBe('Added by hand');
});

test('an alert on another day says the day before', () => {
  const [s] = sections([T({ kind: 'action', dueAt: '2026-10-06', alertMode: '1d' })]);
  expect(s.rows[0].alert).toBe('Alert the day before 09:00');
});

test('the chips: urgent, check, changed, cancelled; a cancelled row shows no alert', () => {
  const s = sections([
    T({ id: 1, kind: 'action', urgency: 3, needsCheck: true, source: 'mail', sender: 'a@b.nl' }),
    T({ id: 2, startsAt: '2026-10-05T19:30', source: 'mail', sender: 'a@b.nl', alertMode: '1h', change: 'cancelled' }),
    T({ id: 3, startsAt: '2026-10-05T20:30', source: 'mail', sender: 'a@b.nl', change: 'changed' }),
  ]);
  const by = Object.fromEntries(s.flatMap((x) => x.rows).map((r) => [r.taskId, r]));
  expect(by[1].chips).toEqual(['Urgent', 'Is this right?']);
  expect(by[2]).toMatchObject({ chips: ['Cancelled'], alert: null });
  expect(by[3].chips).toEqual(['Changed']);
});

test('while to-dos are shared, a mail row is flagged "only on this phone"', () => {
  const view = buildAgenda({ today, tasks: [T({ id: 1, source: 'mail', sender: 'a@b.nl', kind: 'action' }), T({ id: 2, kind: 'action' })], payments: [], filter: 'all' });
  const rows = buildAgendaSections(view, { lang: 'en', today, now, sharing: true })[0].rows;
  expect(rows.map((r) => !!r.mailOnly)).toEqual([true, false]);
});

test('an appointment already past is greyed; Past names the day of an appointment and fills a to-do ring', () => {
  const [s] = sections([T({ id: 1, source: 'mail', sender: 'praktijk@tandarts.nl', startsAt: '2026-10-03T09:00', status: 'done' })]);
  expect(s.title).toBe('Sat 3 Oct');
  expect(s.rows[0]).toMatchObject({ tone: 'past', alert: null, done: true });
  const [appt, todo, typed] = DEMO_AGENDA(null).past.map((k) => pastRowOf(k, 'en'));
  expect(appt).toMatchObject({ title: 'Oudergesprek', sub: '10 Sep 19:00 · E-mail · School', tick: false, tone: 'past' });
  expect(todo).toMatchObject({ sub: 'E-mail · Utrecht', tick: true, done: true });
  expect(typed.sub).toBe('Added by hand');
});

test('the demo Agenda produces the prototype frame, in English and Dutch', () => {
  const d = DEMO_AGENDA(null);
  const build = (lang: 'en' | 'nl') => buildAgendaSections(buildAgenda({ today: DEMO_AGENDA_DAY, tasks: d.tasks, payments: d.payments, filter: 'all' }), { lang, today: DEMO_AGENDA_DAY, now });
  const en = build('en');
  expect(en.map((x) => x.title)).toEqual(['Overdue', 'Today', 'Tomorrow', 'Thu 8 Oct', 'Mon 12 Oct', 'No date']);
  expect(en.map((x) => x.rows.map((r) => [r.title, r.sub, r.alert, r.chips.join(',')]))).toEqual([
    [['Formulier school terugsturen', 'by 17 Sep · E-mail · School', null, 'Is this right?']],
    [['Rent', 'All day · Fixed cost', null, '']],
    // The engine lists an all-day row before a timed one (the frame shows them the other way round: reported to the controller).
    [['Huurverhoging bekijken', 'All day · Added by hand', 'Alert 09:00', ''], ['Klarna', 'All day · Outstanding', null, ''], ['Tandarts — controle', '10:30 · Tandartspraktijk Centrum · E-mail · Tandarts', 'Alert 09:30', '']],
    [['Energy', 'All day · Notice deadline', null, ''], ['Informatieavond', '19:30 · E-mail · School', null, 'Cancelled']],
    [['Keuring auto', '09:00 · E-mail · Garage', null, 'Changed']],
    [['Paspoort verlengen — afspraak maken', 'E-mail · Utrecht', null, 'Urgent']],
  ]);
  expect(build('nl')[3].title).toBe('do 8 okt');
});

test('Arabic keeps the time in an LTR isolate and the digits of the language', () => {
  const [s] = sections([T({ startsAt: '2026-10-05T10:30', alertMode: '1h' })], [], 'ar');
  expect(s.rows[0].sub).toContain('\u2066١٠:٣٠\u2069');
  expect(s.rows[0].alert).toContain('\u2066٠٩:٣٠\u2069');
});

test('payment rows open their page; a shared (negative id) fixed cost opens Shared costs', () => {
  expect(paymentRoute({ type: 'commitment', id: 4 })).toBe('/plan/fixed/4');
  expect(paymentRoute({ type: 'commitment', id: -7 })).toBe('/plan/shared');
  expect(paymentRoute({ type: 'liability', id: 1 })).toBe('/plan/outstanding');
});
