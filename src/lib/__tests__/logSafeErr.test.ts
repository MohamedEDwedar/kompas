import { safeErr } from '../log';

test('safeErr drops the bound params of a failed query', () => {
  const e = new Error('Failed query: insert into shopping_items (text) values (?)\nparams: melk');
  expect(safeErr(e)).toBe('Error: Failed query: insert into shopping_items (text) values (?)');
  const d = Object.assign(new Error('Failed query: x\nparams: secret'), { name: 'DrizzleQueryError', cause: new Error('SQLITE_CONSTRAINT: UNIQUE') });
  expect(safeErr(d)).toBe('DrizzleQueryError: SQLITE_CONSTRAINT: UNIQUE');
  expect(safeErr('plain')).toBe('plain');
});
