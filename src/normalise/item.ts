// Item-name normalisation (phone spec §9.2). Pure — nothing from src/data, React or Expo.

/** Edit distance (insert, delete, substitute — one each) between two strings. */
export function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// Receipt abbreviations (build spec §27.4) expanded as whole words.
export const ABBREVIATIONS: Record<string, string> = { hv: 'halfvolle', vv: 'volle', mv: 'magere', bio: 'biologisch', vrs: 'vers' };
// A size or count: "600g", "1,5l", "6st", "125 ml", "1 kg".
const SIZE = /(\d+(?:[.,]\d+)?)\s*(kg|kilo|gr|g|ml|cl|l|ltr|stuks|st)\b/i;
const SIZE_ALL = new RegExp(SIZE.source, 'gi');

/** The item name as the alias table keys it: lowercase, accents stripped, abbreviations expanded, sizes dropped. */
export function nameNorm(raw: string): string {
  return raw
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^\s*\d+\s*x\s+/, '') // a count prefix: "3 x CHIPS"
    .replace(SIZE_ALL, ' ')
    .replace(/[^a-z0-9&\- ]/g, ' ')
    .split(/\s+/).filter(Boolean)
    .map((w) => ABBREVIATIONS[w] ?? w)
    .join(' ');
}

/** The key a typed or product name is cached, judged and linked under: nameNorm, or the trimmed lowercase text when that leaves nothing. The one definition. */
const normed = new Map<string, string>(); // pure and called several times per name (verdict keys, exact matches): memoised, cleared when it grows past a few thousand
export const itemNorm = (s: string): string => {
  let n = normed.get(s);
  if (n === undefined) { if (normed.size > 5000) normed.clear(); normed.set(s, n = nameNorm(s) || s.trim().toLowerCase()); }
  return n;
};

/** The quantity printed in an item line, in kg, l or pieces; null when the line carries none. */
export function extractQuantity(raw: string): { quantity: number; unit: 'kg' | 'l' | 'pc' } | null {
  const m = SIZE.exec(raw);
  if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.'));
  const u = m[2].toLowerCase();
  const round = (x: number) => Math.round(x * 1000) / 1000;
  if (u === 'kg' || u === 'kilo') return { quantity: n, unit: 'kg' };
  if (u === 'g' || u === 'gr') return { quantity: round(n / 1000), unit: 'kg' };
  if (u === 'l' || u === 'ltr') return { quantity: n, unit: 'l' };
  if (u === 'ml') return { quantity: round(n / 1000), unit: 'l' };
  if (u === 'cl') return { quantity: round(n / 100), unit: 'l' };
  return { quantity: n, unit: 'pc' };
}
