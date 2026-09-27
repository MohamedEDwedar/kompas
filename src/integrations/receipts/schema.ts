import { z } from 'zod';

// The vision answer (build spec §27.3). A dd-mm-yyyy or dd/mm/yy date is turned into yyyy-mm-dd.
function isoDate(s: string | null): string | null {
  if (s == null) return null;
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

const Item = z.object({
  name: z.string(),
  qty: z.number(),
  unit: z.enum(['kg', 'l', 'pc']).nullable().optional(),
  unit_price_cents: z.number().int().nullable(),
  line_total_cents: z.number().int(),
  discount_cents: z.number().int().default(0),
});

export const ReceiptSchema = z.object({
  merchant: z.string(),
  store: z.string().nullable(),
  purchased_at: z.string().nullable().transform(isoDate),
  currency: z.string().default('EUR'),
  total_cents: z.number().int(),
  items: z.array(Item).max(200),
  confidence: z.number().min(0).max(1),
});
export type ParsedReceipt = z.output<typeof ReceiptSchema>;
