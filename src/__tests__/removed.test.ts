import fs from 'node:fs';
import path from 'node:path';
import { rules } from '@/services/alerts/rules';
import { base } from '@/test-utils/alertContext';

const src = path.resolve(__dirname, '..');
const exists = (f: string) => fs.existsSync(path.join(src, f));

test('the removed screens, hooks and engines are gone', () => {
  for (const f of ['screens/settings/Server.tsx', 'screens/settings/Telegram.tsx', 'screens/settings/__tests__/Server.test.tsx', 'screens/PlanWhatIf.tsx', 'hooks/useWhatIf.ts', 'data/demo/whatIf.ts', 'screens/WeeklyReview.tsx', 'hooks/useReview.ts', 'components/ReviewCard.tsx', 'components/QuickAction.tsx', 'components/sheets/NibudProfile.tsx', 'components/ReviewSection.tsx']) {
    expect([f, exists(f)]).toEqual([f, false]);
  }
});

test('the What-if engine and the Nibud repo stay', () => {
  expect(exists('engine/whatIf.ts')).toBe(true);
  expect(exists('data/repos/nibudProfile.ts')).toBe(true);
});

test('weekly_review raises nothing any more', () => {
  expect(rules.weekly_review(base())).toEqual([]);
});

test('no sheet nibud and no overlay id for it', () => {
  expect(fs.readFileSync(path.join(src, 'state/overlay.ts'), 'utf8')).not.toMatch(/'nibud'/);
});
