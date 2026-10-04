import fs from 'node:fs';
import path from 'node:path';

// Only bank/providers/ knows a vendor: its wire shapes, host, JWT and storage names.
function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'test-utils' ? [] : sources(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}
const posix = (p: string) => p.split(path.sep).join('/');
const outside = [...sources('src'), ...sources('app')].map(posix).filter((p) => !p.startsWith('src/integrations/bank/providers/'));
const read = (p: string) => fs.readFileSync(p, 'utf8');
// secrets/keys.ts is the one place that spells the secret names. The seeded demo connections carry made-up session refs; the schema and the connection repo carry the column defaults.
const allowed = /^src\/data\/(schema\.ts|repos\/bankConnections\.ts|demo\/fixture\.ts)$|^src\/integrations\/secrets\/keys\.ts$/;

test('no vendor name, wire type, host, JWT or storage key outside bank/providers/', () => {
  const vendor = /Eb[A-Z]\w+|api\.enablebanking\.com|mintJwt|eb\.(applicationId|key|session|aspsps|pendingConnect)|bankClientFromStore|applicationId|privateKeyPem/;
  expect(outside.filter((p) => !allowed.test(p) && vendor.test(read(p)))).toEqual([]);
});

test('the enablebanking literal appears only in the schema default and the connection repo', () => {
  expect(outside.filter((p) => !allowed.test(p) && /['"]enablebanking['"]/.test(read(p)))).toEqual([]);
});
