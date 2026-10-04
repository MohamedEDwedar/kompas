import { log } from '../log';

const drizzle = () => Object.assign(new Error('Failed query: insert into wish\nparams: SECRETWORD,12'), { name: 'DrizzleQueryError', query: 'insert into wish', params: ['SECRETWORD', 12], cause: new Error('UNIQUE constraint failed') });
const last = () => log.lines().at(-1)!;

test('S1: an Error as data never puts its SQL params in the line', () => {
  log.error('x', drizzle());
  expect(last()).not.toContain('SECRETWORD');
  expect(last()).toContain('UNIQUE constraint failed');
});
test('S1: an Error nested in an object, and a String(e) with params, are cut too', () => {
  log.warn('x', { err: drizzle(), n: 1 });
  expect(last()).not.toContain('SECRETWORD');
  log.warn('x', String(drizzle()));
  expect(last()).not.toContain('SECRETWORD');
  log.warn('x', { params: ['SECRETWORD'], query: 'q SECRETWORD' });
  expect(last()).not.toContain('SECRETWORD');
});
test('S1: plain data is untouched', () => {
  log.info('x', { a: 1, b: 'ok' });
  expect(last()).toContain('{"a":1,"b":"ok"}');
});

test('S1: a params key nested deeper than the filter reaches is replaced, never written', () => {
  log.warn('x', { a: { b: { c: { d: { params: ['SECRETWORD'] } } } } });
  expect(last()).not.toContain('SECRETWORD');
  expect(last()).toContain('[…]');
});
