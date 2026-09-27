import { presets, listModels, pickRecommended } from '../providers';

test('presets map config/providers.json to the adapter shape, DeepSeek first (DECISIONS #5)', () => {
  const p = presets();
  expect(p[0]).toEqual(expect.objectContaining({ id: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', modelsEndpoint: true }));
  expect(p.map((x) => x.id)).toEqual(['deepseek', 'gemini', 'openai', 'custom']);
});

test('listModels reads data[].id with the bearer key; 401 is auth', async () => {
  const seen: { url: string; auth: string }[] = [];
  const ok = (async (url: string, init: { headers: Record<string, string> }) => { seen.push({ url, auth: init.headers.authorization }); return { ok: true, status: 200, json: async () => ({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }) }; }) as unknown as typeof fetch;
  expect(await listModels('https://api.deepseek.com/v1/', 'sk-1', ok)).toEqual(['deepseek-chat', 'deepseek-reasoner']);
  expect(seen[0]).toEqual({ url: 'https://api.deepseek.com/v1/models', auth: 'Bearer sk-1' });
  const denied = (async () => ({ ok: false, status: 401 })) as unknown as typeof fetch;
  await expect(listModels('https://x', 'bad', denied)).rejects.toMatchObject({ code: 'auth' });
});

test('pickRecommended honours pattern order', () => {
  expect(pickRecommended(['gpt-4o', 'gpt-4o-mini'], ['mini', '4o'])).toBe('gpt-4o-mini');
  expect(pickRecommended(['x'], ['chat'])).toBeNull();
});

test('listModels: a 200 page that is not JSON is unreachable, not a crash', async () => {
  const portal = (async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } })) as unknown as typeof fetch;
  await expect(listModels('https://x', 'sk', portal)).rejects.toMatchObject({ code: 'network' });
});
