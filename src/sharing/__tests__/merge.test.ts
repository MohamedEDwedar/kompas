import { acceptable, applyRecords, isLive } from '../merge';
import type { ChangeRecord } from '../records';

const rec = (id: string, field: string, value: unknown, wall: number, member = 'a', counter = 0): ChangeRecord => ({ id, entity: { type: 'listItem', shareId: 'i1' }, field, value, hlc: { wall, counter, member }, author: member, keyGen: 1 });
function shuffled<T>(xs: T[], seed: number): T[] {
  const a = xs.slice(); let s = seed + 1;
  for (let i = a.length - 1; i > 0; i--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

test('Review Focus 1: 500 random orderings of the same records give one state', () => {
  const records = [rec('1', 'text', 'milk', 10), rec('2', 'checked', true, 12, 'b'), rec('3', 'checked', false, 15, 'a'), rec('4', 'text', 'oat milk', 12, 'b'), rec('5', '_deleted', true, 20, 'a'), rec('6', '_created', true, 25, 'b'), rec('7', 'qty', 2, 26, 'b')];
  const expected = JSON.stringify([...applyRecords(new Map(), records)]);
  for (let n = 0; n < 500; n++) expect(JSON.stringify([...applyRecords(new Map(), shuffled(records, n))])).toBe(expected);
});
test('a tie on wall and counter is broken by the member id', () => {
  const s = applyRecords(new Map(), [rec('1', 'text', 'A', 10, 'a'), rec('2', 'text', 'B', 10, 'b')]);
  expect(s.get('listItem:i1')!.fields.text.value).toBe('B');
});
test('a tombstone beats older edits and a newer re-add revives; ticked then unticked resolves by hlc', () => {
  const dead = applyRecords(new Map(), [rec('1', 'text', 'milk', 10), rec('2', '_deleted', true, 20)]).get('listItem:i1')!;
  expect(isLive(dead)).toBe(false);
  const back = applyRecords(new Map(), [rec('1', 'text', 'milk', 10), rec('2', '_deleted', true, 20), rec('3', '_created', true, 30), rec('4', 'text', 'milk 2', 31)]).get('listItem:i1')!;
  expect(isLive(back)).toBe(true); expect(back.fields.text.value).toBe('milk 2');
  const t = applyRecords(new Map(), [rec('1', 'checked', true, 10), rec('2', 'checked', false, 11)]).get('listItem:i1')!;
  expect(t.fields.checked.value).toBe(false);
});
test('applying is idempotent, does not mutate its input, and an edit older than the tombstone does not show as a live field', () => {
  const base = applyRecords(new Map(), [rec('1', 'text', 'a', 10)]);
  const snap = JSON.stringify([...base]);
  const next = applyRecords(base, [rec('2', 'text', 'b', 11), rec('2', 'text', 'b', 11)]);
  expect(JSON.stringify([...base])).toBe(snap);
  expect(applyRecords(next, [rec('2', 'text', 'b', 11)])).toEqual(next);
  const dead = applyRecords(new Map(), [rec('1', '_deleted', true, 20), rec('2', 'text', 'old', 10)]).get('listItem:i1')!;
  expect(isLive(dead)).toBe(false);
});

test('acceptable drops a 2099 record and keeps one 1 h ahead', () => {
  const now = 1.7e12;
  const { accepted, dropped } = acceptable([rec('1', 'text', 'x', 4_070_908_800_000), rec('2', 'text', 'y', now + 3_600_000), rec('3', 'text', 'z', now - 5)], now);
  expect(dropped).toBe(1);
  expect(accepted.map((r) => r.id)).toEqual(['2', '3']);
});
