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

// Arabic's own notation (src/lib/format.ts): the amount, then يورو; Arabic-Indic or Latin digits, ٬ groups and ٫ decimals.
const ARABIC = /([0-9\u0660-\u0669][0-9\u0660-\u0669\u066c]*(?:\u066b[0-9\u0660-\u0669]+)?)[\s\u00a0]*يورو/g;
const arabicAsEuro = (text: string) => text.replace(ARABIC, (_, n: string) => `€ ${n.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\u066c/g, '').replace('\u066b', ',')}`);

/** Every euro amount in a text ("€ …", or Arabic's "… يورو"), in cents, without its sign. */
export function amountsIn(text: string): number[] {
  return [...arabicAsEuro(text).matchAll(EURO)].map((m) => toCents(m[1])).filter((c) => Number.isFinite(c));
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
