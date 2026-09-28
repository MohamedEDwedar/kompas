import fs from 'node:fs';
import path from 'node:path';
import { ReceiptSchema } from '../schema';
import { buildVisionMessages } from '../vision';
import { RECEIPT_VISION_PROMPT } from '@/integrations/llm/prompts/receiptVision';
import { system } from '@/integrations/model/types';

const dir = path.join(process.cwd(), 'tests/fixtures/receipts/01-synthetic');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
jest.mock('expo-file-system', () => ({ File: jest.fn() }));

test('the recorded answer parses; a dd-mm-yyyy date becomes yyyy-mm-dd', () => {
  const r = ReceiptSchema.parse(read('llm-response.json'));
  const expected = read('expected.json');
  expect([r.total_cents, r.items.length, r.purchased_at, r.merchant]).toEqual([expected.total_cents, expected.item_count, expected.purchased_at, expected.merchant]);
});
test('the schema rejects a non-integer total and an out-of-range confidence', () => {
  expect(() => ReceiptSchema.parse({ ...read('llm-response.json'), total_cents: 10.47 })).toThrow();
  expect(() => ReceiptSchema.parse({ ...read('llm-response.json'), confidence: 2 })).toThrow();
});
test('the vision call sends the §27.3 system prompt and the images as data URLs, never other data', () => {
  const msgs = buildVisionMessages(['AAA', 'BBB'], 'fix the total');
  expect(msgs[0]).toEqual(system(RECEIPT_VISION_PROMPT.system));
  const parts = msgs[1].parts;
  expect(parts.filter((p) => p.type === 'image')).toEqual([{ type: 'image', mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA' }, { type: 'image', mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,BBB' }]);
  const text = parts.map((p) => (p.type === 'text' ? p.text : '')).filter(Boolean).join(' ');
  expect(text).toContain('two overlapping photos');
  expect(text).toContain('fix the total');
  expect(RECEIPT_VISION_PROMPT.system).toContain('You transcribe Dutch supermarket and shop receipts into structured JSON.');
});
