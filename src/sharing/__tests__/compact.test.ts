import { clockName, wallOf } from '../compact';

test('the clock in a file name sorts as time and reads back', () => {
  const a = clockName({ wall: 5, counter: 2, member: 'm' }), b = clockName({ wall: 1_700_000_000_000, counter: 0, member: 'm' });
  expect(a < b).toBe(true);
  expect(wallOf(`members/x/${b}`)).toBe(1_700_000_000_000);
  expect(wallOf(`snapshot-${b}`)).toBe(1_700_000_000_000);
  expect(Number.isNaN(wallOf('members/x/junk.kch'))).toBe(true);
});
