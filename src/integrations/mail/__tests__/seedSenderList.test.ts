import { seedSenderList } from '../senders';

test('the merged seed senders keep the old file order and entries', () => {
  const l = seedSenderList();
  const i = l.findIndex((s) => s.addressPattern === '*@klarna.com');
  expect(l.slice(i - 1, i + 4).map((s) => [s.addressPattern, s.displayName, s.kindHint])).toEqual([
    ['*@amazon.nl', 'Amazon', 'purchase'], ['*@klarna.com', 'Klarna', 'bnpl'], ['*@riverty.com', 'Riverty', 'bnpl'], ['*@in3.nl', 'in3', 'bnpl'], ['no-reply@thuisbezorgd.nl', expect.any(String), expect.any(String)],
  ]);
  expect(l).toHaveLength(require('../../../../config/mail.json').seedSenders.length);
});
