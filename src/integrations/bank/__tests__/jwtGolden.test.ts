import fs from 'node:fs';
import { mintJwt } from '../providers/enablebanking/jwt';

// RS256 PKCS#1 v1.5 is deterministic: a fixed key, clock and app id give fixed bytes (golden made from the pre-conversion code).
const read = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/bank-golden/${n}.json`, 'utf8'));
const PEM: string = read('key').pem;
const out = 'tests/fixtures/bank-golden/jwt.json';
const token = mintJwt('app-123', PEM, new Date('2026-10-04T10:00:00Z'));
if (process.env.GOLDEN) fs.writeFileSync(out, JSON.stringify({ token }, null, 1) + '\n');

test('the JWT for a fixed key, app id and clock', () => {
  expect(token).toBe(read('jwt').token);
});
