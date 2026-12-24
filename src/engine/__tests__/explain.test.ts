import { sumOfLines, visibleParts, type ExplainLine } from '../explain';

const line = (o: Partial<ExplainLine> & Pick<ExplainLine, 'id' | 'cents' | 'sign'>): ExplainLine => ({ label: o.id, ...o });

test('plus lines add, minus lines subtract, plain lines are not summed', () => {
  expect(sumOfLines([line({ id: 'in', cents: 300000, sign: '+' }), line({ id: 'fixed', cents: 100000, sign: '−' }), line({ id: 'saved', cents: 20000, sign: '' })])).toBe(200000);
});

test('a line shows its first four parts and says how many more', () => {
  const parts = [1, 2, 3, 4, 5, 6].map((n) => ({ label: `p${n}`, cents: n }));
  expect(visibleParts(line({ id: 'x', cents: 21, sign: '−', parts }))).toEqual({ shown: parts.slice(0, 4), more: 2 });
  expect(visibleParts(line({ id: 'y', cents: 1, sign: '+' }))).toEqual({ shown: [], more: 0 });
});
