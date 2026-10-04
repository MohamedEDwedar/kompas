import fs from 'node:fs';
import { bankAggregatorContract } from './contract';
import { makeEnableBanking } from '../providers/enablebanking';
import { makeFake } from '../providers/fake';

bankAggregatorContract('fake', async () => { const f = makeFake(); return { agg: f.agg, script: f.script }; });
bankAggregatorContract('enablebanking (fixtures through a stub fetch)', async () => {
  let mode = 'ok';
  const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}`, 'utf8'));
  const fetchStub = (async (url: string) => {
    if (mode === 'offline') throw new TypeError('network');
    if (mode !== 'ok') return new Response(JSON.stringify({ message: 'x' }), { status: Number(mode) });
    return new Response(JSON.stringify(String(url).includes('/balances') ? fx('balances.json') : fx('accounts-transactions-p1.json')), { status: 200 });
  }) as unknown as typeof fetch;
  const agg = makeEnableBanking({ fetch: fetchStub, now: () => new Date('2026-10-04T10:00:00Z'), credentials: async () => ({ applicationId: 'app-123', privateKeyPem: JSON.parse(fs.readFileSync('tests/fixtures/bank-golden/key.json', 'utf8')).pem }) });
  return { agg, script: (s) => { mode = s; } };
});

test('a second aggregator is one adapter plus config', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/bank.json', () => ({ aggregators: [{ id: 'fake' }], redirectUrl: 'https://r/', consentDays: 90, historyDays: 30 }));
    expect(require('../registry').defaultAggregator({}).id).toBe('fake');
  });
});
