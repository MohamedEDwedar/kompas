import { readSecretOrNull } from '../registry';

test('readSecretOrNull: a value passes, a keystore failure is null', async () => {
  expect(await readSecretOrNull('x', async () => 'k')).toBe('k');
  expect(await readSecretOrNull('x', async () => { throw new Error('locked'); })).toBeNull();
});
