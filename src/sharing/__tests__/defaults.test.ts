import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { validateSplit } from '@/engine/split';
import { defaultFor, getShareDefaults, setShareDefault, SHARE_DEFAULTS_KEY, type DefaultSplit } from '../defaults';
import { clearHousehold, createHouseholdRow } from '../repo';
import { NOW, outbox } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));

const [A, B, C] = ['a', 'b', 'c'].map((x) => x.repeat(32));

test('a default is stored per category and read back; a category without one starts at half', async () => {
  const { db } = makeTestDb();
  expect(await getShareDefaults(db)).toEqual({});
  await setShareDefault(db, 'boodschappen', { mode: 'income' });
  await setShareDefault(db, 'uiteten', { mode: 'custom', percents: { [A]: 60, [B]: 40 } });
  const d = await getShareDefaults(db);
  expect(defaultFor(d, 'boodschappen', [A, B])).toEqual({ mode: 'income' });
  expect(defaultFor(d, 'uiteten', [A, B])).toEqual({ mode: 'custom', percents: { [A]: 60, [B]: 40 } });
  expect(defaultFor(d, 'kleding', [A, B])).toEqual({ mode: 'equal' });
  expect(defaultFor(d, null, [A, B])).toEqual({ mode: 'equal' });
});

test('null clears one category and leaves the others; the last one takes the setting with it', async () => {
  const { db } = makeTestDb();
  await setShareDefault(db, 'boodschappen', { mode: 'income' });
  await setShareDefault(db, 'uiteten', { mode: 'equal' });
  await setShareDefault(db, 'boodschappen', null);
  expect(await getShareDefaults(db)).toEqual({ uiteten: { mode: 'equal' } });
  await setShareDefault(db, 'uiteten', null);
  expect(await getSetting(db, SHARE_DEFAULTS_KEY)).toBeNull();
});

test.each<[string, Record<string, number>]>([['ninety', { [A]: 60, [B]: 30 }], ['below zero', { [A]: 150, [B]: -50 }], ['nobody', {}], ['a hair off', { [A]: 60, [B]: 40.0005 }]])('percentages that a split would refuse are refused here too: %s', async (_what, percents) => {
  const { db } = makeTestDb();
  await expect(setShareDefault(db, 'uiteten', { mode: 'custom', percents })).rejects.toThrow('percents');
  expect(await getSetting(db, SHARE_DEFAULTS_KEY)).toBeNull();
});

test('a member who left drops out and the others scale up to 100; one who joined has no part until the owner gives them one', () => {
  const d: Record<string, DefaultSplit> = { uiteten: { mode: 'custom', percents: { [A]: 50, [B]: 25, [C]: 25 } } };
  const left = defaultFor(d, 'uiteten', [A, B]);
  expect(left).toMatchObject({ mode: 'custom' });
  const percents = (left as { percents: Record<string, number> }).percents;
  expect(Object.keys(percents).sort()).toEqual([A, B]);
  expect(percents[A]).toBeCloseTo(66.666667, 5);
  expect(validateSplit({ mode: 'custom', percents }, [A, B])).toBe('ok');
  expect(defaultFor({ uiteten: { mode: 'custom', percents: { [A]: 60, [B]: 40 } } }, 'uiteten', [A, B, C])).toEqual({ mode: 'custom', percents: { [A]: 60, [B]: 40 } });
});

test('when everyone it was made with has left, it is half again: it never gives the owner everything of what a new member shares', () => {
  const d: Record<string, DefaultSplit> = { uiteten: { mode: 'custom', percents: { [A]: 60, [B]: 40 } } };
  expect(defaultFor(d, 'uiteten', [A, C])).toEqual({ mode: 'equal' }); // Sara left, Cas came
  expect(defaultFor({ uiteten: { mode: 'custom', percents: { [A]: 0, [B]: 100 } } }, 'uiteten', [A, C])).toEqual({ mode: 'equal' });
  expect(defaultFor({ uiteten: { mode: 'custom', percents: { [A]: 100, [B]: 0 } } }, 'uiteten', [A, B])).toEqual({ mode: 'custom', percents: { [A]: 100, [B]: 0 } }); // nobody left: the owner chose this
});

test('nobody to share with: no default', () => {
  expect(defaultFor({ boodschappen: { mode: 'income' } }, 'boodschappen', [A])).toBeNull();
  expect(defaultFor({}, null, [])).toBeNull();
});

test('a stored value that is no map, or an entry that is no split, is left out', async () => {
  const { db } = makeTestDb();
  for (const junk of ['junk', 7, ['equal']]) {
    await setSetting(db, SHARE_DEFAULTS_KEY, junk);
    expect(await getShareDefaults(db)).toEqual({});
  }
  await setSetting(db, SHARE_DEFAULTS_KEY, { boodschappen: { mode: 'income' }, uiteten: { mode: 'thirds' }, kleding: { mode: 'custom', percents: { [A]: '60', [B]: 40 } }, overig: null });
  expect(await getShareDefaults(db)).toEqual({ boodschappen: { mode: 'income' } });
});

test('a default stays on this phone, shares nothing, and goes with the household', async () => {
  const { db } = makeTestDb();
  await createHouseholdRow(db, { name: 'Home', myMemberId: A, now: NOW });
  await setShareDefault(db, 'boodschappen', { mode: 'income' });
  expect(await outbox(db)).toEqual([]);
  await clearHousehold(db);
  expect(await getShareDefaults(db)).toEqual({});
});
