import type { PriceKind, Quote } from '@/engine/priceTypes';
import type { StoreLine } from './prices';
import { priceFor } from '@/engine/offers';
import type { Lang } from '@/state/session';
import { addDays } from '@/lib/dateMath';
import { relativeDay, amsterdamDay, formatTime } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { couponWords } from '@/integrations/prices';
import { tr } from '@/i18n';
import { dayLabel } from '@/lib/listText';
import { offerParts } from '@/lib/offerText';
import type { SubPart } from '@/components/ListItemRow';
import type { IconName } from '@/components/icons.gen';

// The words of a price line, made once per data change: the offer chip, the agreement chip, the sources' icons, a day.
export type Chip = Extract<SubPart, { chip: string }>;

/** The offer on a line's counted quote: a brand chip when it cuts the price, "2nd half price: buy 2" when the quantity is short. */
export function offerChip(line: StoreLine, qty: number, shoppingDay: string, lang: Lang, unit?: Quote['unit']): Chip | null {
  const o = line.chosen.offer;
  if (!o) return null;
  const priced = line.packs != null ? priceFor(line.chosen, line.packs, shoppingDay) : priceFor(line.chosen, qty, shoppingDay, unit);
  if (!priced.offerApplied) return o.kind === 'nth_half' && priced.offerIgnored === 'qty' ? { chip: tr('2nd half price: buy 2', lang), tone: 'plain' } : null;
  const label = o.kind === 'percent' ? tr(`${o.percent} % off`, lang)
    : o.kind === 'x_for_y' ? tr(`${o.x} for ${formatCents(o.yCents ?? 0, { lang, whole: (o.yCents ?? 0) % 100 === 0 })}`, lang)
    : o.kind === 'nth_half' ? tr('2nd half price', lang) : offerParts(o, lang)[0];
  const coupon = o.coupon && couponWords(o.coupon.source);
  return { chip: coupon ? `${label} · ${tr(coupon.label, lang)}` : label, icon: 'tag', tone: 'brand' };
}

/** A coupon that still has to be activated in its store's app (the price sheet says so under the line). */
export function couponHint(line: StoreLine, lang: Lang): Chip | null {
  const c = line.chosen.offer?.coupon;
  const w = c && !c.activated ? couponWords(c.source) : null;
  return w ? { chip: tr(w.activate, lang), tone: 'plain' } : null;
}

export const agreementChip = (state: StoreLine['state'], lang: Lang): Chip | null =>
  state === 'confirmed' ? { chip: tr('confirmed', lang), icon: 'check', tone: 'brand' } : state === 'differs' ? { chip: tr('prices differ', lang), tone: 'review' } : null;

/** What a price comes from, the one icon and the one name of it wherever a source is drawn. */
export const SOURCE: Record<PriceKind, { icon: IconName; label: string }> = {
  app: { icon: 'store', label: 'Shop app' }, file: { icon: 'file', label: 'Price file' }, receipt: { icon: 'receipt', label: 'Your receipts' },
};
export const priceSourceName = (kind: PriceKind, lang: Lang): string => tr(SOURCE[kind].label, lang);

/** The distinct sources behind a line, the store app first. */
export function sourceIcons(line: StoreLine, lang: Lang): Extract<SubPart, { sources: unknown }> {
  const kinds = (['app', 'file', 'receipt'] as const).filter((k) => line.quotes.some((q) => q.kind === k));
  return { sources: kinds.map((kind) => ({ kind, label: priceSourceName(kind, lang) })) };
}

/** The day of a line's price, when it is not one of now: a receipt's always, the price file's when it is before yesterday (it is made once
 * a day). Empty for a shop's app. */
export function priceDay(line: StoreLine, now: Date, lang: Lang): string[] {
  const day = amsterdamDay(new Date(line.chosen.fetchedAt));
  return line.chosen.kind === 'receipt' || (line.chosen.kind === 'file' && day < addDays(amsterdamDay(now), -1)) ? [dayLabel(day, lang)] : [];
}

/** "today 11:42" / "yesterday 18:20" / "12 Sep 09:15": the day and time of a fetch, as the banner and the footnote say it; a receipt's day has no time. */
export function whenLabel(iso: string, now: Date, lang: Lang): string {
  const day = relativeDay(amsterdamDay(new Date(iso)), now, 'en', amsterdamDay(now));
  return tr(iso.length === 10 ? day : `${day} ${formatTime(iso, 'en')}`, lang);
}
