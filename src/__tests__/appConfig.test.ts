import app from '../../app.json';

test('S2: Android Auto Backup is off (the database must not reach the Google backup)', () => {
  expect((app.expo.android as { allowBackup?: boolean }).allowBackup).toBe(false);
});
