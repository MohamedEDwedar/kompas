import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { cycleQuantities, reserveOf, type CommitmentRow } from '@/engine/budget';
import { estimateOf } from '@/engine/fixedContract';
import CALENDAR from '../seed/calendar.nl.json';
import migrations from '../migrations/migrations';
import { applyMigration, dbAt } from './migrateTo';

// Clarity C6: provisions and the seeded yearly calendar costs become fixed costs with a reserve. It runs once, on the owner's data.
const ID = 45;
type Raw = Database.Database;
type Row = Record<string, any>;
const q = (raw: Raw, s: string) => raw.prepare(s).all() as Row[];
const OVERIG = 9;
const SPAREN = 10;
const TAXONOMY = `(1, 'gezondheid', 'x', 'variable'), (2, 'belastingen', 'x', 'fixed'), (3, 'vervoer', 'x', 'variable'), (4, 'vakantie', 'x', 'variable'), (5, 'cadeaus', 'x', 'variable'), (6, 'wonen', 'x', 'fixed'), (${OVERIG}, 'overig', 'x', 'variable'), (${SPAREN}, 'sparen', 'x', 'savings')`;

interface Potje { id: number; label: string; annual: number; aside?: number; due?: string | null; category?: number; kind?: string; active?: number }
const potje = (raw: Raw, p: Potje) => raw.prepare('insert into provisions (id, label, annual_amount_cents, monthly_set_aside_cents, next_due, category_id, kind, active) values (?, ?, ?, ?, ?, ?, ?, ?)')
  .run(p.id, p.label, p.annual, p.aside ?? Math.round(p.annual / 12), p.due === undefined ? '2027-04-01' : p.due, p.category ?? SPAREN, p.kind ?? 'kosten', p.active ?? 1);
const event = (raw: Raw, e: { id: number; label: string; month?: number; potje?: number | null; kind?: string; seeded?: number }) => raw.prepare('insert into calendar_events (id, label, month, kind, typical_amount_cents, provision_id, seeded) values (?, ?, ?, ?, 100, ?, ?)')
  .run(e.id, e.label, e.month ?? 4, e.kind ?? 'cost', e.potje ?? null, e.seeded ?? 1);
const cost = (raw: Raw, c: Row) => {
  const row: Row = { cadence: 'yearly', category_id: 6, confirmed: 1, active: 1, ...c };
  raw.prepare(`insert into commitments (${Object.keys(row).join(', ')}) values (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row));
};
const alert = (raw: Raw, key: string, kind = 'calendar_upcoming') => raw.prepare(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at) values (?, ?, '{"route":"/plan/provisions"}', 'info', 'now')`).run(kind, key);

function old(categories = TAXONOMY): Raw {
  const { raw } = dbAt(ID - 1);
  if (categories) raw.exec(`insert into categories (id, key, name, kind) values ${categories}`);
  return raw;
}
const costs = (raw: Raw) => q(raw, 'select * from commitments order by id');
const asEngine = (r: Row): CommitmentRow => ({ id: r.id, label: r.label, amountCents: r.amount_cents, cadence: r.cadence, dueDay: r.due_day, dueMonth: r.due_month, categoryKey: '', startDate: r.start_date, endDate: r.end_date, reserveCents: r.reserve_cents, estimate: estimateOf({ merchantKey: r.merchant_key, detectedJson: r.detected_json, cadence: r.cadence, reserveCents: r.reserve_cents }) });
// Left to spend as the engine gives it on the rows as they are stored, for the twelve periods of 2027 (payday the 24th).
const leftToSpend = (raw: Raw): number[] => Array.from({ length: 12 }, (_, i) => {
  const day = (m: number, d: number) => `${2027 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-${d}`;
  return cycleQuantities({
    cycle: { start: day(i, 24), end: day(i + 1, 23), days: 30, elapsed: 3, left: 27, nextPayday: day(i + 1, 24) },
    incomes: q(raw, 'select * from income_sources where active = 1 and confirmed = 1').map((r) => ({ id: r.id, amountCents: r.amount_cents, cadence: r.cadence, dayOfMonth: r.day_of_month, month: r.month, isPrimary: !!r.is_primary })),
    commitments: costs(raw).filter((c) => c.active && c.confirmed).map(asEngine),
    provisionsMonthlyCents: q(raw, 'select coalesce(sum(monthly_set_aside_cents), 0) n from provisions where active = 1')[0].n,
    paidCommitmentIds: [], receivedIncomeCents: 0, savingsTargetCents: 0, variableSpentCents: 0, cashCents: 0, pendingWishesCents: 0, instalments: [], liabilitiesCents: 0, balanceNowCents: null,
  }).safeCents;
});
const SALARY = `insert into income_sources (id, label, amount_cents, cadence, day_of_month, month, is_primary, confirmed, active) values (1, 'Salary', 330000, 'monthly', 24, null, 1, 1, 1)`;
const sound = (raw: Raw) => {
  expect(q(raw, 'pragma foreign_key_check')).toEqual([]);
  expect(q(raw, `select name from sqlite_master where name like '\\_c6\\_%' escape '\\'`)).toEqual([]);
};

test('0045 adds the reserve column, empty for the fixed costs already there', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'Rent', amount_cents: 90000, cadence: 'monthly', due_day: 1 });
  applyMigration(raw, ID);
  expect(costs(raw)).toEqual([expect.objectContaining({ id: 1, label: 'Rent', amount_cents: 90000, reserve_cents: null })]);
});

