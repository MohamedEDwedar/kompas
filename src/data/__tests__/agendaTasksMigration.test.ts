import { makeTestDb } from './testDb';

test('tasks carry the agenda columns with their defaults', () => {
  const { raw } = makeTestDb();
  raw.prepare("insert into tasks (source, kind, title, sender, confidence, created_at) values ('manual', 'action', 'x', '', 1, '2026-10-05T00:00:00Z')").run();
  const row = raw.prepare('select notes, due_time, alert_mode, owner_edited from tasks').get() as Record<string, unknown>;
  expect(row).toEqual({ notes: null, due_time: null, alert_mode: null, owner_edited: 0 });
});
