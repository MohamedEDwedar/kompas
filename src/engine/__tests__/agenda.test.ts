import { amsterdamDay } from '@/lib/dateMath';
import { alertAtFor, buildAgenda, minusMinutes, nextItems, type AgendaPayment, type AgendaTask } from '../agenda';

const T = (o: Partial<AgendaTask>): AgendaTask => ({
  id: 1, source: 'manual', kind: 'appointment', title: 't', startsAt: null, endsAt: null, dueAt: null, dueTime: null, place: null, notes: null,
  alertMode: null, status: 'open', urgency: 0, sender: '', ...o,
});
const P = (o: Partial<AgendaPayment>): AgendaPayment => ({ key: 'pay:fixed_cost:1:2026-10-23', source: 'fixed_cost', label: 'Rent', amountCents: 115000, day: '2026-10-23', target: { type: 'commitment', id: 1 }, ...o });

describe('alertAtFor', () => {
  test('a typed timed item alerts 1 h before by default', () => {
    expect(alertAtFor(T({ startsAt: '2026-10-08T10:30' }))).toBe('2026-10-08T09:30');
  });
  test('a typed all-day item alerts at 09:00 on the day by default', () => {
    expect(alertAtFor(T({ kind: 'action', dueAt: '2026-10-08' }))).toBe('2026-10-08T09:00');
  });
  test('15 min, at time and 1 day before on a timed item', () => {
    const base = { startsAt: '2026-10-08T10:30' };
    expect(alertAtFor(T({ ...base, alertMode: '15m' }))).toBe('2026-10-08T10:15');
    expect(alertAtFor(T({ ...base, alertMode: 'at' }))).toBe('2026-10-08T10:30');
    expect(alertAtFor(T({ ...base, alertMode: '1d' }))).toBe('2026-10-07T10:30');
  });
  test('an all-day item cannot subtract minutes: 1 h and 15 min fall back to 09:00 on the day; 1 day before is 09:00 the day before', () => {
    const base = { kind: 'action' as const, dueAt: '2026-10-08' };
    expect(alertAtFor(T({ ...base, alertMode: '1h' }))).toBe('2026-10-08T09:00');
    expect(alertAtFor(T({ ...base, alertMode: '15m' }))).toBe('2026-10-08T09:00');
    expect(alertAtFor(T({ ...base, alertMode: '1d' }))).toBe('2026-10-07T09:00');
  });
  test('1 h before 00:30 is 23:30 the day before', () => {
    expect(alertAtFor(T({ startsAt: '2026-10-08T00:30' }))).toBe('2026-10-07T23:30');
  });
  test('a typed to-do with a time uses it', () => {
    expect(alertAtFor(T({ kind: 'action', dueAt: '2026-10-08', dueTime: '17:00' }))).toBe('2026-10-08T16:00');
  });
  test('none, and an undated item, have no alert', () => {
    expect(alertAtFor(T({ startsAt: '2026-10-08T10:30', alertMode: 'none' }))).toBeNull();
    expect(alertAtFor(T({ kind: 'action' }))).toBeNull();
  });
  test('a mail appointment with no chosen alert keeps 18:00 the evening before; a mail action has none', () => {
    expect(alertAtFor(T({ source: 'mail', startsAt: '2026-10-08T10:30' }))).toBe('2026-10-07T18:00');
    expect(alertAtFor(T({ source: 'mail', dueAt: '2026-10-08' }))).toBe('2026-10-07T18:00');
    expect(alertAtFor(T({ source: 'mail', kind: 'action', dueAt: '2026-10-08' }))).toBeNull();
  });
  test('minusMinutes is wall-clock arithmetic', () => {
    expect(minusMinutes('2026-03-01T00:10', 20)).toBe('2026-02-28T23:50');
  });
});