test('0045 makes a seeded provision a yearly cost with its own key and category, also after the owner renamed it', () => {
  const raw = old();
  const seeds = (CALENDAR as { label: string; month: number; kind: string }[]).filter((e) => e.kind === 'cost');
  seeds.forEach((e, i) => { potje(raw, { id: i + 1, label: e.label, annual: 38500, due: `2027-${String(e.month).padStart(2, '0')}-01` }); event(raw, { id: 20 + i, label: e.label, month: e.month, potje: i + 1 }); });
  raw.exec(`update provisions set label = 'My car' where label = 'APK & onderhoud'`);
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => [c.label, c.merchant_key, c.category_id, c.due_day, c.due_month])).toEqual([
    ['Eigen risico', 'calendar:eigen-risico', 1, 1, 1], ['Gemeentelijke belastingen', 'calendar:gemeentelijke-belastingen', 2, 1, 2], ['Waterschapsbelasting', 'calendar:waterschapsbelasting', 2, 1, 3],
    ['My car', 'calendar:apk-onderhoud', 3, 1, 4], ['Vakantie', 'calendar:vakantie', 4, 1, 7], ['Sinterklaas & kerst', 'calendar:sinterklaas-kerst', 5, 1, 12],
  ]);
  for (const c of costs(raw)) expect(c).toMatchObject({ amount_cents: 38500, cadence: 'yearly', confirmed: 1, active: 1, show_in_fixed: 1, detected_json: '{"origin":"provision"}', reserve_cents: null, type: null, amount_unknown: 0 });
  expect(q(raw, 'select key from settings')).toEqual([]);
  sound(raw);
});

test('0045 makes the owner\'s own provision a yearly cost under Other; without a date it has no day and no month', () => {
  const raw = old();
  potje(raw, { id: 7, label: 'Bike', annual: 6000, due: '2027-10-01' });
  potje(raw, { id: 8, label: 'Sometime', annual: 6000, due: null });
  potje(raw, { id: 9, label: 'Filed', annual: 6000, category: 3 });
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => [c.label, c.merchant_key, c.category_id, c.due_day, c.due_month])).toEqual([['Bike', 'provision:7', OVERIG, 1, 10], ['Sometime', 'provision:8', OVERIG, null, null], ['Filed', 'provision:9', 3, 1, 4]]);
});

test('0045 keeps a set-aside other than a twelfth, 0 too', () => {
  const raw = old();
  potje(raw, { id: 1, label: 'Twelfth', annual: 38500, aside: 3208 });
  potje(raw, { id: 2, label: 'Half cent', annual: 6, aside: 1 });
  potje(raw, { id: 3, label: 'More', annual: 40000, aside: 3500 });
  potje(raw, { id: 4, label: 'Nothing', annual: 40000, aside: 0 });
  potje(raw, { id: 5, label: 'No amount', annual: 0, aside: 0 });
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => [c.label, c.amount_cents, c.reserve_cents])).toEqual([['Twelfth', 38500, null], ['Half cent', 6, null], ['More', 40000, 3500], ['Nothing', 40000, 0], ['No amount', 0, null]]);
});

test('0045 folds a provision into the quarterly or yearly cost of its name, once; a monthly or inactive cost of that name is another', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'Waterschap', amount_cents: 24000, due_day: 12, due_month: 3, merchant_key: 'name:WATERSCHAP' });
  cost(raw, { id: 2, label: 'Gym', amount_cents: 3000, cadence: 'monthly', due_day: 1 });
  cost(raw, { id: 3, label: 'Club', amount_cents: 9000, active: 0 });
  cost(raw, { id: 4, label: 'Water', amount_cents: 2900, cadence: 'quarterly', due_month: 2 });
  const before = costs(raw);
  potje(raw, { id: 1, label: 'waterschap', annual: 21200 });
  potje(raw, { id: 2, label: 'Waterschap', annual: 5000 });
  potje(raw, { id: 3, label: 'Gym', annual: 36000 });
  potje(raw, { id: 4, label: 'Club', annual: 9000 });
  potje(raw, { id: 5, label: 'Water', annual: 11600 });
  applyMigration(raw, ID);
  const after = costs(raw);
  expect(after.slice(0, 4)).toEqual(before.map((c) => ({ ...c, reserve_cents: null, reserve_since: c.cadence === 'monthly' ? null : expect.stringMatching(/^\d{4}-\d\d-\d\d$/) })));
  expect(after.slice(4).map((c) => c.reserve_since)).toEqual([null, null, null]); // set aside before the update too
  expect(after.slice(4).map((c) => [c.label, c.amount_cents, c.merchant_key])).toEqual([['Waterschap', 5000, 'provision:2'], ['Gym', 36000, 'provision:3'], ['Club', 9000, 'provision:4']]);
  sound(raw);
});

