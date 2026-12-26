import fs from 'node:fs';
import path from 'node:path';
import { rules } from '@/services/alerts/rules';
import { base } from '@/test-utils/alertContext';

const src = path.resolve(__dirname, '..');
const exists = (f: string) => fs.existsSync(path.join(src, f));

test('the removed screens, hooks and engines are gone', () => {
  for (const f of ['screens/settings/Server.tsx', 'screens/settings/Telegram.tsx', 'screens/settings/__tests__/Server.test.tsx', 'screens/PlanWhatIf.tsx', 'hooks/useWhatIf.ts', 'data/demo/whatIf.ts', 'screens/WeeklyReview.tsx', 'hooks/useReview.ts', 'components/ReviewCard.tsx', 'components/QuickAction.tsx', 'components/sheets/NibudProfile.tsx', 'components/ReviewSection.tsx', 'components/SliderField.tsx', 'components/WhatIfResult.tsx', 'components/ScreenStub.tsx', 'components/HealthFigure.tsx', 'components/sheets/Wish.tsx', 'screens/Todo.tsx', 'screens/__tests__/Todo.test.tsx', 'components/sheets/Task.tsx', 'components/sheets/TaskAdd.tsx', 'components/sheets/__tests__/Task.test.tsx', 'data/demo/tasks.ts',
    // Clarity C6: Savings holds the goals and Health, a yearly cost is a fixed cost.
    'screens/PlanGoals.tsx', 'screens/PlanProvisions.tsx', 'screens/InsightsHealth.tsx', 'components/sheets/ProvisionEdit.tsx', 'hooks/useProvisions.ts', 'data/demo/provisions.ts', 'components/charts/MonthStrip.tsx',
    // Clarity C7: "Can I afford it?" answers with one rule.
    'components/sheets/Check.tsx', 'engine/purchaseCheck.ts', 'hooks/usePurchaseCheck.ts']) {
    expect([f, exists(f)]).toEqual([f, false]);
  }
});

test('the What-if engine stays and the unused Nibud profile repo is gone', () => {
  expect(exists('engine/whatIf.ts')).toBe(true);
  expect(exists('data/repos/nibudProfile.ts')).toBe(false);
});

test('weekly_review raises nothing any more', () => {
  expect(rules.weekly_review(base())).toEqual([]);
});

test('no sheet nibud or provision and no overlay id for them', () => {
  expect(fs.readFileSync(path.join(src, 'state/overlay.ts'), 'utf8')).not.toMatch(/'(nibud|provision|check)'/);
  expect(fs.readFileSync(path.join(src, 'components/sheets/index.ts'), 'utf8')).not.toMatch(/provision/i);
});

// Plain fs walk of src/ and app/ (tests and the legacy route table excluded): none of the removed names is referenced.
test('no removed identifier is referenced in app code', () => {
  const names = /\b(useWhatIf|useWhatIfSave|useReview|useSaveNibudProfile|needsReviewTx|WeeklyReview|PlanWhatIf|HealthFigure|PlanGoals|PlanProvisions|InsightsHealth|ProvisionEdit|useProvisions|useSaveProvision|saveProvision|listProvisions|provisionAnnual|perMonthSetAside|upcomingNotCovered|MonthStrip|purchaseCheck|usePurchaseCheck|checkVerdict|useAddWish|daysOfAllowance|categoryAfter|thenBelowZero|SelectField)\b/;
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'node_modules') walk(p); }
      else if (/\.tsx?$/.test(e.name) && names.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(src, p));
    }
  };
  walk(src);
  walk(path.resolve(src, '..', 'app'));
  expect(hits).toEqual([]);
});
