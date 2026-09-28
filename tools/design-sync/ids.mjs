// String ids for design/strings.json (extract.mjs). (The one-off English-first conversion also used them; it is in git history.)
//
// An id is the slug of the English source text. A key "<English>@2" (the English-first collision rule: a second
// Dutch or Arabic translation of the same English) gets the slug plus "-2". Two different keys that slug the same
// ("E-mail" / "e-mail") keep separate ids: the later one in dictionary order gets the next free "-n" suffix.
export const slug = s => s.toLowerCase().replace(/€/g, 'eur').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'str';
export const markerOf = k => (k.match(/@(\d+)$/) || [])[1] || null;
export const stripMarker = k => k.replace(/@\d+$/, '');
export const keySlug = k => slug(stripMarker(k)) + (markerOf(k) ? '-' + markerOf(k) : '');

// keys in dictionary order → Map(key → id)
export function assignIds(keys, slugOf = keySlug) {
  const ids = new Map(); const owner = new Map();
  for (const k of keys) {
    let id = slugOf(k);
    if (owner.has(id) && owner.get(id) !== k) { let n = 2; while (owner.has(id + '-' + n)) n++; id += '-' + n; }
    owner.set(id, k); ids.set(k, id);
  }
  return ids;
}
