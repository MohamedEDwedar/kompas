import journal from '../migrations/meta/_journal.json';

// Drizzle runs a migration only when its `when` is later than that of the last one that ran. One that was generated on a branch
// and merged after a later one never runs on a phone that has the later one, and an empty database, as every test has, shows
// nothing of it (S-42). The remedy is to generate it again on the merged tree.
const late = (entries: { when: number; tag: string }[]) => entries.filter((e, i) => i > 0 && e.when <= entries[i - 1].when).map((e) => e.tag);

test('every migration is later than the one before it', () => {
  expect(journal.entries.length).toBeGreaterThan(40);
  expect(late(journal.entries)).toEqual([]);
  expect(late([{ when: 2, tag: 'a' }, { when: 1, tag: 'b' }, { when: 3, tag: 'c' }, { when: 3, tag: 'd' }])).toEqual(['b', 'd']);
});
