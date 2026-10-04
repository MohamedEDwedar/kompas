import type { NormalisedReceipt } from '../../source';
import type { AhMoney, AhReceiptDetail } from './client';

// An AH receipt's products: name, quantity, unit price and line amount — no barcodes (phone spec §9.3), so
// kinds are matched by name downstream. A line with a negative amount (a BONUS discount) lowers the product it
// names, else the one above it; it is never an item of its own.
const cents = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
// AH's schema does not say which fields are lists: a field may come back as one object, a list or null.
const list = <T>(v: T | T[] | null | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : []);
const bare = (name: string) => name.replace(/^BONUS\s+/i, '').trim().toLowerCase();

const letters = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '').replace(/^BONUS/, '').replace(/^AH/, '');
// Length of the longest common substring.
const shared = (a: string, b: string) => {
  let best = 0;
  let row = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const next = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) if (a[i - 1] === b[j - 1]) best = Math.max(best, (next[j] = row[j - 1] + 1));
    row = next;
  }
  return best;
};

type Item = NormalisedReceipt['items'][number];
const mk = (name: string, line: number): Item => ({ name, qty: 1, unit: null, unit_price_cents: null, line_total_cents: line, discount_cents: 0 });

export function normaliseAh(raw: AhReceiptDetail, summary: { externalId: string; purchasedAt: string; totalCents: number | null }): NormalisedReceipt & { externalId: string } {
  const items: Item[] = [];
  const products: Item[] = []; // the product lines only: discounts land on these, not on deposits or stamps
  for (const p of list(raw.products)) {
    const amount = cents(p.amount?.amount);
    if (amount < 0) {
      const target = products.find((i) => i.name.toLowerCase() === bare(p.name)) ?? products[products.length - 1];
      if (target) target.discount_cents += -amount;
      continue;
    }
    const w = p.weight?.amount;
    const unit = String(p.weight?.unit ?? '').toLowerCase();
    const weighed = w != null && Number.isFinite(Number(w)) && Number(w) > 0;
    const qty = weighed ? (unit === 'g' ? Number(w) / 1000 : Number(w)) : Number(p.quantity) || 1;
    const item: Item = { name: p.name, qty, unit: weighed ? 'kg' : null, unit_price_cents: p.price?.amount != null ? cents(p.price.amount) : null, line_total_cents: amount, discount_cents: 0 };
    items.push(item); products.push(item);
    const deposit = cents(p.deposit?.amount);
    if (deposit > 0) items.push(mk('Statiegeld', deposit));
  }
  if (!products.length) throw new Error('ah: no products in the receipt');
  // AH's discount names are till codes ("AHWITTEDRUIV"), not product names: the product sharing the longest run of
  // letters (>= 4) takes the discount when it is the only one with that run; with no such product, or a tie, the discount is a bonus line.
  const discount = (name: string | null | undefined, amount: AhMoney | undefined) => {
    const c = Math.abs(cents(amount?.amount));
    if (!c) return;
    const code = (name ?? '').trim();
    const n = letters(code);
    let hit: Item | undefined;
    let best = 3;
    for (const p of products) {
      const s = shared(n, letters(p.name));
      if (s > best) { best = s; hit = p; } else if (s === best && hit) hit = undefined; // a tie: no unique best product
    }
    if (hit) hit.discount_cents += c;
    else items.push(mk(`Bonus ${code}`.trim(), -c));
  };
  for (const d of list(raw.discounts)) discount(d?.name, d?.amount);
  for (const d of list(raw.discountPersonal)) discount(d?.description, d?.amount);
  const stamps = list(raw.stamps).reduce((a, x) => a + cents(x?.amount?.amount), 0);
  if (stamps > 0) items.push(mk('Koopzegels', stamps));
  const total = summary.totalCents ?? (raw.total?.amount != null ? cents(raw.total.amount) : null);
  return {
    externalId: summary.externalId, merchant: 'Albert Heijn', store: raw.address?.city || null, purchased_at: summary.purchasedAt, currency: 'EUR',
    total_cents: total ?? items.reduce((a, i) => a + i.line_total_cents - i.discount_cents, 0), items, confidence: 1,
  };
}
