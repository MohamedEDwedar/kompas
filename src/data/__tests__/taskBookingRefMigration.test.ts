import { applyMigration, dbAt } from './migrateTo';

test('0044 adds the booking number, the mail time and the old day to the tasks already stored, empty, and keeps them', () => {
  const { raw } = dbAt(43);
  raw.prepare("insert into tasks (source, kind, title, sender, starts_at, confidence, status, created_at, owner_edited, mail_day, source_ref) values ('mail', 'appointment', 'Dentist', 'care@dentist.nl', '2026-10-08T14:30', 0.9, 'open', '2026-10-01T10:00:00Z', 1, '2026-10-07', 'r1')").run();
  applyMigration(raw, 44);
  expect(raw.prepare('select title, starts_at, owner_edited, mail_day, source_ref, booking_ref, mail_at, moved_from from tasks').all()).toEqual([{ title: 'Dentist', starts_at: '2026-10-08T14:30', owner_edited: 1, mail_day: '2026-10-07', source_ref: 'r1', booking_ref: null, mail_at: null, moved_from: null }]);
  // Not unique: a customer number repeats across a sender's appointments.
  const add = raw.prepare("insert into tasks (source, kind, title, sender, confidence, created_at, booking_ref) values ('mail', 'appointment', 'x', 'care@dentist.nl', 0.9, 't', 'bk-77')");
  add.run();
  expect(() => add.run()).not.toThrow();
  // A plain index: a partial one is used only when the query repeats its condition.
  expect(raw.prepare("select sql from sqlite_master where name = 'tasks_booking_ref_idx'").all()).toEqual([{ sql: 'CREATE INDEX `tasks_booking_ref_idx` ON `tasks` (`sender`,`booking_ref`)' }]);
});
