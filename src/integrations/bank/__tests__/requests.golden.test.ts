import fs from 'node:fs';
import { makeTestDb } from '@/data/__tests__/testDb';
import { makeEnableBanking } from '../providers/enablebanking';
import { testKeyPem } from '@/test-utils/testKeys';
import { completeConnect, startConnect } from '../connect';
import { syncBank } from '../syncBank';

// Every request the connect and sync flow sends (method, path, body), recorded from the pre-conversion code
// into tests/fixtures/bank-golden/requests.json; the conversion must send the same ones.
jest.mock('@/integrations/secrets/secureStore', () => ({ getSecret: async () => null, setSecret: async () => {}, deleteSecret: async () => {} }));
jest.mock('@/integrations/secrets/largeSecret', () => ({ putLargeSecret: async () => {}, getLargeSecret: async () => null }));

const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}.json`, 'utf8'));
const now = new Date('2026-09-13T12:00:00+02:00');

test('connect and sync send the recorded requests', async () => {
  const sent: { method: string; path: string; body: unknown }[] = [];
  const f = (async (url: string, init: { method: string; body?: string }) => {
    const path = String(url).replace('https://api.enablebanking.com', '');
    sent.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : null });
    const p = path.split('?')[0];
    const json = p === '/auth' ? fx('auth') : p === '/sessions' ? fx('sessions') : p.endsWith('/balances') ? fx('balances')
      : p.endsWith('/transactions') ? fx(path.includes('continuation_key') ? 'accounts-transactions-p2' : 'accounts-transactions-p1') : p === '/aspsps' ? fx('aspsps') : null;
    return new Response(json ? JSON.stringify(json) : '', { status: 200 });
  }) as unknown as typeof fetch;
  const client = makeEnableBanking({ fetch: f, now: () => now, credentials: async () => ({ applicationId: 'app-1', privateKeyPem: testKeyPem }) });
  const { db } = makeTestDb();
  const s = await startConnect(db, client, { name: 'ING', country: 'NL' }, now);
  await completeConnect(db, client, `kompas://bank/callback?code=abc&state=${s.state}`, now);
  await syncBank(db, { aggregator: client, now, force: true });
  const got = JSON.parse(JSON.stringify(sent).replace(s.state, '<state>'));
  const out = 'tests/fixtures/bank-golden/requests.json';
  if (process.env.GOLDEN) fs.writeFileSync(out, JSON.stringify(got, null, 1) + '\n');
  expect(got).toEqual(JSON.parse(fs.readFileSync(out, 'utf8')));
});
