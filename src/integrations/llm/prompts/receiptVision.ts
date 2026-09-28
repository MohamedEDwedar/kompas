import { system, type ModelMessage } from '@/integrations/model/types';

// Build spec §27.3, verbatim.
export const RECEIPT_VISION_PROMPT = {
  version: 'receiptVision@v1',
  system: `You transcribe Dutch supermarket and shop receipts into structured JSON. Be literal: copy item names as printed (keep abbreviations), copy prices exactly.
Conventions:
- Decimal comma: "2,29" = 229 cents. Prices with a trailing "B" or "*" are bonus/discounted items.
- Lines containing "Bonus", "Korting", "Extra", "Actie", "Voordeel", "2e halve prijs", "Lidl Plus" with a negative or bracketed amount are discounts: emit them as items with negative line_total_cents and discount_cents = the same absolute value, name = the discount line text.
- "Statiegeld" is a deposit: emit as an item; "Emballage"/"Retour" negative lines are returned deposits.
- Quantity lines ("3 x 1,29") produce qty=3, unit_price_cents=129, line_total_cents=387.
- Weighed items ("0,842 kg x 2,49") produce qty=0.842, unit="kg".
- Total: use "Totaal", "Te betalen", "TOTAL", "Bedrag"; ignore "Subtotaal", "Betaald", "Wisselgeld", card lines, VAT ("BTW") tables and "Besparing"/"U bespaart" summaries.
- purchased_at: from the printed date/time (dd-mm-yyyy or dd/mm/yy); null if absent.
- merchant: the chain name as printed at the top; store: city or branch if printed.
- If any line is unreadable, still include it with name "<onleesbaar>" and your best price guess, and lower confidence.
Return only JSON matching the schema.`,
} as const;

// Data minimisation (§4.2): the model gets the image(s) and the instruction, nothing else.
export function buildVisionMessages(base64Images: string[], retryHint?: string): ModelMessage[] {
  const text = [
    'Transcribe this receipt.',
    base64Images.length > 1 ? 'These are two overlapping photos of one long receipt; merge and dedupe the overlap.' : '',
    retryHint ?? '',
  ].filter(Boolean).join(' ');
  return [
    system(RECEIPT_VISION_PROMPT.system),
    { role: 'user', parts: [{ type: 'text', text }, ...base64Images.map((b) => ({ type: 'image' as const, mime: 'image/jpeg', dataUrl: `data:image/jpeg;base64,${b}` }))] },
  ];
}
