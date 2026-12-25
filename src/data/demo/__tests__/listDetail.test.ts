import { demoSuggestions } from '../listDetail';

test('an open or empty list has its suggestions, also in a household (the frames list-detail, -empty, -household and -shared)', () => {
  for (const state of [null, 'empty', 'household', 'shared']) expect([state, demoSuggestions(state).length > 0]).toEqual([state, true]);
  for (const state of ['prices', 'closed']) expect([state, demoSuggestions(state)]).toEqual([state, []]);
});
