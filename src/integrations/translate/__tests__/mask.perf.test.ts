import { timeBest } from '@/test-utils/perfClock';
import { prepare } from '../mask';

// A received text can be built to make a pattern slow. What is checked is how the time grows, not how long it takes: four
// times the text may cost eight times as long at most. A pattern that starts again at every hyphen (START instead of
// START_WORD in mask.ts) goes far past that on the first three.
const cost = async (piece: string, chars: number) => {
  const raw = piece.repeat(Math.ceil(chars / piece.length));
  return (await timeBest(() => { for (let i = 0; i < 10; i++) for (const kind of ['tx_text', 'order_line'] as const) prepare(kind, raw, ['Lisa Jansen']); })).cost;
};
test.each([['a-'], ["'-"], ["o'"], ['a'], ['A'], ['1'], ['a@'], ['a.'], ['A. '], ['de '], ['Aa '], ['1 '], ['klant'], ['naam '], ['mevr '], ['van '], ['j van de '], ['t.n.v. '], ['code '], ['Jansen, '], ['AB/'], ['x 12 '], ['Lisa '], ['Mok Lisa '], ['Lisa en '], ['maat: '], ['oma '], ['tandarts kosten '], ['J. ']])('%s repeated: the time grows with the text, not with its square', async (piece) => {
  await cost(piece, 500); // the first runs also compile the patterns
  expect((await cost(piece, 2000)) / (await cost(piece, 500))).toBeLessThan(8);
});
