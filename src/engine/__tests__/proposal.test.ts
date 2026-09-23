import { propose } from '../proposal';

// prototype/parts/3-scan-plan.html Screen/PlanProposal cuts uit eten, bezorgd and kleding to their
// medians and leaves boodschappen, koffie, vervoer and overig untouched even though koffie's median
// (€ 38) is below its limit (€ 40) — ruling A (task-4-brief.md): the cut set is the rows that carry an
// explicit proposedCents, not every discretionary row whose median is lower. The demo's cut rows use
// proposedCents equal to their medianCents (7000, 4000, 10000); propose() reads proposedCents ??
// medianCents for a row in the cut set. Recorded as a Phase 8 item in docs/DECISIONS.md.
test('proposal cuts eating out, delivery and clothing to their medians and keeps groceries', () => {
  const r = propose([
    { key: 'boodschappen', label: 'Boodschappen', limitCents: 48000, medianCents: 54000, discretionary: false },
    { key: 'uiteten', label: 'Uit eten', limitCents: 9000, medianCents: 7000, discretionary: true, proposedCents: 7000 },
    { key: 'bezorgd', label: 'Bezorgd', limitCents: 6000, medianCents: 4000, discretionary: true, proposedCents: 4000 },
    { key: 'koffie', label: 'Koffie & snacks', limitCents: 4000, medianCents: 3800, discretionary: true },
    { key: 'vervoer', label: 'Vervoer', limitCents: 12000, medianCents: 9500, discretionary: false },
    { key: 'kleding', label: 'Kleding', limitCents: 15000, medianCents: 10000, discretionary: true, proposedCents: 10000 },
    { key: 'overig', label: 'Overig', limitCents: 8000, medianCents: 4000, discretionary: false },
  ]);
  expect(r.rows.map((x) => x.deltaCents)).toEqual([0, -2000, -2000, 0, 0, -5000, 0]);
  expect(r.totalProposed).toBe(93000);
});

test('a cut row with no proposedCents override falls back to its median', () => {
  const r = propose([
    { key: 'uiteten', label: 'Uit eten', limitCents: 9000, medianCents: 7000, discretionary: true, proposedCents: null },
  ]);
  expect(r.rows[0].proposedCents).toBe(7000);
  expect(r.rows[0].deltaCents).toBe(-2000);
});