test('0045 does not fold a provision into a cost that sets nothing aside, nor by an empty name', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'Unknown', amount_cents: 0, amount_unknown: 1 });
  cost(raw, { id: 2, label: 'Ended', amount_cents: 24000, end_date: '2020-12-31' });
  cost(raw, { id: 3, label: 'Running', amount_cents: 24000, end_date: '2999-12-31' });
  cost(raw, { id: 4, label: '', amount_cents: 24000 });
  potje(raw, { id: 1, label: 'Unknown', annual: 12000 });
  potje(raw, { id: 2, label: 'Ended', annual: 12000 });
  potje(raw, { id: 3, label: 'Running', annual: 12000 });
  potje(raw, { id: 4, label: '', annual: 12000 });
  applyMigration(raw, ID);
  expect(costs(raw).slice(4).map((c) => c.merchant_key)).toEqual(['provision:1', 'provision:2', 'provision:4']);
});

test('0045 compares names without case for plain letters only: an accented capital is another name, and nothing is lost', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'Univé', amount_cents: 24000 });
  potje(raw, { id: 1, label: 'UNIVé', annual: 12000 });
  potje(raw, { id: 2, label: 'UNIVÉ', annual: 12000 });
  applyMigration(raw, ID);
  expect(costs(raw).slice(1).map((c) => c.label)).toEqual(['UNIVÉ']);
});

test('0045 makes an income provision a yearly income without a day or month, unless an active yearly income has its name; it is never a cost', () => {
  const raw = old();
  raw.exec(`insert into income_sources (id, label, amount_cents, cadence, day_of_month, month, is_primary, confirmed, active) values
    (1, 'Salary', 300000, 'monthly', 24, null, 1, 1, 1), (2, 'Holiday pay', 200000, 'yearly', 24, 5, 0, 1, 1), (3, 'Old bonus', 1000, 'yearly', 1, 9, 0, 1, 0)`);
  potje(raw, { id: 1, label: 'HOLIDAY PAY', annual: 190000, due: null, kind: 'inkomen' });
  potje(raw, { id: 2, label: 'Vakantiegeld', annual: 190000, due: '2027-05-01', kind: 'inkomen' });
  potje(raw, { id: 3, label: 'Old bonus', annual: 50000, due: '2027-09-01', kind: 'inkomen' });
  potje(raw, { id: 4, label: 'Tax refund', annual: 40000, due: null, kind: 'inkomen' });
  potje(raw, { id: 5, label: 'Salary', annual: 60000, due: '2027-10-01', kind: 'inkomen' });
  potje(raw, { id: 6, label: 'Tax return', annual: 12000, due: '2027-04-01', kind: 'admin' });
  // Not a cost's name either: this income does not stand in the way of the cost potje, nor takes the cost.
  potje(raw, { id: 7, label: 'tax return', annual: 5000, due: '2027-10-01', kind: 'inkomen' });
  applyMigration(raw, ID);
  const made = (label: string, a: number) => ({ label, a, c: 'yearly', d: null, m: null, p: 0, confirmed: 1, active: 1, j: '{"manual":true}', k: null });
  expect(q(raw, 'select label, amount_cents a, cadence c, day_of_month d, month m, is_primary p, confirmed, active, detected_json j, merchant_key k from income_sources where id > 3 order by id'))
    .toEqual([made('Vakantiegeld', 190000), made('Old bonus', 50000), made('Tax refund', 40000), made('Salary', 60000), made('tax return', 5000)]);
  expect(costs(raw).map((c) => [c.label, c.cadence, c.merchant_key])).toEqual([['Tax return', 'yearly', 'provision:6']]);
});

// The provision sheet offers April, October or the date the row had, so holiday pay could never be stored under May.
test('0045 does not count the money of a known yearly income a second time in the month of the provision', () => {
  const raw = old();
  raw.exec(SALARY);
  raw.exec(`insert into income_sources (id, label, amount_cents, cadence, day_of_month, month, confirmed, active) values (2, 'Werkgever B.V.', 196000, 'yearly', 24, 5, 1, 1)`);
  potje(raw, { id: 1, label: 'Vakantiegeld', annual: 200000, due: '2027-04-01', kind: 'inkomen' });
  applyMigration(raw, ID);
  expect(q(raw, 'select label, day_of_month d, month m from income_sources where id > 2')).toEqual([{ label: 'Vakantiegeld', d: null, m: null }]);
  // January to December: the salary every period, the holiday pay on 24 May only, and nothing for the provision until it has a month.
  expect(leftToSpend(raw)).toEqual([330000, 330000, 330000, 330000, 526000, 330000, 330000, 330000, 330000, 330000, 330000, 330000]);
});

