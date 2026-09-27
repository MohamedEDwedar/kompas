import { backgroundLastRun } from '../useDiagnostics';

// Phase 9 Task 4: Diagnose's background-sync line, in all three languages.
jest.mock('expo-background-task', () => ({}));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));

test('never run yet', () => {
  expect(backgroundLastRun(null, 'nl')).toBe('Laatste achtergrondrun: nog niet');
  expect(backgroundLastRun(null, 'en')).toBe('Last background run: not yet');
  expect(backgroundLastRun(null, 'ar')).toBe('آخر تشغيل في الخلفية: ليس بعد');
});

test('the Amsterdam day and time of the last run', () => {
  const at = '2026-09-12T01:12:00.000Z'; // 03:12 in Amsterdam
  expect(backgroundLastRun(at, 'nl')).toBe('Laatste achtergrondrun: 12 sep 03:12');
  expect(backgroundLastRun(at, 'en')).toBe('Last background run: 12 Sep 03:12');
  expect(backgroundLastRun(at, 'ar')).toBe('آخر تشغيل في الخلفية: 12 سبتمبر 03:12');
});
