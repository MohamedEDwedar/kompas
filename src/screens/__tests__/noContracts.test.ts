import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(__dirname, '../../..');
const exists = (p: string) => fs.existsSync(path.join(ROOT, p));
test('contracts are fixed costs: no contracts screen, sheet, repo, hub row or route is left', () => {
  for (const p of ['app/(tabs)/plan/contracts.tsx', 'src/screens/PlanContracts.tsx', 'src/components/sheets/ContractEdit.tsx', 'src/hooks/useContracts.ts', 'src/data/repos/contracts.ts', 'src/engine/contracts.ts']) expect(exists(p)).toBe(false);
  const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/design-sync/tests/routes.json'), 'utf8')).screens as Record<string, { route: string }>;
  expect(Object.values(routes).map((r) => r.route)).not.toContain('/plan/contracts');
  expect(fs.readFileSync(path.join(ROOT, 'src/navigation/features.ts'), 'utf8')).not.toContain('/plan/contracts');
  expect(fs.readFileSync(path.join(ROOT, 'src/hooks/usePlan.ts'), 'utf8')).not.toContain('/plan/contracts');
});
