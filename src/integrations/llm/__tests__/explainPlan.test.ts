import { makeTestDb } from '@/data/__tests__/testDb';
import { explainPlan, proposalTemplate } from '../explainPlan';
import type { PlanProposal } from '@/engine/plan';
import { arText } from '@/test-utils/arabic';
import type { ModelMessage } from '@/integrations/model';

// Phase 8 Task 8 (§11.7 "the LLM turns the explanation into prose", §27.7 number check).
const explanation: PlanProposal['explanation'] = { gapCents: 4600, keptAtMedian: ['boodschappen'], cut: [{ key: 'uiteten', deltaCents: -1400 }, { key: 'kleding', deltaCents: -1600 }], remainingGapCents: 0, bufferOnTrack: true };
const labels = { boodschappen: 'Boodschappen', uiteten: 'Uit eten', kleding: 'Kleding' };
const { db } = makeTestDb();

test('prose whose amounts all come from the input is used, with the proposal as JSON in the request', async () => {
  const seen: unknown[] = [];
  const llm = async (msgs: ModelMessage[]) => { seen.push(msgs); return 'Je medianen liggen € 46 boven je ruimte. Uit eten gaat € 14 omlaag en kleding € 16.'; };
  expect(await explainPlan(db, explanation, labels, 'nl', llm)).toBe('Je medianen liggen € 46 boven je ruimte. Uit eten gaat € 14 omlaag en kleding € 16.');
  expect(JSON.stringify(seen)).toContain('Use only the numbers in the input');
  expect(JSON.stringify(seen)).toContain('Uit eten');
});

test('an amount the input does not carry, or a failing model, falls back to the template', async () => {
  expect(await explainPlan(db, explanation, labels, 'nl', async () => 'Je bespaart € 999.')).toBe(proposalTemplate(explanation, 'nl'));
  expect(await explainPlan(db, explanation, labels, 'en', async () => { throw new Error('not-configured'); })).toBe(proposalTemplate(explanation, 'en'));
});

test('the template in three languages', () => {
  expect(proposalTemplate(explanation, 'nl')).toBe('Je medianen liggen € 46 boven wat er na vaste lasten, jaarlijkse vaste lasten en sparen overblijft. Dit voorstel verlaagt 2 categorieën met samen € 30.');
  expect(proposalTemplate(explanation, 'en')).toBe('Your medians are €46 above what is left after fixed costs, yearly fixed costs and savings. This proposal lowers 2 categories by €30 in total.');
  expect(proposalTemplate({ ...explanation, cut: [explanation.cut[0]], remainingGapCents: 3200, bufferOnTrack: false }, 'ar')).toBe(arText('متوسطاتك أعلى بـ ⁦٤٦ يورو⁩ مما يتبقى بعد التكاليف الثابتة والتكاليف الثابتة السنوية والادخار. يخفّض هذا المقترح فئة واحدة بمقدار ⁦١٤ يورو⁩. يبقى عجز قدره ⁦٣٢ يورو⁩؛ انظر أيضًا إلى تكاليفك الثابتة.'));
  expect(proposalTemplate({ gapCents: -500, keptAtMedian: [], cut: [], remainingGapCents: 0, bufferOnTrack: true }, 'nl')).toBe('Je medianen passen binnen wat er na vaste lasten, jaarlijkse vaste lasten en sparen overblijft. Je budgetten volgen dan je medianen.');
});
