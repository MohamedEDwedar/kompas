import { makeTestDb } from '@/data/__tests__/testDb';
import { loadSettingsSnapshot } from '@/hooks/useSettingsData';
import { getTaskConfig, setTaskConfig } from '../settings';

// Closeout C: ProviderPicker's save writes what Phase 1's adapter reads — `ai.<task>`, `ai.default` for the
// text tasks — and the Settings screens read the same keys back.
test('task configs round-trip through the settings table with the ai.default fallback', async () => {
  const { db } = makeTestDb();
  expect(await getTaskConfig(db, 'categorise')).toBeNull();
  await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' });
  await setTaskConfig(db, 'chat', { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' });
  expect((await getTaskConfig(db, 'categorise'))?.model).toBe('deepseek-chat');
  expect((await getTaskConfig(db, 'chat'))?.providerId).toBe('openai');
  expect(await getTaskConfig(db, 'receiptVision')).toBeNull(); // vision needs its own model
  const snap = await loadSettingsSnapshot(db, new Date('2026-09-13T12:00:00Z'));
  expect(snap.ai.explain?.model).toBe('deepseek-chat');
  expect(snap.ai.chat?.model).toBe('gpt-4o-mini');
});