describe('buildAgenda', () => {
  const today = '2026-10-05';
  const run = (tasks: AgendaTask[], payments: AgendaPayment[] = [], filter: 'all' | 'appointments' | 'todos' | 'payments' = 'all') => buildAgenda({ today, tasks, payments, filter });

  test('groups by day, timed first by time, then all-day, then appointment, to-do, payment', () => {
    const v = run([
      T({ id: 1, title: 'B', startsAt: '2026-10-06T14:00' }),
      T({ id: 2, title: 'A', startsAt: '2026-10-06T09:00' }),
      T({ id: 3, title: 'Z', kind: 'action', dueAt: '2026-10-06' }),
    ], [P({ day: '2026-10-06', key: 'p1' })]);
    expect(v.days.map((d) => d.day)).toEqual(['2026-10-06']);
    expect(v.days[0].items.map((i) => i.title)).toEqual(['A', 'B', 'Z', 'Rent']);
  });

  test('an appointment known by its day only is all-day', () => {
    const v = run([T({ kind: 'appointment', dueAt: '2026-10-07' })]);
    expect(v.days[0].items[0]).toMatchObject({ day: '2026-10-07', time: null, type: 'appointment' });
  });

  test('open to-dos before today are overdue; undated ones are in noDate; done and dismissed to-dos are not listed', () => {
    const v = run([
      T({ id: 1, kind: 'action', dueAt: '2026-10-01' }),
      T({ id: 2, kind: 'action' }),
      T({ id: 3, kind: 'action', dueAt: '2026-10-08', status: 'done' }),
      T({ id: 4, kind: 'action', dueAt: '2026-10-08', status: 'dismissed' }),
    ]);
    expect(v.overdue.map((i) => i.taskId)).toEqual([1]);
    expect(v.noDate.map((i) => i.taskId)).toEqual([2]);
    expect(v.days).toEqual([]);
  });

  test('a past appointment is greyed for 7 days, then gone; dismissed ones never show', () => {
    const v = run([
      T({ id: 1, startsAt: '2026-10-02T09:00', status: 'done' }),
      T({ id: 2, startsAt: '2026-09-28T09:00', status: 'done' }),
      T({ id: 3, startsAt: '2026-09-27T09:00', status: 'done' }),
      T({ id: 4, startsAt: '2026-10-03T09:00', status: 'dismissed' }),
    ]);
    expect(v.days.flatMap((d) => d.items).map((i) => [i.taskId, i.past])).toEqual([[2, true], [1, true]]);
  });

  test('payments before today are dropped (the repo already starts at today; the engine is defensive)', () => {
    expect(run([], [P({ day: '2026-10-04' })]).days).toEqual([]);
  });

  test('the filters', () => {
    const tasks = [T({ id: 1, startsAt: '2026-10-06T09:00' }), T({ id: 2, kind: 'action', dueAt: '2026-10-06' }), T({ id: 3, kind: 'action' })];
    const pays = [P({ day: '2026-10-06' })];
    const kinds = (f: 'appointments' | 'todos' | 'payments') => { const v = run(tasks, pays, f); return [...v.overdue, ...v.days.flatMap((d) => d.items), ...v.noDate].map((i) => i.type).sort(); };
    expect(kinds('appointments')).toEqual(['appointment']);
    expect(kinds('todos')).toEqual(['todo', 'todo']);
    expect(kinds('payments')).toEqual(['payment']);
  });

  test('an action at urgency 3 is urgent', () => {
    const urgent = run([T({ id: 1, title: 'a', kind: 'action', urgency: 3 }), T({ id: 2, title: 'b', kind: 'action', urgency: 1 })]).noDate.map((i) => [i.title, i.urgent]);
    expect(urgent).toEqual([['a', true], ['b', false]]);
  });

  test('the day of an item at 23:30 on the DST end stays that day', () => {
    // 22:30Z on 25 Oct 2026 is 23:30 CET (DST ended at 01:00Z); the day comes from amsterdamDay, not the host zone.
    const day = amsterdamDay(new Date('2026-10-25T22:30:00Z'));
    expect(day).toBe('2026-10-25');
    const v = run([T({ startsAt: `${day}T23:30` })]);
    expect(v.days.map((d) => d.day)).toEqual(['2026-10-25']);
    expect(v.days[0].items[0].time).toBe('23:30');
  });
});

describe('nextItems', () => {
  const next = (tasks: AgendaTask[], payments: AgendaPayment[] = [], n?: number) => nextItems({ today: '2026-10-05', time: '12:00', tasks, payments }, n);

  test('the next three of every kind, in the order of the Agenda', () => {
    const tasks = [T({ id: 1, title: 'Dentist', startsAt: '2026-10-06T10:30' }), T({ id: 2, title: 'Form', kind: 'action', dueAt: '2026-10-06' }), T({ id: 3, title: 'Later', startsAt: '2026-10-20T09:00' })];
    const pays = [P({ key: 'a', day: '2026-10-06', label: 'Klarna' }), P({ key: 'b', day: '2026-10-05', label: 'Rent' })];
    expect(next(tasks, pays).map((x) => x.title)).toEqual(['Rent', 'Dentist', 'Form']);
    expect(next(tasks, pays, 10).map((x) => x.title)).toEqual(['Rent', 'Dentist', 'Form', 'Klarna', 'Later']);
  });

  test('left out: overdue, undated, done, past, cancelled, and a time of today that has passed', () => {
    const tasks = [
      T({ id: 1, title: 'overdue', kind: 'action', dueAt: '2026-10-01' }),
      T({ id: 2, title: 'undated', kind: 'action' }),
      T({ id: 3, title: 'done', startsAt: '2026-10-07T09:00', status: 'done' }),
      T({ id: 4, title: 'past', startsAt: '2026-10-02T09:00' }),
      T({ id: 5, title: 'cancelled', startsAt: '2026-10-07T09:00', change: 'cancelled' }),
      T({ id: 6, title: 'this morning', startsAt: '2026-10-05T09:00' }),
      T({ id: 7, title: 'now', startsAt: '2026-10-05T12:00' }),
      T({ id: 8, title: 'all day', kind: 'action', dueAt: '2026-10-05' }),
      T({ id: 9, title: 'changed', startsAt: '2026-10-08T09:00', change: 'changed' }),
    ];
    expect(next(tasks, [P({ day: '2026-10-04' })], 10).map((x) => x.title)).toEqual(['now', 'all day', 'changed']);
  });

  test('nothing to come: nothing', () => {
    expect(next([])).toEqual([]);
  });
});

test('an item carries whether its payment is certain', () => {
  const v = buildAgenda({ today: '2026-10-05', tasks: [], payments: [P({ certain: false })], filter: 'all' });
  expect(v.days[0].items[0].certain).toBe(false);
});
