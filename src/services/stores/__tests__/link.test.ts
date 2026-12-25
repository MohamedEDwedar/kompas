import { setAlias } from '@/data/repos/stores';
import { setSetting } from '@/data/repos/settings';
import { receipts } from '@/data/schema';
import { CYCLE, NOW, TODAY, storeDb } from '@/test-utils/storeFixture';
import { eq } from 'drizzle-orm';
import { listStores, storeDetail } from '../queries';
import { storeOfKey, storeOfName } from '../link';

// Winkels Task 7 (stores spec §3.1): a transaction's, receipt's or purchase's store name opens its store — only when
// the key is a store, by the list's own rules.

test('a store name links to its store, through its alias; keys that are not stores do not link', async () => {
  const s = await storeDb();
  const { db, bank, rule, receipt } = s;
  await rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await bank('name:AH TO GO', '2026-09-11', -420);
  await setAlias(db, 'name:AH TO GO', 'name:ALBERT HEIJN', 'link', null, NOW);
  await bank('atm', '2026-09-10', -5000);
  await rule('name:WERKGEVER BV', 'Werkgever', 'inkomen');
  await bank('name:WERKGEVER BV', '2026-09-24', 250000);
  await rule('iban:NL00RABO0000000001', 'Woningstichting', 'wonen');
  await bank('iban:NL00RABO0000000001', '2026-09-01', -95000);
  await bank('name:TIKKIE', '2026-09-05', -1250);
  await bank('iban:NL99BANK0000009876', '2026-09-06', -2500, { displayName: 'J. Jansen' }); // a person
  const shopIban = await bank('iban:NL11SHOP0000000011', '2026-09-06', -3100, { displayName: 'Webwinkel' });
  await receipt('Webwinkel', '2026-09-06', 3100, { tx: shopIban }); // an order paid by transfer: a store
  await bank('name:VERENIGING X', '2026-09-07', -1500);
  await setSetting(db, 'store.excluded.name:VERENIGING X', true);

  expect(await storeOfKey(db, 'name:ALBERT HEIJN')).toBe('name:ALBERT HEIJN');
  expect(await storeOfKey(db, 'name:AH TO GO')).toBe('name:ALBERT HEIJN');
  expect(await storeOfName(db, 'Albert Heijn')).toBe('name:ALBERT HEIJN');
  expect(await storeOfKey(db, 'iban:NL11SHOP0000000011')).toBe('iban:NL11SHOP0000000011');
  for (const k of ['atm', 'name:WERKGEVER BV', 'iban:NL00RABO0000000001', 'name:TIKKIE', 'iban:NL99BANK0000009876', 'name:VERENIGING X', '']) expect(await storeOfKey(db, k)).toBeNull();

  // The same verdicts as the list.
  const listed = new Set((await listStores(db, { cycle: CYCLE, sort: 'az', query: '', today: TODAY })).map((r) => r.key));
  for (const k of ['name:ALBERT HEIJN', 'iban:NL11SHOP0000000011']) expect(listed.has(k)).toBe(true);
  for (const k of ['atm', 'name:WERKGEVER BV', 'iban:NL00RABO0000000001', 'name:TIKKIE', 'iban:NL99BANK0000009876', 'name:VERENIGING X']) expect(listed.has(k)).toBe(false);
});

// Clarity C6, Task 12b point 3: an order that was refunded before the bank showed it is in no shop, so the name on its receipt opened "No shop found".
test('a shop known only from a refunded order has no page, so its name does not link', async () => {
  const { db, bank, rule, receipt } = await storeDb();
  const page = (name: string) => storeDetail(db, `name:${name}`, { cycle: CYCLE, today: TODAY });
  const refunded = async (name: string) => { const id = await receipt(name, '2026-09-10', 3000, { source: 'mail' }); await db.update(receipts).set({ refundedAt: '2026-09-12' }).where(eq(receipts.id, id)); };
  await refunded('Elders');
  expect([await page('ELDERS'), await storeOfName(db, 'Elders')]).toEqual([null, null]);
  await receipt('Elders', '2026-09-14', 1000, { source: 'mail' }); // ordered again: a shop
  expect([(await page('ELDERS'))?.key, await storeOfName(db, 'Elders')]).toEqual(['name:ELDERS', 'name:ELDERS']);
  await refunded('Shop');
  await rule('name:SHOP', 'Shop', 'kleding'); // known by its rule
  expect([(await page('SHOP'))?.key, await storeOfName(db, 'Shop')]).toEqual(['name:SHOP', 'name:SHOP']);
  await refunded('Paid');
  await bank('name:PAID', '2026-09-10', -3000); // the bank did show it, without a category yet
  expect([(await page('PAID'))?.key, await storeOfName(db, 'Paid')]).toEqual(['name:PAID', 'name:PAID']);
});
