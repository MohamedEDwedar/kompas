import { safeErr } from '../log';

test('safeErr cuts the SQL params and prefers a drizzle cause', () => {
  expect(safeErr(new Error('Failed query: insert into t\nparams: melk,secret'))).toBe('Error: Failed query: insert into t');
  const drizzle = Object.assign(new Error('Failed query: x\nparams: secret'), { name: 'DrizzleQueryError', cause: new Error('UNIQUE constraint failed') });
  expect(safeErr(drizzle)).toBe('DrizzleQueryError: UNIQUE constraint failed');
  expect(safeErr('plain')).toBe('Error: plain');
});
