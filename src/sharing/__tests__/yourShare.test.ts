import { applyShares, syntheticIds, type SplitLine } from '../yourShare';
import { log } from '@/lib/log';
import { cycleQuantities, type CommitmentRow } from '@/engine/budget';
import { inputs as demo } from '@/test-utils/cycleInputs';
import type { Cycle } from '@/engine/cycle';

const OCT = { start: '2026-09-24', end: '2026-10-23', days: 30, elapsed: 10, left: 20 } as unknown as Cycle;
const rent: CommitmentRow = { id: 7, label: 'Rent', amountCents: 120000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' };
const line = (o: Partial<SplitLine> = {}): SplitLine => ({ shareId: 'L1', payerId: 'a', label: 'Rent', amountCents: 120000, since: '2026-09-01', mode: 'equal', cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen', attachedId: 7, ...o });
const members = [{ id: 'a', splitIncomeCents: 300000 }, { id: 'b', splitIncomeCents: 100000 }];

test('the owner keeps the commitment, its amount becomes the share', () => {
  const r = applyShares([rent], [line()], members, 'a', OCT, {});
  expect(r.commitments).toEqual([{ ...rent, amountCents: 60000 }]);
  expect(r.labelled).toEqual([expect.objectContaining({ shareId: 'L1', commitmentId: 7, yourShareCents: 60000, fellBack: false })]);
});

test('a member gets a synthetic line: negative id, the line cadence and due day, worth the share', () => {
  const r = applyShares([], [line({ attachedId: null })], members, 'b', OCT, {});
  expect(r.commitments).toEqual([{ id: syntheticIds(['L1']).get('L1'), label: 'Rent', amountCents: 60000, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryKey: 'wonen' }]);
});

test('income mode follows the incomes; a missing one falls back to equal and says so', () => {
  expect(applyShares([rent], [line({ mode: 'income' })], members, 'a', OCT, {}).commitments[0].amountCents).toBe(90000);
  const r = applyShares([rent], [line({ mode: 'income' })], [members[0], { id: 'b', splitIncomeCents: null }], 'a', OCT, {});
  expect(r.commitments[0].amountCents).toBe(60000);
  expect(r.labelled[0].fellBack).toBe(true);
});

test('custom percents', () => {
  expect(applyShares([rent], [line({ mode: 'custom', percents: { a: 25, b: 75 } })], members, 'a', OCT, {}).commitments[0].amountCents).toBe(30000);
});

test('an occurrence before since is unchanged; a missing, inactive or unusable line changes nothing', () => {
  expect(applyShares([rent], [line({ since: '2026-10-02' })], members, 'a', OCT, {}).commitments).toEqual([rent]); // 1 Oct is before 2 Oct
  expect(applyShares([rent], [line({ since: '2026-10-02', attachedId: null })], members, 'b', OCT, {}).commitments).toEqual([rent]);
  expect(applyShares([], [line()], members, 'a', OCT, {}).commitments).toEqual([]); // the commitment is not active
  expect(applyShares([rent], [line({ payerId: 'gone' })], members, 'a', OCT, {}).commitments).toEqual([rent]);
});

test('a settle from the member to the payer that covers the share marks the synthetic id paid; less does not', () => {
  const l = [line({ attachedId: null })];
  expect(applyShares([], l, members, 'b', OCT, { a: 60000 }).paidSyntheticIds).toEqual([syntheticIds(['L1']).get('L1')]);
  expect(applyShares([], l, members, 'b', OCT, { a: 59999 }).paidSyntheticIds).toEqual([]);
  expect(applyShares([], l, members, 'b', OCT, { b: 60000 }).paidSyntheticIds).toEqual([]);
});

test('one settle pays the earliest line first and is not counted twice', () => {
  const l = [line({ shareId: 'L1', attachedId: null, dueDay: 20 }), line({ shareId: 'L2', attachedId: null, dueDay: 5 })];
  expect(applyShares([], l, members, 'b', OCT, { a: 60000 }).paidSyntheticIds).toEqual([syntheticIds(['L1', 'L2']).get('L2')]); // the 5th is due before the 20th
});

test('a synthetic id is a negative 31-bit hash of the share_id: the same whatever else is shared, and the line order does not move it', () => {
  const id = syntheticIds(['L1']).get('L1')!;
  expect(id).toBeLessThan(0);
  expect(id).toBeGreaterThanOrEqual(-0x7fffffff);
  expect(syntheticIds(['X', 'L1', 'Y']).get('L1')).toBe(id);
  const r = applyShares([], [line({ shareId: 'X', attachedId: null }), line({ attachedId: null })], members, 'b', OCT, {});
  const r2 = applyShares([], [line({ attachedId: null })], members, 'b', OCT, {});
  expect(r.commitments.find((c) => c.id === id)).toBeDefined();
  expect(r2.commitments[0].id).toBe(id);
});

test('on a clash the next free negative is taken, in line order', () => {
  const same = () => 12345;
  const m = syntheticIds(['a', 'b', 'c'], same);
  expect([...m.values()]).toEqual([-12345, -12346, -12347]);
  expect(syntheticIds(['a', 'b'], () => 0x7fffffff).get('b')).toBe(-1); // at the end of the range it wraps to the first free negative
});

test('a split whose payer has left ends the day they were removed: the cycle before it is unchanged, the one after is the whole bill; a list shows it whole', () => {
  const gone = [{ id: 'a', splitIncomeCents: 1, removedAt: '2026-10-10T10:00:00.000Z' }, { id: 'b', splitIncomeCents: 1 }];
  // October's occurrence is the 1st, before the removal: still shared. November's is after: gone.
  expect(applyShares([], [line({ attachedId: null })], gone, 'b', OCT, {}).commitments).toHaveLength(1);
  const NOV = { start: '2026-10-24', end: '2026-11-23', days: 31, elapsed: 1, left: 30 } as unknown as Cycle;
  expect(applyShares([], [line({ attachedId: null })], gone, 'b', NOV, {}).commitments).toEqual([]);
  expect(applyShares([rent], [line()], [{ ...gone[0], id: 'a' }, gone[1]], 'a', NOV, {}).commitments).toEqual([rent]);
  const early = [{ id: 'a', splitIncomeCents: 1, removedAt: '2026-09-30T10:00:00.000Z' }, gone[1]];
  expect(applyShares([rent], [line()], early, 'a', null, {}).commitments).toEqual([rent]); // a list, the payer gone before today
});

test('a line that cannot apply is skipped and logged without its contents', () => {
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => undefined);
  expect(applyShares([rent], [line({ payerId: 'nobody' })], members, 'a', OCT, {}).commitments).toEqual([rent]);
  expect(applyShares([rent], [line({ mode: 'custom', percents: { a: 10 } })], members, 'a', OCT, {}).commitments).toEqual([rent]);
  expect(warn.mock.calls.map((c) => c[1])).toEqual([{ reason: 'unknown payer' }, { reason: 'invalid split' }]);
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Rent|120000/);
  warn.mockRestore();
});

test('until works like since, occurrence by occurrence: before it shared, from it whole; the earlier of until and the payer leaving wins; a list drops an ended split', () => {
  const NOV = { start: '2026-10-24', end: '2026-11-23', days: 31, elapsed: 1, left: 30 } as unknown as Cycle;
  const l = line({ until: '2026-11-01' }); // stopped on the 1st: the 1 Oct occurrence stays, the 1 Nov one is whole
  expect(applyShares([rent], [l], members, 'a', OCT, {}).commitments[0].amountCents).toBe(60000);
  expect(applyShares([rent], [l], members, 'a', NOV, {}).commitments).toEqual([rent]);
  expect(applyShares([], [{ ...l, attachedId: null }], members, 'b', NOV, {}).commitments).toEqual([]);
  expect(applyShares([rent], [line({ until: '2026-09-01' })], members, 'a', null, {}).commitments).toEqual([rent]); // ended before today
  const gone = [{ id: 'a', splitIncomeCents: 1, removedAt: '2026-10-10T10:00:00.000Z' }, members[1]];
  expect(applyShares([], [line({ attachedId: null, until: '2026-10-01' })], gone, 'b', OCT, {}).commitments).toEqual([]); // until first
});

describe('COR1/COR2: each occurrence is split among the members who were in the household on its due day', () => {
  const NOV = { start: '2026-10-24', end: '2026-11-23', days: 31, elapsed: 1, left: 30 } as unknown as Cycle;
  const m = (id: string, o: object = {}) => ({ id, splitIncomeCents: 1, joinedAt: '2026-01-01T09:00:00.000Z', ...o });
  const sharesAt = (ms: ReturnType<typeof m>[], cycle: Cycle, l: Partial<SplitLine> = {}) => applyShares([rent], [line(l)], ms, 'a', cycle, {}).labelled[0].shares;

  test('a non-payer who left: the occurrence before the leave keeps three shares, the one after has two', () => {
    const ms = [m('a'), m('b', { removedAt: '2026-10-10T10:00:00.000Z' }), m('c')];
    expect(sharesAt(ms, OCT)).toEqual({ a: 40000, b: 40000, c: 40000 });
    expect(sharesAt(ms, NOV)).toEqual({ a: 60000, c: 60000 });
  });

  test('a member who joined later owes nothing for an occurrence before they joined', () => {
    const ms = [m('a'), m('b'), m('c', { joinedAt: '2026-10-10T10:00:00.000Z' })];
    expect(sharesAt(ms, OCT)).toEqual({ a: 60000, b: 60000 });
    expect(sharesAt(ms, NOV)).toEqual({ a: 40000, b: 40000, c: 40000 });
  });

  test('a custom split whose percent-holder left: past occurrences keep the percents, later ones renormalise the rest, never skipped', () => {
    const ms = [m('a'), m('b'), m('c', { removedAt: '2026-10-10T10:00:00.000Z' })];
    const percents = { a: 50, b: 30, c: 20 };
    expect(sharesAt(ms, OCT, { mode: 'custom', percents })).toEqual({ a: 60000, b: 36000, c: 24000 });
    expect(sharesAt(ms, NOV, { mode: 'custom', percents })).toEqual({ a: 75000, b: 45000 });
  });

  test('a custom split renormalised over members with no percent falls back to equal', () => {
    const ms = [m('a', { removedAt: '2026-10-10T10:00:00.000Z' }), m('b'), m('c')];
    expect(sharesAt(ms, NOV, { mode: 'custom', percents: { a: 100 }, payerId: 'b' })).toEqual({ b: 60000, c: 60000 });
  });
});

describe('C6: a quarterly or yearly split sets its reserve aside in every period it is in force', () => {
  const NOV = { start: '2026-10-24', end: '2026-11-23', days: 31, elapsed: 1, left: 30 } as unknown as Cycle;
  const tax: CommitmentRow = { id: 8, label: 'Tax', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryKey: 'wonen', reserveCents: 2500 };
  const taxLine = (o: Partial<SplitLine> = {}) => line({ shareId: 'T1', label: 'Tax', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, attachedId: 8, ...o });

  test('the owner keeps the cost at the share, the typed reserve scaled with it; a reserve of 0 or none stays so', () => {
    expect(applyShares([tax], [taxLine()], members, 'a', OCT, {}).commitments).toEqual([{ ...tax, amountCents: 12000, reserveCents: 1250 }]);
    expect(applyShares([{ ...tax, reserveCents: 0 }], [taxLine()], members, 'a', OCT, {}).commitments[0].reserveCents).toBe(0);
    expect(applyShares([{ ...tax, reserveCents: null }], [taxLine()], members, 'a', OCT, {}).commitments[0]).toMatchObject({ amountCents: 12000, reserveCents: null });
  });

  test('a member gets the line without a due date in the period: never paid, never in the balance', () => {
    const r = applyShares([], [taxLine({ attachedId: null })], members, 'b', OCT, { a: 999999 });
    expect(r.commitments).toEqual([expect.objectContaining({ label: 'Tax', amountCents: 12000, cadence: 'yearly' })]);
    expect(r.paidSyntheticIds).toEqual([]);
    expect(r.labelled).toEqual([]);
  });

  test('a settle-up equal to the rent still pays the rent beside a spread yearly cost', () => {
    const l = [taxLine({ attachedId: null }), line({ attachedId: null })];
    const r = applyShares([], l, members, 'b', OCT, { a: 60000 });
    expect(r.commitments).toHaveLength(2);
    expect(r.paidSyntheticIds).toEqual([syntheticIds(['T1', 'L1']).get('L1')]);
  });

  test('not before since, not from the period it stops in; two windows of one cost count once', () => {
    const mine = (ls: SplitLine[], c: Cycle) => applyShares([], ls.map((l) => ({ ...l, attachedId: null })), members, 'b', c, {}).commitments.map((x) => x.amountCents);
    expect(mine([taxLine({ since: '2026-10-24' })], OCT)).toEqual([]);
    expect(mine([taxLine({ since: '2026-10-24' })], NOV)).toEqual([12000]);
    const windows = [taxLine({ until: '2026-10-10' }), taxLine({ shareId: 'T2', since: '2026-10-10', amountCents: 30000 })];
    expect(mine(windows, OCT)).toEqual([15000]);
    expect(applyShares([tax], windows, members, 'a', OCT, {}).commitments[0].amountCents).toBe(15000);
    expect(mine([windows[0]], OCT)).toEqual([]);
    expect(applyShares([tax], [windows[0]], members, 'a', OCT, {}).commitments).toEqual([tax]); // stopped: yours alone again
  });

  test('the split has its own window: a shared cost past its contract that is still debited counts the share', () => {
    const left = (c: CommitmentRow, l: SplitLine) => cycleQuantities({ ...demo, cycle: OCT, commitments: applyShares([c], [l], members, 'a', OCT, {}).commitments, paidCommitmentIds: [c.id] }).fixedForLeftCents;
    expect(left({ ...rent, amountCents: 100000, endDate: '2026-08-31' }, line({ amountCents: 100000 }))).toBe(50000);
    expect(left({ ...tax, dueMonth: 10, reserveCents: null, endDate: '2026-08-31' }, taxLine({ dueMonth: 10 }))).toBe(12000);
  });
});
