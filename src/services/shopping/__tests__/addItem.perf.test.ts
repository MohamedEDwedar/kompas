import { buildPerfSeed, type PerfSeed } from '@/data/__tests__/perfSeed';
import { productCandidates } from '../addItem';
import { timeBest } from '@/test-utils/perfClock';

describe('perf seed', () => {
  let seed: PerfSeed;
  beforeAll(async () => { seed = await buildPerfSeed(); }, 60_000);
  test('productCandidates: <= 10 ms, one pre-filter statement plus one history statement', async () => {
    const spy = jest.spyOn(seed.raw, 'prepare');
    await productCandidates(seed.db, 'product 7'); // warm-up
    spy.mockClear();
    const c = await productCandidates(seed.db, 'product 7');
    expect(c.length).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledTimes(2); // the statement count: the same on any machine
    spy.mockRestore();
    const { cost, load } = await timeBest(() => productCandidates(seed.db, 'product 7'), 9);
    expect(cost).toBeLessThanOrEqual(10 * Number(process.env.KOMPAS_PERF_SCALE ?? 1) * load);
  });
});
