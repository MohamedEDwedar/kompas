// Phase 6b Task 3 (phone spec §15.1): text shared into Kompas from a shop app or the browser ("Nike Air Max 90
// € 129,95 https://…") becomes a prefilled pre-purchase check. Pure; the platform side is src/platform/share.ts.
const NUMBER = String.raw`\d{1,3}(?:[.\s]\d{3})+(?:,\d{2})?|\d+(?:[.,]\d{2})?`;
// "€ 129,95" is looked for first: in "Air Max 90 € 129,95" the suffix form would take "90 €".
const PREFIXED = new RegExp(String.raw`(?:€|\beur\b)\s?(${NUMBER})`, 'i');
const SUFFIXED = new RegExp(String.raw`(${NUMBER})\s?(?:€|\beur\b)`, 'i');
const LINK = /https?:\/\/\S+/i;

const toCents = (raw: string) => {
  // "1.299,00" / "1 299,00" → thousands dots/spaces out; the last , or . with two digits is the decimal mark.
  const decimal = /[.,](\d{2})$/.exec(raw);
  const whole = (decimal ? raw.slice(0, -3) : raw).replace(/[.\s,]/g, '');
  return Number(whole) * 100 + (decimal ? Number(decimal[1]) : 0);
};

export function parseSharedText(text: string): { amountCents: number | null; label: string | null; url: string | null } {
  const url = LINK.exec(text)?.[0] ?? null;
  const re = PREFIXED.test(text) ? PREFIXED : SUFFIXED;
  const raw = re.exec(text)?.[1] ?? null;
  const label = text.replace(LINK, '').replace(re, '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
  return { amountCents: raw ? toCents(raw) : null, label, url };
}
