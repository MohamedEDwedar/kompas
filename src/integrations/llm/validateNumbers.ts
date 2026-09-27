// Build spec §27.7: model prose may only quote amounts the input carried. Every euro amount in the prose must be
// one of the input's cent values — exactly, or rounded to whole euros as the app shows them.
const EURO = /€\s?(\d(?:[\d.,]*\d)?)/g;

function toCents(raw: string): number {
  const lastDot = raw.lastIndexOf('.');
  const lastComma = raw.lastIndexOf(',');
  let euros: string;
  if (lastDot >= 0 && lastComma >= 0) euros = lastComma > lastDot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
  else if (lastComma >= 0) euros = /,\d{1,2}$/.test(raw) ? raw.replace(',', '.') : raw.replace(/,/g, '');
  else if (lastDot >= 0) euros = /^\d{1,3}(\.\d{3})+$/.test(raw) ? raw.replace(/\./g, '') : raw;
  else euros = raw;
  return Math.round(Number(euros) * 100);
}

/** Every "€ …" amount in a text, in cents, without its sign. */
export function amountsIn(text: string): number[] {
  return [...text.matchAll(EURO)].map((m) => toCents(m[1])).filter((c) => Number.isFinite(c));
}

function allowed(input: unknown, out = new Set<number>(), key = ''): Set<number> {
  const add = (c: number) => { out.add(Math.abs(c)); out.add(Math.round(Math.abs(c) / 100) * 100); };
  if (Array.isArray(input)) input.forEach((x) => allowed(x, out, key));
  else if (input && typeof input === 'object') for (const [k, v] of Object.entries(input)) allowed(v, out, k);
  else if (typeof input === 'number' && /(_cents|Cents)$/.test(key)) add(input);
  else if (typeof input === 'string') amountsIn(input).forEach(add);
  return out;
}

export function validateNumbers(prose: string, input: unknown): boolean {
  const ok = allowed(input);
  return amountsIn(prose).every((c) => ok.has(c));
}