test('0045 switches every provision off and deletes only the seeded cost events', () => {
  const raw = old();
  potje(raw, { id: 1, label: 'Vakantie', annual: 120000 });
  potje(raw, { id: 2, label: 'Gone before', annual: 1200, active: 0 });
  potje(raw, { id: 3, label: 'Pay', annual: 1200, kind: 'inkomen' });
  event(raw, { id: 1, label: 'Vakantie', potje: 1 });
  event(raw, { id: 2, label: 'Eigen risico' });
  event(raw, { id: 3, label: 'Vakantiegeld', kind: 'income' });
  event(raw, { id: 4, label: 'Belastingaangifte', kind: 'admin' });
  event(raw, { id: 5, label: 'By hand', seeded: 0 });
  event(raw, { id: 6, label: 'By hand, linked', seeded: 0, potje: 1 });
  applyMigration(raw, ID);
  expect(q(raw, 'select id, label, annual_amount_cents a, active from provisions order by id')).toEqual([{ id: 1, label: 'Vakantie', a: 120000, active: 0 }, { id: 2, label: 'Gone before', a: 1200, active: 0 }, { id: 3, label: 'Pay', a: 1200, active: 0 }]);
  expect(q(raw, 'select id from calendar_events order by id').map((e) => e.id)).toEqual([3, 4, 5, 6]);
  expect(costs(raw).map((c) => c.label)).toEqual(['Vakantie']);
  // The event without a provision (after "Reset plan") may be made again by the next main income.
  expect(q(raw, 'select key from settings')).toEqual([]);
  sound(raw);
});

test('0045 gives the alert of a converted event the key of its fixed cost, and leaves every other alert', () => {
  const raw = old();
  cost(raw, { id: 40, label: 'Vakantie', amount_cents: 90000 });
  potje(raw, { id: 1, label: 'APK & onderhoud', annual: 40000 });
  potje(raw, { id: 2, label: 'Vakantie', annual: 120000, due: '2027-07-01' });
  potje(raw, { id: 3, label: 'Eigen risico', annual: 5000, kind: 'inkomen' });
  event(raw, { id: 1, label: 'APK & onderhoud', potje: 1 });
  event(raw, { id: 12, label: 'Vakantie', potje: 2 });
  event(raw, { id: 13, label: 'Eigen risico', potje: 3 });
  event(raw, { id: 14, label: 'Waterschapsbelasting' });
  // Two events on one provision with the same day: the second keeps its key, a key is unique.
  event(raw, { id: 15, label: 'Again', potje: 1 });
  const keys = ['calendar_upcoming:1:2027-04-01', 'calendar_upcoming:12:2027-07-01', 'calendar_upcoming:13:2027-01-01', 'calendar_upcoming:14:2027-03-01', 'calendar_upcoming:15:2027-04-01', 'calendar_upcoming:1', 'calendar_upcoming:99:2027-04-01'];
  for (const k of keys) alert(raw, k);
  alert(raw, 'commitment_due:1:2027-04-01', 'commitment_due');
  for (let i = 0; i < 3000; i++) alert(raw, `calendar_upcoming:1:${3000 + i}-04-01`);
  raw.exec(`update alerts set acknowledged_at = 'now' where id = 1`);
  applyMigration(raw, ID);
  const apk = costs(raw).find((c) => c.merchant_key === 'calendar:apk-onderhoud')!.id;
  const after = q(raw, 'select dedupe_key k, payload_json p, acknowledged_at a from alerts order by id');
  expect(after.slice(0, 8).map((a) => a.k)).toEqual([`calendar_upcoming:c${apk}:2027-04-01`, 'calendar_upcoming:c40:2027-07-01', ...keys.slice(2), 'commitment_due:1:2027-04-01']);
  expect(after[0]).toMatchObject({ p: '{"route":"/plan/provisions"}', a: 'now' });
  expect(after.slice(8).every((a) => a.k.startsWith(`calendar_upcoming:c${apk}:`))).toBe(true);
  expect(after).toHaveLength(3008);
});

test('0045 gives a quarterly or yearly cost without a month the month of its last payment', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'Water', amount_cents: 2900, cadence: 'quarterly', last_seen: '2026-11-15' });
  cost(raw, { id: 2, label: 'Own month', amount_cents: 2900, cadence: 'quarterly', due_month: 2, last_seen: '2026-11-15' });
  cost(raw, { id: 3, label: 'Typed', amount_cents: 2900, cadence: 'quarterly' });
  cost(raw, { id: 4, label: 'Odd', amount_cents: 2900, cadence: 'quarterly', last_seen: '' });
  cost(raw, { id: 5, label: 'Yearly', amount_cents: 2900, last_seen: '2026-11-15' });
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => c.due_month)).toEqual([11, 2, null, null, 11]);
});

test('0045 counts a last payment on the other side of the month\'s end for the month it was due in', () => {
  const rows: [number | null, string, number | null][] = [
    [30, '2026-12-01', 11], [1, '2026-11-30', 12], [31, '2027-01-02', 12], [1, '2026-12-31', 1],
    [29, '2027-03-01', 2], [30, '2027-03-01', 2], [31, '2027-02-28', 2], [31, '2026-11-30', 11], [null, '2026-11-30', 11],
    // 15 or 16 days apart: the day and the payment are not of one bill
    [30, '2026-12-15', null], [16, '2026-12-01', null], [15, '2026-12-30', null], [1, '2026-12-16', null], [31, '2026-12-15', null], [15, '2026-12-31', null],
  ];
  for (const cadence of ['quarterly', 'yearly']) {
    const raw = old();
    rows.forEach(([due_day, last_seen], i) => cost(raw, { id: i + 1, label: `Cost ${i}`, amount_cents: 2900, cadence, due_day, last_seen }));
    applyMigration(raw, ID);
    expect(costs(raw).map((c, i) => [c.due_day, rows[i][1], c.due_month])).toEqual(rows);
  }
});

