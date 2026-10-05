import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(__dirname, '../../..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? (e.name === '__tests__' || e.name === 'migrations' ? [] : files(p)) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
});

// Clarity C1 decision 4: no placeholder transaction, no pending purchase, no order-match or stale pass, no payment-method or pay-later question.
test('the machinery for pending own orders is gone', () => {
  const banned = /\b(pendingPurchaseCents|pendingPurchasesCents|settlePurchaseOffBank|dismissPurchase|removePlaceholder|flagStalePurchases|rematchPurchases|insertPurchase|raisePaymentMethodQuestion|answerPaymentMethodQuestion|raisePayLaterQuestion|ORDER_MATCH_TASK|purchase_pending_stale)\b/;
  const offenders = files(SRC).filter((f) => banned.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SRC, f).split(path.sep).join('/'));
  // The alert kind names stay readable in AlertKind and the copy for rows stored before C1.
  expect(offenders.filter((f) => !['services/alerts/types.ts', 'services/alerts/copy.ts', 'services/alerts/rules.ts'].includes(f))).toEqual([]);
});
