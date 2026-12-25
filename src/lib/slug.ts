// Route-safe id for a Dutch-source name (category/product), e.g. "Zuivel & eieren" -> "zuivel-eieren".
// The groceries/subcategory/product analytics repo (src/data/repos/analytics.ts) is a Phase-4 stub that
// returns the same demo shape regardless of its `sub`/`productName` arguments — there is no real per-row
// id yet to route on — so this is presentational only, never persisted, and safe to derive from the
// Dutch label. Phase 4's real ids replace it.
const DIACRITICS_RE = new RegExp('[̀-ͯ]', 'g');
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(DIACRITICS_RE, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A name as it is compared with another one: case, accents, spaces and punctuation aside. '' without a Latin letter or digit: that matches no name. */
export const plainName = (name: string): string => slugify(name).replace(/-/g, '');

export function resolveBySlug<T extends { name: string }>(items: readonly T[], slug: string): T | undefined {
  return items.find((i) => slugify(i.name) === slug);
}

// Fallback when a slug doesn't match any known row (e.g. a category slug not in the demo list): a plain
// capitalised guess, good enough for a route param that otherwise has no source of truth.
export function titleFromSlug(slug: string): string {
  return slug
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}