// The stored day is a median: a bill booked on 2 Mar, 1 Jun, 31 Aug and 30 Nov has day 16. A month from that would ask "did not come through" about a bill on time.
test('0045 gives no month when the day of the cost and its last payment are 8 to 22 days apart; the cost still sets money aside', () => {
  const rows: [number, string, number | null][] = [
    [16, '2026-11-30', null], [30, '2027-02-14', null], [31, '2027-02-15', null],
    [30, '2026-12-23', 12], [1, '2026-12-08', 12], // 7 days
    [30, '2026-12-22', null], [1, '2026-12-09', null], // 8
    [30, '2026-12-08', null], [1, '2026-12-23', null], // 22
    [30, '2026-12-07', 11], [1, '2026-12-24', 1], // 23
    [31, '2026-12-01', 11], [1, '2026-12-31', 1], // 30
  ];
  for (const [cadence, reserve] of [['quarterly', 967], ['yearly', 242]] as const) {
    const raw = old();
    rows.forEach(([due_day, last_seen], i) => cost(raw, { id: i + 1, label: `Cost ${i}`, amount_cents: 2900, cadence, due_day, last_seen }));
    applyMigration(raw, ID);
    expect(costs(raw).map((c, i) => [c.due_day, rows[i][1], c.due_month])).toEqual(rows);
    expect(costs(raw).map((c) => reserveOf(asEngine(c)))).toEqual(rows.map(() => reserve));
  }
});

// Ruling F-4. The detector took the month of the last booking, also of one that slipped over the month's end: the 1st, booked on 31 January, stood in January.
test('0045 moves a yearly cost of the detector whose month is that of a booking on the other side of the month\'s end', () => {
  const seen = (o: object = {}) => JSON.stringify({ seen: 3, dates: ['2026-01-31'], ...o });
  const rows: [string, Row, number | null][] = [
    ['the 1st, booked on the 31st before', { due_day: 1, due_month: 1, last_seen: '2026-01-31' }, 2],
    ['the 1st of January, booked in December', { due_day: 1, due_month: 12, last_seen: '2025-12-31' }, 1],
    ['the 31st, booked on the 1st after', { due_day: 31, due_month: 2, last_seen: '2026-02-01' }, 1],
    ['the 31st of December, booked in January', { due_day: 31, due_month: 1, last_seen: '2026-01-02' }, 12],
    ['23 days apart', { due_day: 1, due_month: 3, last_seen: '2026-03-24' }, 4],
    ['22 days apart', { due_day: 1, due_month: 3, last_seen: '2026-03-23' }, 3],
    ['on its day', { due_day: 15, due_month: 1, last_seen: '2026-01-15' }, 1],
    ['another month than the booking', { due_day: 1, due_month: 2, last_seen: '2026-01-31' }, 2],
    ['edited by the owner', { due_day: 1, due_month: 1, last_seen: '2026-01-31', detected_json: seen({ edited: true }) }, 1],
    ['not of the detector', { due_day: 1, due_month: 1, last_seen: '2026-01-31', detected_json: '{"manual":true}' }, 1],
    ['nothing noted', { due_day: 1, due_month: 1, last_seen: '2026-01-31', detected_json: null }, 1],
    ['not JSON', { due_day: 1, due_month: 1, last_seen: '2026-01-31', detected_json: 'not json' }, 1],
    ['no booking', { due_day: 1, due_month: 1, last_seen: null }, 1],
    ['no day', { due_day: null, due_month: 1, last_seen: '2026-01-31' }, 1],
    ['quarterly', { cadence: 'quarterly', due_day: 1, due_month: 1, last_seen: '2026-01-31' }, 1],
    ['no longer active', { due_day: 1, due_month: 1, last_seen: '2026-01-31', active: 0 }, 2],
  ];
  const raw = old();
  rows.forEach(([label, r], i) => cost(raw, { id: i + 1, label, amount_cents: 60000, merchant_key: `name:${i}`, detected_json: seen(), ...r }));
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => [c.label, c.due_month])).toEqual(rows.map(([label, , month]) => [label, month]));
  expect(costs(raw).map((c) => [c.due_day, c.amount_cents])).toEqual(rows.map(([, r]) => [r.due_day, 60000]));
});

