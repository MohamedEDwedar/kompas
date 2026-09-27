import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';
import { saveProviderChoice } from '../useAiSettings';
import { LlmError } from '@/integrations/llm/openaiCompatible';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, k: string | null) => { if (k) mockKeys.set(id, k); else mockKeys.delete(id); },
}));
const mockModels = jest.fn();
jest.mock('@/integrations/llm/providers', () => ({ ...jest.requireActual('@/integrations/llm/providers'), listModels: (...a: unknown[]) => mockModels(...a) }));
beforeEach(() => { mockKeys.clear(); mockModels.mockReset(); });

test('a new key is validated against GET /models, stored, and an empty model takes the recommended one', async () => {
  const { db } = makeTestDb();
  mockModels.mockResolvedValue(['deepseek-reasoner', 'deepseek-chat']);
  const r = await saveProviderChoice(db, { task: 'categorise', providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: '', apiKey: 'sk-good' });
  expect(r).toEqual({ models: ['deepseek-reasoner', 'deepseek-chat'] });
  expect(mockModels).toHaveBeenCalledWith('https://api.deepseek.com/v1', 'sk-good');
  expect(mockKeys.get('deepseek')).toBe('sk-good');
  expect(await getSetting(db, 'ai.categorise')).toEqual({ providerId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' });
  // Task 4b: the list is kept for the vision suggestion (visionReady).
  expect(await getSetting(db, 'ai.models.deepseek')).toEqual(['deepseek-reasoner', 'deepseek-chat']);
});

test('a rejected key stores nothing and returns the error code', async () => {
  const { db } = makeTestDb();
  mockModels.mockRejectedValue(new LlmError('auth'));
  expect(await saveProviderChoice(db, { task: 'categorise', providerId: 'deepseek', baseUrl: 'https://x', model: 'm', apiKey: 'sk-bad' })).toEqual({ error: 'auth' });
  expect(mockKeys.has('deepseek')).toBe(false);
  expect(await getSetting(db, 'ai.categorise')).toBeNull();
});

test('without a new key the choice is saved as typed and the stored key stays', async () => {
  const { db } = makeTestDb();
  mockKeys.set('deepseek', 'sk-old');
  expect(await saveProviderChoice(db, { task: 'categorise', providerId: 'deepseek', baseUrl: 'https://x', model: 'deepseek-chat' })).toEqual({ models: [] });
  expect(mockModels).not.toHaveBeenCalled();
  expect(mockKeys.get('deepseek')).toBe('sk-old');
});
