const SEP = ' ';
function group(n: number): string {
  const s = Math.trunc(n).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
export function signPrefix(cents: number, sign: 'none' | 'plus' | 'auto' = 'none'): string {
  if (cents < 0 && sign !== 'none') return `−${SEP}`;
  if (cents > 0 && sign === 'plus') return `+${SEP}`;
  return '';
}
export function formatCents(cents: number, opts: { sign?: 'none' | 'plus' | 'auto'; whole?: boolean } = {}): string {
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  const body = opts.whole ? `€${SEP}${group(Math.round(abs / 100))}` : `€${SEP}${group(euros)},${rest.toString().padStart(2, '0')}`;
  return signPrefix(cents, opts.sign ?? 'none') + body;
}
export function splitCents(cents: number): { euros: string; cents: string } {
  const [euros, c] = formatCents(cents).split(',');
  return { euros: `${euros},`, cents: c };
}
