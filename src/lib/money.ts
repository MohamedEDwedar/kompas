const NBSP = '\u00A0';
function group(n: number): string {
  const s = Math.trunc(n).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
export function formatCents(cents: number, opts: { sign?: 'none' | 'plus' | 'auto'; whole?: boolean } = {}): string {
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  const body = opts.whole ? `€${NBSP}${group(Math.round(abs / 100))}` : `€${NBSP}${group(euros)},${rest.toString().padStart(2, '0')}`;
  const sign = opts.sign ?? 'none';
  if (cents < 0 && sign !== 'none') return `−${NBSP}${body}`;
  if (cents > 0 && sign === 'plus') return `+${NBSP}${body}`;
  return body;
}
export function splitCents(cents: number): { euros: string; cents: string } {
  const [euros, c] = formatCents(cents).split(',');
  return { euros: `${euros},`, cents: c };
}
