import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Clarity C1 decision 4: the transaction list holds bank rows only. There is no pending-purchase row, variant or route.
test('no pending-purchase machinery is left in the transaction screens, hooks and routes', () => {
  const files = ['src/hooks/useTransactions.ts', 'src/hooks/useTransaction.ts', 'src/screens/TransactionDetail.tsx', 'src/screens/Transactions.tsx', 'src/components/TransactionRow.tsx'];
  for (const f of files) expect(read(f)).not.toMatch(/isPendingPurchase|PendingContext|klarnaPlan|klarnaInstalments|klarnaPerInstalment|klarnaNextDate|payLaterText|kind === 'purchase'|\/purchases\//);
  expect(fs.existsSync(path.join(ROOT, 'app/(tabs)/purchases/[id].tsx'))).toBe(false);
  expect(read('src/components/TabBar.tsx')).not.toContain('purchases/[id]');
  expect(read('src/hooks/usePlanWrites.ts')).not.toMatch(/useSettlePurchase|useDismissPurchase/);
});
