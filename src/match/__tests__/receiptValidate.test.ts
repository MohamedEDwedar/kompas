import { validateReceipt, itemSum } from '../receiptValidate';
import type { ParsedReceipt } from '@/integrations/receipts/schema';

const now = new Date('2026-09-13T12:00:00+02:00');
const line = (name: string, cents: number) => ({ name, qty: 1, unit: null, unit_price_cents: cents, line_total_cents: cents, discount_cents: 0 });
const base: ParsedReceipt = {
  merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-09-12', currency: 'EUR', total_cents: 3418, confidence: 0.9,
  items: [line('Halfvolle melk 2L', 229), line('Chips paprika', 149), line('Kipfilet 600g', 699), line('Wasmiddel', 799), line('Kaas jong belegen', 527), line('Pizza salami', 349), line('Brood volkoren', 219), line('Cola zero 1,5L', 189), line('Bananen 1kg', 179), line('Chocolade reep', 129), { name: 'Bonus korting', qty: 1, unit: null, unit_price_cents: null, line_total_cents: -50, discount_cents: 50 }],
};

test('sum within 5 cents → parsed', () => {
  expect(itemSum(base.items)).toBe(3418);
  expect(validateReceipt(base, now, 1)).toEqual({ status: 'parsed' });
  expect(validateReceipt({ ...base, total_cents: 3422 }, now, 1)).toEqual({ status: 'parsed' });
});
test('off by exactly one line → that line needs review', () => {
  expect(validateReceipt({ ...base, total_cents: 3418 - 699 }, now, 1)).toEqual({ status: 'needs_review', reason: 'one_line_off', lineIndex: 2, diffCents: 699 });
});
test('other mismatch → retry once with a hint, then needs_review; the price is never adjusted', () => {
  const r = { ...base, total_cents: 3000 };
  expect(validateReceipt(r, now, 1)).toEqual({ status: 'retry', hint: 'The items you returned sum to 34,18 but the total is 30,00; re-read the receipt and fix' });
  expect(validateReceipt(r, now, 2)).toEqual({ status: 'needs_review', reason: 'sum_mismatch', diffCents: 418 });
  expect(r.items[2].line_total_cents).toBe(699);
});
test('future or ancient dates need review; no date is allowed', () => {
  expect(validateReceipt({ ...base, purchased_at: '2027-01-01' }, now, 1)).toEqual({ status: 'needs_review', reason: 'date_invalid', diffCents: 0 });
  expect(validateReceipt({ ...base, purchased_at: '2024-01-01' }, now, 1).status).toBe('needs_review');
  expect(validateReceipt({ ...base, purchased_at: null }, now, 1)).toEqual({ status: 'parsed' });
});
test('no items → needs review', () => {
  expect(validateReceipt({ ...base, items: [] }, now, 1)).toEqual({ status: 'needs_review', reason: 'no_items', diffCents: 3418 });
});
