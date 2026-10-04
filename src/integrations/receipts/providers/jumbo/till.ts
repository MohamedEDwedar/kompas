import { parseEuro } from '../lidl/client';
import type { NormalisedReceipt } from '../../source';

type Item = NormalisedReceipt['items'][number];

/** The till print (IBM print JSON from GetDigitalReceipt): one string per printed line, in order. */
export function tillLines(image: unknown): string[] {
  const out: string[] = [];
  const walk = (n: any): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n.textLines)) {
      for (const l of n.textLines) out.push((l?.texts ?? []).map((t: any) => t?.text ?? '').join(''));
      return;
    }
    for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v);
  };
  walk(image);
  return out;
}

const AMT = String.raw`(-?\d+,\d{2})`;
const FLAG = String.raw`(?:[A-Z]\s{2,})?`;
const WEIGHED = new RegExp(String.raw`^\s*(\d+,\d+)\s*kg\s*X\s*(\d+,\d{2})\s+${FLAG}${AMT}$`, 'i');
const MULTI = new RegExp(String.raw`^\s*(\d+)\s*X\s*(\d+,\d{2})\s+${FLAG}${AMT}$`, 'i');
// the one-letter flag (P) sits in its own column, so it follows 2+ spaces; "VOL H 1,00" keeps its H
const PRICED = new RegExp(String.raw`^(.*?)(?:\s{2,}[A-Z])?\s+${AMT}$`);

/** Items and total of a Jumbo till print, read between the OMSCHRIJVING header and the Totaal line. */
export function parseJumboTill(lines: string[]): { items: Item[]; total_cents: number } {
  const head = lines.findIndex((l) => /OMSCHRIJVING.*BEDRAG/.test(l));
  if (head < 0) throw new Error('jumbo: no receipt lines');
  const items: Item[] = [];
  let total = 0;
  let pending: string | null = null; // a name line; kept only if an "N X price" / "kg X price" line follows
  const add = (name: string, f: Partial<Item>) =>
    items.push({ name, qty: 1, unit: null, unit_price_cents: null, line_total_cents: 0, discount_cents: 0, ...f });
  for (const raw of lines.slice(head + 1)) {
    const line = raw.trimEnd();
    const last = items[items.length - 1];
    let m: RegExpMatchArray | null;
    if (/^=+$/.test(line.trim()) || !line.trim()) continue;
    if ((m = line.match(/^Totaal\s+(-?\d+,\d{2})$/))) { total = parseEuro(m[1]); break; }
    let fields: Partial<Item> | null = null;
    if ((m = line.match(WEIGHED))) fields = { qty: Number(m[1].replace(',', '.')), unit: 'kg', unit_price_cents: parseEuro(m[2]), line_total_cents: parseEuro(m[3]) };
    else if ((m = line.match(MULTI))) fields = { qty: Number(m[1]), unit_price_cents: parseEuro(m[2]), line_total_cents: parseEuro(m[3]) };
    if (fields) {
      if (pending) add(pending, fields);
      else if (last) Object.assign(last, fields); // "BANANEN 2,46" then "1,234 kg X 1,99 2,46"
      pending = null;
    } else if ((m = line.match(PRICED))) {
      pending = null;
      const cents = parseEuro(m[2]), name = m[1].trim();
      if (cents >= 0 || /emballage|retour/i.test(name)) add(name, { line_total_cents: cents });
      else if (last) last.discount_cents += -cents;
    } else pending = line.trim();
  }
  return { items, total_cents: total };
}
