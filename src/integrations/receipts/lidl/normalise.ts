import type { NormalisedReceipt } from '../source';
import { parseEuro, type LidlTicket } from './client';

// A Lidl Plus receipt is the till print as HTML (ticketType "HTML"). Each article is a leaf <span
// class="article"> whose data-* attributes carry description, unit price and quantity; a weighed article repeats
// its span for the "kg ×" line; a discount is a bold label followed by a bold negative amount under the
// article it lowers. Layout per ilidl 0.2.0 parser.py and its recorded receipt.
// ponytail: regex over leaf spans (no DOM on the device); replace with a parser if Lidl changes the markup twice.
const LEAF = /<span([^>]*)>([^<]*)<\/span>/g;
const ATTR = /([\w-]+)="([^"]*)"/g;
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', pound: '£' };
const decode = (s: string) => s.replace(/&(#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCharCode(Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));
const SIGNED = /^-\s?\d+[.,]\d{2}$/;

type Item = NormalisedReceipt['items'][number];

export function normaliseLidl(raw: LidlTicket): NormalisedReceipt & { externalId: string } {
  const items: Item[] = [];
  let prev: Record<string, string> | null = null;
  let discountLabel = false;
  for (const m of (raw.htmlPrintedReceipt ?? '').matchAll(LEAF)) {
    const a = Object.fromEntries([...m[1].matchAll(ATTR)].map((x) => [x[1], x[2]]));
    const text = decode(m[2]).trim();
    if (/\barticle\b/.test(a.class ?? '') && a['data-art-description']) {
      // The weighed article's "1,234 kg × 1,49" line repeats the article's span: not a second article.
      const repeat = prev && a['data-art-quantity'] && prev['data-art-id'] === a['data-art-id'] && prev['data-art-description'] === a['data-art-description'] && prev['data-art-quantity'] === a['data-art-quantity'];
      prev = a;
      discountLabel = false;
      if (repeat) continue;
      const unit = parseEuro(a['data-unit-price'] ?? '0');
      const qty = a['data-art-quantity'] ? Number(a['data-art-quantity'].replace(',', '.')) : 1;
      const weighed = !Number.isInteger(qty);
      items.push({
        name: decode(a['data-art-description']), qty, unit: weighed ? 'kg' : null,
        unit_price_cents: a['data-art-quantity'] ? unit : null, line_total_cents: a['data-art-quantity'] ? Math.round(qty * unit) : unit, discount_cents: 0,
      });
    } else if (/\bcss_bold\b/.test(a.class ?? '') && text) {
      if (SIGNED.test(text)) {
        if (discountLabel && items.length) items[items.length - 1].discount_cents += -parseEuro(text);
        discountLabel = false;
      } else discountLabel = !/^(TOTAAL|TOTAL|TE BETALEN)$/i.test(text) && !/^\d/.test(text);
    }
  }
  if (!items.length) throw new Error('lidl: no articles in the receipt');
  return {
    externalId: raw.id, merchant: 'Lidl', store: raw.store?.locality || raw.store?.name || null, purchased_at: raw.date.slice(0, 10),
    currency: 'EUR', total_cents: parseEuro(raw.totalAmount), items, confidence: 1,
  };
}
