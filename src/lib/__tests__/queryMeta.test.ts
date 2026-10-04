// Review M2 (AGENTS.md §7): a digits change (Settings → Language & theme) refetched every query, the model-worded ones
// (narration, the plan explanation) included. Now it refreshes only the queries whose models carry formatted numbers:
// they declare meta FORMATTED; a model-worded query declares MODEL_PROSE and keeps its answer.
import fs from 'node:fs';
import path from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import { FORMATTED, MODEL_PROSE, refreshFormatted } from '../queryMeta';

test('refreshFormatted invalidates the formatted queries only', async () => {
  const client = new QueryClient();
  client.setQueryData(['today', false, null, 'ar'], 1);
  client.setQueryData(['narration', 'ar', '2026-09-28'], 'prose');
  client.setQueryData(['account-list'], []);
  client.getQueryCache().find({ queryKey: ['today', false, null, 'ar'] })!.options.meta = FORMATTED;
  client.getQueryCache().find({ queryKey: ['narration', 'ar', '2026-09-28'] })!.options.meta = MODEL_PROSE;
  await refreshFormatted(client);
  const stale = (key: unknown[]) => client.getQueryState(key)?.isInvalidated;
  expect(stale(['today', false, null, 'ar'])).toBe(true);
  expect(stale(['narration', 'ar', '2026-09-28'])).toBe(false);
  expect(stale(['account-list'])).toBe(false);
  client.clear(); // drops the 5-minute gc timers, which would keep an in-band jest process (CI, 2 cores) alive
});

// Every query keyed by the language bakes language- and digits-dependent text into its model, so it must say which kind
// it is; the app's digits subscription uses refreshFormatted, never a bare invalidateQueries().
const root = path.resolve(__dirname, '../../..');
const sources = ['src/hooks', 'src/screens', 'src/components'].flatMap((dir) =>
  fs.readdirSync(path.join(root, dir), { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__')).map((f) => path.join(dir, f)));

test('every useQuery keyed by the language declares FORMATTED or MODEL_PROSE', () => {
  const undeclared: string[] = [];
  for (const file of sources) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/useQuery\(\{([\s\S]*?)queryFn/g)) {
      const head = m[1];
      if (/queryKey: \[[^\]]*\blang\b/.test(head) && !/meta: (FORMATTED|MODEL_PROSE)/.test(head)) undeclared.push(`${file}: ${/queryKey: \[[^\]]*\]/.exec(head)?.[0]}`);
    }
  }
  expect(undeclared).toEqual([]);
});

test('the digits subscription refreshes the formatted queries only', () => {
  const src = fs.readFileSync(path.join(root, 'src/components/AppProviders.tsx'), 'utf8');
  expect(src).toMatch(/s\.digits !== prev\.digits\) void refreshFormatted\(client\)/);
  expect(src).not.toMatch(/digits[^\n]*invalidateQueries\(\)/);
});
