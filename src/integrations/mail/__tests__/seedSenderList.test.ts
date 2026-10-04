import { seedSenderList } from '../senders';

// The seed order is the order the owner sees the senders (by row id): pinned in full, before and after the pay-later rows left the file.
test('the merged seed senders keep the old order and entries', () => {
  expect(seedSenderList().map((s) => [s.addressPattern, s.displayName, s.kindHint])).toMatchSnapshot();
});

test('config/mail.json holds no pay-later sender rows (the pay-later registry supplies them in place)', () => {
  const rows = (require('../../../../config/mail.json').seedSenders as { addressPattern?: string }[]).map((s) => s.addressPattern);
  expect(rows).not.toEqual(expect.arrayContaining(['*@klarna.com']));
  expect(rows).not.toEqual(expect.arrayContaining(['*@riverty.com']));
  expect(rows).not.toEqual(expect.arrayContaining(['*@in3.nl']));
});
