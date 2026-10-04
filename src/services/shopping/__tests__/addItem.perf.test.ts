import { buildPerfSeed, type PerfSeed } from '@/data/__tests__/perfSeed';
import { productCandidates } from '../addItem';

describe('perf seed', () => {
  let seed: PerfSeed;
  beforeAll(async () => { seed = await buildPerfSeed(); }, 60_000);
  test('productCandidates: <= 10 ms, one pre-filter statement plus one history statement', async () => {
    const spy = jest.spyOn(seed.raw, 'prepare');
    await productCandidates(seed.db, 'product 7'); // warm-up
    spy.mockClear();
    const t0 = performance.now();
    const c = await productCandidates(seed.db, 'product 7');
    const ms = performance.now() - t0;
    expect(c.length).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(ms).toBeLessThanOrEqual(10 * Number(process.env.KOMPAS_PERF_SCALE ?? 1));
  });
});
