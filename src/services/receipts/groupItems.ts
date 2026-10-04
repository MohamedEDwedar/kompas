import type { ReceiptDetail } from '@/data/repos/receipts';

export interface ItemGroup { key: string; ids: number[]; name: string; count: number; priceCents: number; discountCents: number; qty: number; kind: string | null; discount: boolean; item: ReceiptDetail['items'][number] }

// Shops repair Part 4: identical lines (same printed name, same unit price and qty, same discount, not a discount line), consecutive or not,
// are one row with a count; a discount line stays its own row, right where it was printed. A line that is
// immediately followed by a discount never merges into an earlier row: it starts its own row so the discount stays
// directly under the line it lowers.
export function groupItems(items: ReceiptDetail['items']): ItemGroup[] {
  const out: ItemGroup[] = [];
  const byKey = new Map<string, ItemGroup>();
  items.forEach((i, n) => {
    const key = i.discount ? `d${i.id}` : `${i.name}\u0000${i.priceCents}\u0000${i.qty}\u0000${i.discountCents}`;
    const lowered = items[n + 1]?.discount === true;
    const g = lowered ? undefined : byKey.get(key);
    if (g && !i.discount) { g.ids.push(i.id); g.count++; g.priceCents += i.priceCents; g.discountCents += i.discountCents; return; }
    const g2: ItemGroup = { key: String(i.id), ids: [i.id], name: i.name, count: 1, priceCents: i.priceCents, discountCents: i.discountCents, qty: i.qty, kind: i.kind, discount: i.discount, item: i };
    if (!lowered) byKey.set(key, g2);
    out.push(g2);
  });
  return out;
}
