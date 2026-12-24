import { readFileSync } from 'fs';
import { join } from 'path';
import type { NormalisedReceipt } from '@/integrations/receipts/source';
import { normaliseAh } from '@/integrations/receipts/providers/ah/normalise';
import { parseJumboTill } from '@/integrations/receipts/providers/jumbo/till';
import { normaliseLidl } from '@/integrations/receipts/providers/lidl/normalise';
import { parseEuro } from '@/integrations/receipts/providers/lidl/client';
import { checkKindOf, paidCents, sumNote } from '../receiptValidate';

jest.mock('expo-crypto', () => ({}));

test.each([
  // what the line is, its total, its discount, on a store receipt, on a photo / mail / typed one
  ['a discount on a returned deposit line (Jumbo, Lidl)', -100, 40, -140, -100],
  ['a discount line that repeats its own amount', -50, 50, -50, -50],
  ['a photo product with a discount (its total was accepted as it is)', 300, 50, 250, 300],
  ['a plain line', 300, 0, 300, 300],
  ['a plain negative line (a bonus line, a returned deposit)', -25, 0, -25, -25],
  ['a discounted line', 300, 50, 250, 300],
  ['a fully discounted line', 200, 200, 0, 200],
])('%s', (_, line, discount, store, photo) => {
  expect(paidCents('store', line, discount)).toBe(store);
  expect(paidCents('photo', line, discount)).toBe(photo);
});

test('the kind follows the source, as the receipt check does', () => {
  expect(['ah', 'lidl', 'jumbo', 'photo', 'mail', 'unknown'].map(checkKindOf)).toEqual(['store', 'store', 'store', 'photo', 'photo', 'photo']);
});

const root = join(__dirname, '../../../tests/fixtures');
const json = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const ah = (p: string) => { const raw = json(p).data?.posReceiptDetails ?? json(p); return normaliseAh(raw, { externalId: p, purchasedAt: '2026-09-10', totalCents: null }); };
const lidlPrint = (n: string) => {
  const html = readFileSync(join(root, `lidl/${n}.html`), 'utf8');
  const total = /Totaal\s+(\d+,\d{2})/.exec(html.replace(/<[^>]*>/g, ''))![1];
  return normaliseLidl({ id: n, date: '2026-09-10', totalAmount: total, htmlPrintedReceipt: html } as never);
};
const jumbo = () => parseJumboTill(readFileSync(join(root, 'jumbo/receipt-4003.txt'), 'utf8').split(/\r?\n/)) as unknown as NormalisedReceipt;

test.each<[string, () => Pick<NormalisedReceipt, 'items' | 'total_cents'>]>([
  ['stores/ah', () => ah('stores/ah/receipt-detail.json')],
  ['ah-25', () => ah('ah/ah-25.json')],
  ['ah-45', () => ah('ah/ah-45.json')],
  ['stores/lidl', () => normaliseLidl(json('stores/lidl/receipt-detail.json'))],
  ['lidl-4993', () => lidlPrint('lidl-4993')],
  ['lidl-5095', () => lidlPrint('lidl-5095')],
  ['lidl-8683', () => lidlPrint('lidl-8683')],
  ['lidl-9653', () => lidlPrint('lidl-9653')],
  ['jumbo 4003', jumbo],
])('%s: the paid lines sum to the receipt total', (_, read) => {
  const r = read();
  expect(sumNote('store', r)).toBeNull();
  expect(r.items.reduce((a, i) => a + paidCents('store', i.line_total_cents, i.discount_cents), 0)).toBe(r.total_cents);
});
