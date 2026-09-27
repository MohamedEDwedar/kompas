import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { budgets, categories } from '@/data/schema';
import type { Db } from '@/data/db';
import { applyBudgetLimits } from '@/data/repos/planWrite';
import { proposePlan } from '@/engine/plan';
import { proposalTemplate } from '@/integrations/llm/explainPlan';
import { useSession } from '@/state/session';
import { buildPlanProposal, useProposal } from '../useProposal';

// Phase 8 Task 8: outside demo Plan → Voorstel shows the generator's proposal and applies it on request.
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
beforeEach(async () => {
  mockDb = makeTestDb().db;
  await seedDemo(mockDb, null);
  useSession.setState({ lang: 'nl', state: null, demo: false });
});

const inputs = { incomeCents: 320000, fixedDueCents: 183000, provisionsCents: 16500, savingsTargetCents: 25000, days: 31, commitments: [], categories: [
  { key: 'boodschappen', limitCents: 48000, medianCents: 54000, referenceCents: null },
  { key: 'uiteten', limitCents: 9000, medianCents: 11000, referenceCents: null },
  { key: 'kleding', limitCents: 15000, medianCents: 12000, referenceCents: null },
] };

test('buildPlanProposal: the generator\'s rows with their labels, totals, the template paragraph and what applying writes', () => {
  const p = proposePlan(inputs);
  const m = buildPlanProposal(p, { boodschappen: 'Boodschappen', uiteten: 'Uit eten', kleding: 'Kleding' }, 'en');
  expect(m.rows.map((r) => [r.label, r.current, r.proposed, r.delta.text])).toEqual(p.rows.map((r) => [expect.any(String), expect.any(String), expect.any(String), expect.any(String)]));
  expect(m.rows[1]).toEqual({ key: 'uiteten', label: 'Eating out', current: '€ 90', proposed: `€ ${p.rows[1].proposedCents / 100}`, delta: { text: expect.stringMatching(/^[+−] € \d+$/), tone: 'tight' } });
  expect(m.narration).toBe(proposalTemplate(p.explanation, 'en'));
  expect(m.changes).toEqual(p.rows.filter((r) => r.deltaCents !== 0).map((r) => ({ key: r.key, limitCents: r.proposedCents })));
  expect(m.explanation).toEqual(p.explanation);
});

test('useProposal outside demo reads the real budgets through the generator', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0 } } });
  const { result } = await renderHook(() => useProposal(), { wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children) });
  await waitFor(() => expect(result.current.data).toBeDefined());
  const m = result.current.data!;
  expect(m.rows.map((r) => r.key)).toEqual(['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig']);
  expect(m.narration).toMatch(/^Je medianen/);
  expect(m.rows.every((r) => r.sub === undefined)).toBe(true);
});

test('applyBudgetLimits writes the proposed limits and nothing else', async () => {
  const cat = async (k: string) => (await mockDb.select({ id: categories.id }).from(categories).where(eq(categories.key, k)))[0].id;
  const [uit, kle] = [await cat('uiteten'), await cat('kleding')];
  const untouched = (rows: (typeof budgets.$inferSelect)[]) => rows.filter((b) => b.categoryId !== uit && b.categoryId !== kle).map((b) => [b.categoryId, b.limitCents]);
  const before = await mockDb.select().from(budgets);
  await applyBudgetLimits(mockDb, [{ key: 'uiteten', limitCents: 7000 }, { key: 'kleding', limitCents: 10000 }]);
  const after = await mockDb.select().from(budgets);
  expect(after.find((b) => b.categoryId === uit)!.limitCents).toBe(7000);
  expect(after.find((b) => b.categoryId === kle)!.limitCents).toBe(10000);
  expect(untouched(after)).toEqual(untouched(before));
  await expect(applyBudgetLimits(mockDb, [{ key: 'nope', limitCents: 1 }])).rejects.toThrow('unknown category nope');
});
