import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listWishlist, type WishlistRow } from '@/data/repos/wishlist';
import { trStored } from '@/i18n';
import { inWishes } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { shareView, type Marker } from '@/sharing/markers';
import { markerView, type MarkerView } from '@/sharing/markerView';
import { demoSharedWishlist } from '@/data/demo/shared';
import { FORMATTED } from '@/lib/queryMeta';

/** A wish. What it says of today is the answer of "Can I afford it?" (wishStatus): the screen takes it from the one read the sheet has too, so the two cannot differ. */
export interface WishlistItemModel {
  id: number;
  label: string;
  amountCents: number;
  /** Sheet/WishDecide's props. `yourCents`: your part of a shared thing; `goalId`: the goal of its saving plan. */
  decide: { wishId: number; label: string; amountCents: number; yourCents: number | null; goalId: number | null; categoryKey: string | null; createdAt: string };
  // Sharing: who added or changed the wish; `priv` stays on this phone (the lock chip).
  marker?: MarkerView; priv?: boolean;
}

export interface WishlistModel {
  meta: string;
  items: WishlistItemModel[];
  /** The other members, when wishes are shared with a household: the header says so. */
  sharedWith?: string[];
}

export interface WishlistInput {
  now: Date;
  lang: Lang;
  wishlist: WishlistRow[];
  marks?: Map<number, Marker>;
  others?: string[] | null;
}

export function buildWishlist(i: WishlistInput): WishlistModel {
  const parkedCents = i.wishlist.filter((w) => w.status === 'parked').reduce((a, w) => a + w.amountCents, 0);
  // Bought and dropped wishes are decided: the list and its total are the parked ones (Phase 6b).
  const items: WishlistItemModel[] = i.wishlist.filter((w) => w.status === 'parked').map((w) => {
    return {
      id: w.id,
      label: trStored(w.label, i.lang),
      amountCents: w.amountCents,
      decide: { wishId: w.id, label: w.label, amountCents: w.amountCents, yourCents: w.yourCents, goalId: w.goalId, categoryKey: w.categoryKey, createdAt: w.createdAt },
      ...(markerView(i.marks?.get(w.id), i.now, i.lang) ? { marker: markerView(i.marks?.get(w.id), i.now, i.lang)! } : {}),
      ...(i.marks?.get(w.id)?.private ? { priv: true } : {}),
    };
  });
  return { meta: inWishes(formatCents(parkedCents, { lang: i.lang, whole: true }), i.lang), items, ...(i.others ? { sharedWith: i.others } : {}) };
}

export function useWishlist() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.wishlist, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<WishlistModel> => {
      if (demo && state === 'shared') return demoSharedWishlist(lang);
      const db = getDb();
      const wishlist = await listWishlist(db);
      const { marks, others } = await shareView(db, 'wish', wishlist.filter((w) => w.status === 'parked').map((w) => w.id));
      return buildWishlist({ now, lang, wishlist, marks, others });
    },
  });
}
