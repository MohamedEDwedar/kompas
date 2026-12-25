import { useQuery } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { getReceipt, type ReceiptDetail } from '@/data/repos/receipts';
import { productName } from '@/i18n/itemName';
import { lineItem } from '@/services/translate/lineText';
import { readShown, type ReadItem, type ShownText } from '@/services/translate/read';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface ReceiptModel extends ReceiptDetail {
  /** By item id: a line without a product's name in the language of the app, with what was printed. */
  shown?: Record<number, ShownText>;
  /** What can still be translated: for the page that shows the lines (useTranslateMissing). */
  missing?: ReadItem[];
  /** The owner wants every text as received: the lines read as they were printed. */
  asReceived?: boolean;
}
export async function loadReceiptDetail(db: Db, id: number, lang: Lang): Promise<ReceiptModel | null> {
  const r = await getReceipt(db, id);
  if (!r) return null;
  const lines = r.items.filter((i) => !i.discount && !productName(i, lang));
  return { ...r, ...await readShown(db, lines.map((i) => ({ key: i.id, raw: i.name, item: lineItem({ raw: i.name, source: r.source, productId: i.productId, totalCents: i.priceCents, typed: !!r.typed }) })), lang) };
}

// id is nullable so a caller that doesn't yet know a transaction's receiptId (or has none) can pass
// it straight through without an extra conditional — the query simply doesn't run until it has one.
export function useReceipt(id: number | null | undefined) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.receipt, demo, state, lang, id], meta: FORMATTED,
    queryFn: () => loadReceiptDetail(getDb(), id as number, lang),
    enabled: id != null,
  });
}
