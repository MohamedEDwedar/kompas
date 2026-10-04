import { createHash } from 'node:crypto';
import raw from '../../../../config/mail.json';

// config/mail.json is owner-edited: the conversion adds the "providers" key. Updated on purpose by the gate fix round (A5): the
// klarna/riverty/in3 seed rows left the file for the pay-later registry; one `{ "registry": "paylater" }` row marks their place.
// Nothing else moves.
test('config/mail.json minus "providers" is unchanged', () => {
  const { providers: _p, ...rest } = raw as Record<string, unknown>;
  expect(createHash('sha1').update(JSON.stringify(rest)).digest('hex')).toBe('4869f1133a14a7821e2616047d1843a4b0baf994');
});
