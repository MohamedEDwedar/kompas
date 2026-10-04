import { createHash } from 'node:crypto';
import raw from '../../../../config/mail.json';

// config/mail.json is owner-edited: the conversion only adds the "providers" key, nothing else moves.
test('config/mail.json minus "providers" is unchanged', () => {
  const { providers: _p, ...rest } = raw as Record<string, unknown>;
  expect(createHash('sha1').update(JSON.stringify(rest)).digest('hex')).toBe('4e967063c8a8e3585d121ebcfef3d10f3816f48d');
});