// Ruling W-2: a bill of 1 January, booked on 31 December, stood in December. Yes on "Cancelled?" about 1 December would take a living bill out of the plan.
test('0045 closes what was said about the old month of a cost it moves, and nothing of another cost', () => {
  const raw = old();
  const found = { due_day: 1, due_month: 12, last_seen: '2025-12-31', amount_cents: 60000, detected_json: '{"seen":3,"dates":["2025-12-31"]}' };
  cost(raw, { id: 1, label: 'Moved', ...found, merchant_key: 'name:MOVED' });
  cost(raw, { id: 2, label: 'Stays', ...found, merchant_key: 'name:STAYS', last_seen: '2025-12-01' });
  cost(raw, { id: 11, label: 'Another', ...found, merchant_key: 'name:ANOTHER', last_seen: '2025-12-01' });
  const row = (key: string, at: string | null = null, seen: string | null = null) => raw.prepare(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at, scheduled_for, acknowledged_at) values (?, ?, '{}', 'info', 'now', ?, ?)`).run(key.split(':')[0], key, at, seen);
  row('commitment_missing:1:2024-12-01', null, 'read');
  for (const id of [1, 2, 11]) {
    row(`commitment_missing:${id}:2026-12-01`);
    row(`commitment_due:${id}:2099-12-01`, '2099-11-29T19:00:00');
    row(`commitment_due:${id}:2020-12-01`, '2020-11-29T19:00:00'); // shown
  }
  row('commitment_price_rise:1:61000');
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => c.due_month)).toEqual([1, 12, 12]);
  const rows = q(raw, 'select dedupe_key k, acknowledged_at a from alerts');
  expect(rows.filter((r) => r.a == null).map((r) => r.k).sort()).toEqual([
    'commitment_due:11:2020-12-01', 'commitment_due:11:2099-12-01', 'commitment_due:1:2020-12-01', 'commitment_due:2:2020-12-01', 'commitment_due:2:2099-12-01',
    'commitment_missing:11:2026-12-01', 'commitment_missing:2:2026-12-01', 'commitment_price_rise:1:61000',
  ]);
  const closed = Object.fromEntries(rows.filter((r) => r.a != null).map((r) => [r.k, r.a]));
  expect(closed).toEqual({ 'commitment_missing:1:2024-12-01': 'read', 'commitment_missing:1:2026-12-01': expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) });
  sound(raw);
});

// The amount of the seven coming mornings was worked out before the update.
test('0045 takes the morning notices that are still to come away; those that were shown, and every other alert, stay', () => {
  const raw = old();
  const row = (key: string, kind: string, at: string | null, seen: string | null = null) => raw.prepare(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at, scheduled_for, acknowledged_at) values (?, ?, '{}', 'info', 'now', ?, ?)`).run(kind, key, at, seen);
  row('daily_allowance:2099-01-02', 'daily_allowance', '2099-01-02T07:30:00');
  row('daily_allowance:2099-01-03', 'daily_allowance', '2099-01-03T07:30:00', 'read');
  row('daily_allowance:2020-01-02', 'daily_allowance', '2020-01-02T07:30:00');
  row('commitment_due:1:2099-01-04', 'commitment_due', '2099-01-02T19:00:00');
  row('new_recurring:commitment:1', 'new_recurring', null);
  applyMigration(raw, ID);
  expect(q(raw, 'select dedupe_key k from alerts order by id').map((a) => a.k)).toEqual(['daily_allowance:2099-01-03', 'daily_allowance:2020-01-02', 'commitment_due:1:2099-01-04', 'new_recurring:commitment:1']);
});

test('0045 gives a yearly cost without a month the day and month of the provision that folds into it', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'No date', amount_cents: 38000 });
  cost(raw, { id: 2, label: 'Own day', amount_cents: 38000, due_day: 28 });
  cost(raw, { id: 3, label: 'Seen', amount_cents: 38000, due_day: 5, last_seen: '2026-04-05' });
  cost(raw, { id: 4, label: 'Own month', amount_cents: 38000, due_month: 7 });
  cost(raw, { id: 5, label: 'Quarter', amount_cents: 9500, cadence: 'quarterly' });
  cost(raw, { id: 6, label: 'Neither', amount_cents: 38000 });
  cost(raw, { id: 7, label: 'Not folded', amount_cents: 38000 });
  ['No date', 'Own day', 'Seen', 'Own month', 'Quarter'].forEach((label, i) => potje(raw, { id: i + 1, label, annual: 40000, due: '2027-02-01' }));
  potje(raw, { id: 6, label: 'Neither', annual: 40000, due: null });
  potje(raw, { id: 7, label: 'Neither', annual: 5000, due: '2027-10-01' }); // a cost of its own, not the date of the first
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => [c.label, c.amount_cents, c.due_day, c.due_month])).toEqual([
    ['No date', 38000, 1, 2], ['Own day', 38000, 28, 2], ['Seen', 38000, 5, 4], ['Own month', 38000, null, 7], ['Quarter', 9500, null, null], ['Neither', 38000, null, null], ['Not folded', 38000, null, null], ['Neither', 5000, 1, 10],
  ]);
});

test('0045 does not fold a provision into a cost whose contract has not started', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'Later', amount_cents: 24000, start_date: '2999-01-01' });
  cost(raw, { id: 2, label: 'Started', amount_cents: 24000, start_date: '2020-01-01' });
  potje(raw, { id: 1, label: 'Later', annual: 12000 });
  potje(raw, { id: 2, label: 'Started', annual: 12000 });
  applyMigration(raw, ID);
  expect(costs(raw).slice(2).map((c) => [c.label, c.merchant_key])).toEqual([['Later', 'provision:1']]);
  expect(costs(raw)[0].due_month).toBeNull();
});

