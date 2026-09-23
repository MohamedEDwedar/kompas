import { buildProposal } from '../useProposal';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';
import { DISCRETIONARY_KEYS, PROPOSED_CENTS } from '@/data/demo/proposal';

// Order test (controller ruling 3) — prototype/parts/3-scan-plan.html's PlanProposal table, verbatim.
test('buildProposal reproduces the reference order, cuts and totals', () => {
  const v = fixtureViews(fixture);
  const overrides = { discretionaryKeys: new Set(DISCRETIONARY_KEYS), proposedCents: PROPOSED_CENTS };
  const m = buildProposal({ now: DEMO_NOW, lang: 'nl', demo: true, budgets: v.budgets, overrides });
  expect(m.rows.map((r) => r.key)).toEqual(['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig']);
  expect(m.rows.map((r) => r.proposed)).toEqual(['€ 480', '€ 70', '€ 40', '€ 40', '€ 120', '€ 100', '€ 80']);
  expect(m.rows.map((r) => r.delta.text)).toEqual(['—', '− € 20', '− € 20', '—', '—', '− € 50', '—']);
  // Koffie & snacks is discretionary but has no PROPOSED_CENTS entry (proposal.ts ruling A: discretionary
  // AND an explicit proposedCents) — it stays put, delta "—", same as the non-discretionary rows.
  expect(m.rows.find((r) => r.key === 'koffie')!.delta.tone).toBe('ink-2');
  // Only Boodschappen carries the "waarvan snacks/drank" sub-line.
  expect(m.rows.find((r) => r.key === 'boodschappen')!.sub).toBe('waarvan snacks/drank € 71');
  expect(m.rows.find((r) => r.key === 'uiteten')!.sub).toBeUndefined();
  expect(m.totalCurrent).toBe('€ 1.020');
  expect(m.totalProposed).toBe('€ 930');
  expect(m.totalDelta).toBe('− € 90');
  expect(m.narration).toBe(
    'Je variabele uitgaven liggen € 120 boven je limieten. Boodschappen zit op je mediaan; het verschil zit in uit eten en kleding. Dit voorstel houdt boodschappen gelijk en verlaagt de rest tot je mediaan van de laatste 6 periodes, zodat Buffer op koers blijft.',
  );
});

test('outside demo there is no demo narration or "waarvan snacks/drank" line, and no demo cuts', () => {
  const v = fixtureViews(fixture);
  const m = buildProposal({ now: DEMO_NOW, lang: 'nl', demo: false, budgets: v.budgets, overrides: { discretionaryKeys: new Set(), proposedCents: {} } });
  expect(m.narration).toBeNull();
  expect(m.rows.every((r) => r.sub === undefined)).toBe(true);
});
