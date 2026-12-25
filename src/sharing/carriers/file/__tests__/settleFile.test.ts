import { listSettlements, recordSettlement } from '@/data/repos/split';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { bankRow, NOW, on, sharePurchase, syncBoth, twoPhones } from '../../../testHelpers';
import { exportChanges, importFile } from '..';

// The share file is the carrier that works today, and opening one is no sync: a settle-up in it has to meet its payment there and then.
const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-file-system', () => {
  const uriOf = (p: any[]) => p.map((x) => (typeof x === 'string' ? x : x.uri)).join('/').replace(/([^:])\/+/g, '$1/');
  class File {
    uri: string;
    constructor(...p: any[]) { this.uri = uriOf(p); }
    write(b: Uint8Array) { mockFiles.set(this.uri, b.slice()); }
    async bytes() { const b = mockFiles.get(this.uri); if (!b) throw new Error('missing'); return b.slice(); }
  }
  class Directory { uri: string; exists = true; constructor(...p: any[]) { this.uri = uriOf(p); } create() {} }
  return { File, Directory, Paths: { cache: { uri: 'mem:///cache' } } };
});
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }));
jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../../../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../../../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../../../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

test('an opened file that carries a settle-up: the payment is found at once, before any sync', async () => {
  const t = await twoPhones();
  const tx = await bankRow(t.a, { day: '2026-10-02', cents: -10000, category: CATEGORY_KEY.groceries });
  await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 5000 }, day: '2026-10-02' });
  await syncBoth(t.a, t.b, t.carrier);
  const paid = await bankRow(t.b, { day: '2026-10-03', cents: -5000, category: CATEGORY_KEY.other, merchantKey: 'iban:NL02TEST0000000002', displayName: 'Sam' });
  await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-03' }, NOW));
  const file = (await on(t.a, () => exportChanges(t.a.db, NOW, async () => {})))!;
  expect((await on(t.b, () => importFile(t.b.db, file.uri, NOW))).applied).toBeGreaterThan(0);
  expect((await listSettlements(t.b.db)).map((s) => s.transactionId)).toEqual([paid]);
});