test('0045 reads days 29 to 31 as they are and takes no day or month from a date that is none', () => {
  const raw = old();
  const dates = ['2027-02-29', '2027-08-31', '2027-04-01T00:00:00', '', '2027-04', '2027-4-1', '2027-13-01', '2027-00-10', '2027-05-00', 'april'];
  dates.forEach((due, i) => potje(raw, { id: i + 1, label: `Cost ${i}`, annual: 1200, due }));
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => [c.due_day, c.due_month])).toEqual([[29, 2], [31, 8], [1, 4], ...Array(7).fill([null, null])]);
});

test('0045 gives a seeded key once and finds the new cost by its provision, whatever keys exist', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'Other', amount_cents: 100, merchant_key: 'provision:2', detected_json: 'not json' });
  // One provision with two seeded events; a second provision with a seeded event of the same name.
  potje(raw, { id: 1, label: 'Trips', annual: 120000 });
  potje(raw, { id: 2, label: 'Trips', annual: 60000 });
  event(raw, { id: 1, label: 'Vakantie', potje: 1 });
  event(raw, { id: 2, label: 'Sinterklaas & kerst', potje: 1 });
  event(raw, { id: 3, label: 'Sinterklaas & kerst', potje: 2 });
  alert(raw, 'calendar_upcoming:3:2027-12-01');
  applyMigration(raw, ID);
  expect(costs(raw).slice(1).map((c) => [c.amount_cents, c.merchant_key, c.category_id])).toEqual([[120000, 'calendar:sinterklaas-kerst', 5], [60000, 'provision:2', 5]]);
  expect(q(raw, 'select dedupe_key k from alerts')).toEqual([{ k: `calendar_upcoming:c${costs(raw)[2].id}:2027-12-01` }]);
});

test('0045 remembers a seeded cost that lives on elsewhere, so seeding does not make it a second time', () => {
  const raw = old();
  cost(raw, { id: 1, label: 'Gemeente', amount_cents: 40000, merchant_key: 'name:GEMEENTE' });
  potje(raw, { id: 1, label: 'Gemeente', annual: 38000 }); // the seeded one, renamed to the detected cost
  potje(raw, { id: 2, label: 'Vakantie', annual: 100000, kind: 'inkomen' });
  potje(raw, { id: 3, label: 'APK & onderhoud', annual: 40000 });
  event(raw, { id: 1, label: 'Gemeentelijke belastingen', potje: 1 });
  event(raw, { id: 2, label: 'Vakantie', potje: 2 });
  event(raw, { id: 3, label: 'APK & onderhoud', potje: 3 });
  event(raw, { id: 4, label: 'Eigen risico' });
  raw.exec(`insert into settings (key, value, updated_at) values ('recurring.dismissed.commitment:calendar:vakantie', 'true', 'before')`);
  applyMigration(raw, ID);
  expect(q(raw, 'select key, value from settings order by key')).toEqual([
    { key: 'recurring.dismissed.commitment:calendar:gemeentelijke-belastingen', value: 'true' }, { key: 'recurring.dismissed.commitment:calendar:vakantie', value: 'true' },
  ]);
});

test('0045 leaves the money set aside per month as it was', () => {
  const raw = old();
  const potjes: Potje[] = [
    { id: 1, label: 'Eigen risico', annual: 38500 }, { id: 2, label: 'Vakantie', annual: 120000, aside: 9000 }, { id: 3, label: 'Zero', annual: 5000, aside: 0 }, { id: 4, label: 'Odd', annual: 6 },
    { id: 5, label: 'No date', annual: 21200, due: null }, { id: 6, label: 'No date', annual: 777, due: '2027-08-31' }, { id: 7, label: 'Papers', annual: 9999, kind: 'admin' }, { id: 8, label: 'Unknown', annual: 30000 },
    { id: 9, label: 'Holiday pay', annual: 200000, kind: 'inkomen' }, { id: 10, label: 'Stopped', annual: 1200, active: 0 },
  ];
  potjes.forEach((p) => potje(raw, p));
  event(raw, { id: 1, label: 'Eigen risico', potje: 1 });
  cost(raw, { id: 1, label: 'Unknown', amount_cents: 0, amount_unknown: 1 });
  const [{ before }] = q(raw, `select sum(monthly_set_aside_cents) before from provisions where active = 1 and kind <> 'inkomen'`);
  expect(before).toBe(3208 + 9000 + 0 + 1 + 1767 + 65 + 833 + 2500);
  applyMigration(raw, ID);
  expect(costs(raw).reduce((a, c) => a + reserveOf(asEngine(c)), 0)).toBe(before);
  expect(costs(raw)).toHaveLength(9);
});

