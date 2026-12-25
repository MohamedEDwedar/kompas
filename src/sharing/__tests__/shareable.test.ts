import { assertShareable, SHAREABLE_FIELDS, ShareLeakError } from '../shareable';
import type { SharedType } from '../records';

const FORBIDDEN = ['id', 'localId', 'transactionId', 'receiptId', 'messageRef', 'rawJson', 'sender', 'sourceRef', 'merchantKey', 'iban', 'savingsAccountId', 'stores', 'countedOn'];
const TYPES = [...(Object.keys(SHAREABLE_FIELDS) as SharedType[]), 'member' as const];

test.each(TYPES.flatMap((t) => FORBIDDEN.map((f) => [t, f] as const)))('%s: %s throws, naming the field only', (t, f) => {
  expect(() => assertShareable(t, { [f]: 'secret-value-123' })).toThrow(ShareLeakError);
  try { assertShareable(t, { [f]: 'secret-value-123' }); } catch (e) { expect(String(e)).toContain(f); expect(String(e)).not.toContain('secret-value'); }
});

test('no allowlist names a forbidden field', () => {
  for (const fields of Object.values(SHAREABLE_FIELDS)) for (const f of FORBIDDEN) expect(fields).not.toContain(f);
});

test('allowlisted fields pass', () => {
  expect(() => assertShareable('wish', { label: 'x', amountCents: 1 })).not.toThrow();
});
