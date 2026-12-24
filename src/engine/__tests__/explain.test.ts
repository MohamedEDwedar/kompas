import { visibleParts, type ExplainLine } from '../explain';

const line = (o: Partial<ExplainLine> & Pick<ExplainLine, 'id' | 'cents' | 'sign'>): ExplainLine => ({ label: o.id, ...o });

test('a line shows its first four parts and says how many more', () => {
  const parts = [1, 2, 3, 4, 5, 6].map((n) => ({ label: `p${n}`, cents: n }));
  expect(visibleParts(line({ id: 'x', cents: 21, sign: '−', parts }))).toEqual({ shown: parts.slice(0, 4), more: 2 });
  expect(visibleParts(line({ id: 'y', cents: 1, sign: '+' }))).toEqual({ shown: [], more: 0 });
});