test('0045 leaves Left to spend as it was in every period, for provisions that become costs of their own', () => {
  const raw = old();
  raw.exec(SALARY);
  raw.exec(`insert into income_sources (id, label, amount_cents, cadence, day_of_month, month, confirmed, active) values (2, 'Holiday pay', 196000, 'yearly', 24, 5, 1, 1)`);
  cost(raw, { id: 1, label: 'Rent', amount_cents: 90000, cadence: 'monthly', due_day: 1 });
  cost(raw, { id: 2, label: 'Water', amount_cents: 2900, cadence: 'quarterly', due_day: 15, due_month: 2 });
  cost(raw, { id: 3, label: 'Insurance', amount_cents: 24000, due_day: 12, due_month: 3 });
  potje(raw, { id: 1, label: 'Eigen risico', annual: 38500, due: '2027-01-01' });
  potje(raw, { id: 2, label: 'Vakantie', annual: 120000, aside: 9000, due: '2027-07-01' });
  potje(raw, { id: 3, label: 'Not set aside', annual: 50000, aside: 0, due: '2027-10-01' });
  potje(raw, { id: 4, label: 'Sometime', annual: 777, due: null });
  potje(raw, { id: 5, label: 'Papers', annual: 9999, due: '2027-04-01', kind: 'admin' });
  potje(raw, { id: 6, label: 'Rent', annual: 6, due: '2027-08-31' });
  event(raw, { id: 1, label: 'Eigen risico', month: 1, potje: 1 });
  event(raw, { id: 2, label: 'Vakantie', month: 7, potje: 2 });
  const before = leftToSpend(raw);
  // salary, rent, a third of the water, a twelfth of the insurance, and the set-asides
  const usual = 330000 - 90000 - 967 - 2000 - (3208 + 9000 + 0 + 65 + 833 + 1);
  expect(before).toEqual(Array.from({ length: 12 }, (_, i) => usual + (i === 4 ? 196000 : 0)));
  applyMigration(raw, ID);
  expect(leftToSpend(raw)).toEqual(before);
  expect(q(raw, 'select id from provisions where active = 1')).toEqual([]);
});

test('0045 runs on an empty database, and without the categories it looks for', () => {
  const empty = old('');
  applyMigration(empty, ID);
  expect(costs(empty)).toEqual([]);
  sound(empty);
  const raw = old(`(${SPAREN}, 'sparen', 'x', 'savings')`);
  potje(raw, { id: 1, label: 'Vakantie', annual: 120000 });
  event(raw, { id: 1, label: 'Vakantie', potje: 1 });
  applyMigration(raw, ID);
  expect(costs(raw).map((c) => c.category_id)).toEqual([SPAREN]);
  sound(raw);
});

// The app's own route: drizzle's migrator prepares one statement at a time inside one transaction and reads its journal from the database.
type Bundle = { journal: { entries: { idx: number; when: number; breakpoints: boolean }[] }; migrations: Record<string, string> };
function migrate(raw: Raw, upTo: number) {
  const { journal, migrations: sql } = migrations as unknown as Bundle;
  const files = journal.entries.filter((e) => e.idx <= upTo).map((e) => ({ sql: sql[`m${String(e.idx).padStart(4, '0')}`].split('--> statement-breakpoint'), bps: e.breakpoints, folderMillis: e.when, hash: '' }));
  const db = drizzle(raw) as unknown as { dialect: { migrate: (files: unknown, session: unknown) => void }; session: unknown };
  db.dialect.migrate(files, db.session);
}
const seeded = () => {
  const raw = new Database(':memory:');
  migrate(raw, ID - 1);
  raw.exec(`insert into categories (id, key, name, kind) values ${TAXONOMY}`);
  potje(raw, { id: 1, label: 'Vakantie', annual: 120000, due: '2027-07-01' });
  event(raw, { id: 1, label: 'Vakantie', month: 7, potje: 1 });
  cost(raw, { id: 1, label: 'Insurance', amount_cents: 60000, due_day: 1, due_month: 1, merchant_key: 'name:INSURANCE', last_seen: '2026-01-31', detected_json: '{"seen":3,"dates":["2026-01-31"]}' });
  raw.exec(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at, scheduled_for) values ('daily_allowance', 'daily_allowance:2099-01-02', '{}', 'info', 'now', '2099-01-02T07:30:00')`);
  return raw;
};

test('a backup from before 0045 is migrated when the app opens it, once', () => {
  const restored = new Database(seeded().serialize());
  migrate(restored, ID);
  const after = costs(restored);
  expect(after).toEqual([expect.objectContaining({ label: 'Insurance', due_day: 1, due_month: 2 }), expect.objectContaining({ label: 'Vakantie', merchant_key: 'calendar:vakantie', due_month: 7 })]);
  expect(q(restored, 'select id from alerts')).toEqual([]);
  migrate(restored, ID);
  expect(costs(restored)).toEqual(after);
  expect(q(restored, 'select active from provisions')).toEqual([{ active: 0 }]);
});

test('0045 changes nothing when it fails halfway, and can run again', () => {
  const raw = seeded();
  raw.exec('create table _c6_map (x)');
  expect(() => migrate(raw, ID)).toThrow();
  expect(q(raw, 'pragma table_info(commitments)').map((c) => c.name)).not.toContain('reserve_cents');
  expect(q(raw, 'select active from provisions')).toEqual([{ active: 1 }]);
  raw.exec('drop table _c6_map');
  migrate(raw, ID);
  expect(costs(raw)).toHaveLength(2);
});
