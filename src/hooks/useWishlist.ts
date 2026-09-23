import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listWishlist, type WishlistRow } from '@/data/repos/wishlist';
import { t, tr } from '@/i18n';
import { decideInDays, parkedAmount } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { daysBetween, toIso } from '@/lib/dateMath';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

export interface WishlistItemModel {
  id: number;
  label: string;
  amountCents: number;
  status: { text: string; tone: 'tight' | 'ink-2' };
}

export interface WishlistModel {
  meta: string;
  items: WishlistItemModel[];
}

export interface WishlistInput {
  now: Date;
  lang: Lang;
  wishlist: WishlistRow[];
}

export function buildWishlist(i: WishlistInput): WishlistModel {
  const parkedCents = i.wishlist.filter((w) => w.status === 'parked').reduce((a, w) => a + w.amountCents, 0);
  const items: WishlistItemModel[] = i.wishlist.map((w) => {
    const daysLeft = daysBetween(toIso(i.now), w.decideAfter);
    const decideNow = daysLeft <= 0;
    return {
      id: w.id,
      label: tr(w.label, i.lang),
      amountCents: w.amountCents,
      status: decideNow ? { text: t('beslis-nu', i.lang), tone: 'tight' } : { text: decideInDays(daysLeft, true, i.lang), tone: 'ink-2' },
    };
  });
  return { meta: parkedAmount(formatCents(parkedCents, { whole: true }), i.lang), items };
}

export function useWishlist() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['wishlist', demo, state, lang],
    queryFn: async (): Promise<WishlistModel> => {
      const wishlist = await listWishlist(getDb());
      return buildWishlist({ now, lang, wishlist });
    },
  });
}
