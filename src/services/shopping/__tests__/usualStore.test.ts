import { storeDb } from '@/test-utils/storeFixture';
import { usualStore, usualStores } from '../usualStore';

// The usual store: the owner's grocers, the biggest spend of the last 91 days (one definition for the sheet, new lists and prices).
const TODAY = '2026-09-20';

test('the biggest spender of the last three months among the grocers; old spend and non-grocers do not count', async () => {
  const s = await storeDb();
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await s.rule('name:LIDL', 'Lidl', 'boodschappen');
  await s.rule('name:SHELL', 'Shell', 'vervoer');
  await s.bank('name:ALBERT HEIJN', '2025-01-10', -90000); // years of spend, but long ago
  await s.bank('name:ALBERT HEIJN', '2026-09-01', -3000);
  await s.bank('name:LIDL', '2026-09-05', -4500);
  await s.bank('name:SHELL', '2026-09-06', -9000); // biggest, but not a grocer
  expect(await usualStore(s.db, TODAY)).toBe('name:LIDL');
  expect((await usualStores(s.db, TODAY)).map((r) => r.key)).toEqual(['name:LIDL', 'name:ALBERT HEIJN']);
});

test('no stores at all: none; no grocer yet: every store counts', async () => {
  const s = await storeDb();
  expect(await usualStore(s.db, TODAY)).toBeNull();
  await s.rule('name:SHELL', 'Shell', 'vervoer');
  await s.bank('name:SHELL', '2026-09-06', -9000);
  expect(await usualStore(s.db, TODAY)).toBe('name:SHELL');
});
