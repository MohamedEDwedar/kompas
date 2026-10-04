import type { StoreLine } from '@/services/shopping/prices';
import { priceFor } from '@/engine/offers';
import type { Lang } from '@/state/session';
import { relativeDay, amsterdamDay, formatTime } from './dates';
import { formatCents } from './money';
import { tr } from '@/i18n';
import { offerParts } from './offerText';
import type { SubPart } from '@/components/ListItemRow';

// The words of a price line, made once per data change: the offer chip, the agreement chip, the sources' icons, a day.
export type Chip = Extract<SubPart, { chip: string }>;

/** The offer on a line's counted quote: a brand chip when it cuts the price, "2nd half price: buy 2" when the quantity is short. */
export function offerChip(line: StoreLine, qty: number, shoppingDay: string, lang: Lang): Chip | null {
  const o = line.chosen.offer;
  if (!o) return null;
  const priced = priceFor(line.chosen, qty, shoppingDay);
  if (!priced.offerApplied) return o.kind === 'nth_half' && priced.offerIgnored === 'qty' ? { chip: tr('2nd half price: buy 2', lang), tone: 'plain' } : null;
  const label = o.kind === 'percent' ? tr(`${o.percent} % off`, lang)
    : o.kind === 'x_for_y' ? tr(`${o.x} for ${formatCents(o.yCents ?? 0, { lang, whole: (o.yCents ?? 0) % 100 === 0 })}`, lang)
    : o.kind === 'nth_half' ? tr('2nd half price', lang) : offerParts(o, lang)[0];
  return { chip: o.coupon ? `${label} · ${tr('Lidl Plus coupon', lang)}` : label, icon: 'tag', tone: 'brand' };
}

/** A Lidl Plus coupon that still has to be activated in the Lidl Plus app (the price sheet says so under the line). */
export const couponHint = (line: StoreLine, lang: Lang): Chip | null =>
  line.chosen.offer?.coupon && !line.chosen.offer.coupon.activated ? { chip: tr('Activate it in the Lidl Plus app', lang), tone: 'plain' } : null;

export const agreementChip = (state: StoreLine['state'], lang: Lang): Chip | null =>
  state === 'confirmed' ? { chip: tr('confirmed', lang), icon: 'check', tone: 'brand' } : state === 'differs' ? { chip: tr('prices differ', lang), tone: 'review' } : null;

/** The distinct sources behind a line, the store app first. */
export function sourceIcons(line: StoreLine, lang: Lang): Extract<SubPart, { sources: unknown }> {
  const kinds = (['app', 'file'] as const).filter((k) => line.quotes.some((q) => q.kind === k));
  return { sources: kinds.map((kind) => ({ kind, label: tr(kind === 'app' ? 'Store app' : 'Price file', lang) })) };
}

/** "today 11:42" / "yesterday 18:20" / "12 Sep 09:15": the day and time of a fetch, as the banner and the footnote say it. */
export function whenLabel(iso: string, now: Date, lang: Lang): string {
  const today = amsterdamDay(now);
  return tr(`${relativeDay(amsterdamDay(new Date(iso)), now, 'en', today)} ${formatTime(iso, 'en')}`, lang);
}
