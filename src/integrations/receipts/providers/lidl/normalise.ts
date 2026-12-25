import type { NormalisedReceipt } from '../../source';
import { parseEuro, type LidlTicket } from './client';

// A Lidl Plus receipt is the till print as HTML (ticketType "HTML"). One printed line is one id
// (purchase_list_line_N) split over SEVERAL leaf spans (name, padding, price, tax letter), all sharing the article's
// data-art-* attributes; so the spans are grouped by id and each line read once: an article (data-art-description,
// printed price last, "2 x 1,79 3,58" for a multi-buy), a weighed continuation ("1,542 kg x 1,39 EUR/kg", same
// art-id, belongs to the article above), or a discount (class "discount", or no article data and a negative amount
// at the end: "Lidl Plus korting -1,00", "In prijs verlaagd -0,06", "[X] Emballage -0,70") that lowers the article above.
// ponytail: regex over leaf spans (no DOM on the device); replace with a parser if Lidl changes the markup twice.
const LEAF = /<span([^>]*)>([^<]*)<\/span>/g;
const ATTR = /([\w-]+)="([^"]*)"/g;
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', pound: '£' };
const decode = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));
const AMOUNT = /-?\d{1,3}(?:\.\d{3})+,\d{2}|-?\d+[.,]\d{2}/g; // "1.299,00" whole, not its last "9,00"
const WEIGHED = /([\d.,]+)\s*kg\s*x\s*([\d.,]+)/i;
const lastAmount = (t: string) => t.match(AMOUNT)?.pop();

const known = (cents: number): number | null => (Number.isNaN(cents) ? null : cents); // a unit price that cannot be read is left out

type Item = NormalisedReceipt['items'][number];
type Line = { attrs: Record<string, string>; discount: boolean; text: string };

/** The printed lines of the purchase list, in order, each with its spans' text joined. */
function printedLines(html: string): Line[] {
  const list = html.split('class="purchase_list"')[1]?.split('purchase_summary')[0] ?? '';
  const lines = new Map<string, Line>();
  for (const m of list.matchAll(LEAF)) {
    const attrs = Object.fromEntries([...m[1].matchAll(ATTR)].map((x) => [x[1], x[2]]));
    if (!attrs.id) continue;
    const l = lines.get(attrs.id) ?? { attrs: {}, discount: false, text: '' };
    if (attrs['data-art-description'] && !l.attrs['data-art-description']) l.attrs = attrs;
    l.discount ||= /discount/.test(attrs.class ?? '');
    l.text += decode(m[2]);
    lines.set(attrs.id, l);
  }
  return [...lines.values()];
}

/** Non-food articles print their article number after the name ("Kinder jurk-0521900"); it means nothing to the owner.
 *  Stripped only when it is the line's own article id: a name that really ends in some other number keeps it. */
export const articleName = (name: string, artId?: string) => (artId && name.endsWith(`-${artId}`) ? name.slice(0, -artId.length - 1).trimEnd() : name);

export function normaliseLidl(raw: LidlTicket): NormalisedReceipt & { externalId: string } {
  const items: Item[] = [];
  let artId = '';
  for (const { attrs: a, discount, text } of printedLines(raw.htmlPrintedReceipt ?? '')) {
    const printed = lastAmount(text);
    const w = a['data-art-id'] === artId && items.length ? WEIGHED.exec(text) : null;
    if (w) {
      // Weighed: the article above carries the weight and the per-kg price; its printed price stays the line total.
      Object.assign(items[items.length - 1], { qty: Number(w[1].replace(',', '.')), unit: 'kg', unit_price_cents: known(parseEuro(w[2])) });
    } else if (a['data-art-description'] && !discount) {
      artId = a['data-art-id'] ?? '';
      const qty = a['data-art-quantity'] ? Number(a['data-art-quantity'].replace(',', '.')) : 1;
      const unit = parseEuro(a['data-unit-price'] || '0');
      const line = printed ? parseEuro(printed) : known(Math.round(qty * unit)) ?? 0; // 0: the receipt then does not add up, and says so
      items.push({ name: articleName(decode(a['data-art-description']).trim(), a['data-art-id']), qty, unit: null, unit_price_cents: a['data-art-quantity'] ? known(unit) : null, line_total_cents: line, discount_cents: 0 });
    } else if (printed && printed.startsWith('-') && !discount && /emballage|retour|statiegeld/i.test(text)) {
      // A returned deposit is its own negative item (as in classify.ts 'Statiegeld & korting'), not a discount.
      const name = text.replace(printed, '').replace(/\[\w\]/, '').trim();
      items.push({ name, qty: 1, unit: null, unit_price_cents: null, line_total_cents: parseEuro(printed), discount_cents: 0 });
    } else if (printed && printed.startsWith('-') && items.length) {
      items[items.length - 1].discount_cents += -parseEuro(printed);
    }
  }
  if (!items.length) throw new Error('lidl: no articles in the receipt');
  return {
    externalId: raw.id, merchant: 'Lidl', store: raw.store?.locality || raw.store?.name || null, purchased_at: raw.date.slice(0, 10),
    currency: 'EUR', total_cents: parseEuro(raw.totalAmount), items, confidence: 1,
  };
}
