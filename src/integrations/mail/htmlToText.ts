// E-mail HTML → plain text for classification and extraction: one line per block or table row, cells joined by
// a space, entities decoded; scripts, styles, quoted replies and unsubscribe footers dropped. Never stored (§25.6).
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', ndash: '–', mdash: '—', hellip: '…' };
// The reply header that starts a quoted thread ("Op 2 sep 2026 schreef Zalando:", "On … wrote:").
const QUOTE_START = /^(op .+ schreef|on .+ wrote)\b.*:?$/i;
const FOOTER = /unsubscribe|afmelden|uitschrijven|abonnement opzeggen op deze e-?mails/i;

export function htmlToText(html: string): string {
  const lines = html
    .replace(/<(script|style|head|blockquote)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(td|th)>\s*/gi, ' ')
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6]|\/table)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m))
    .split('\n').map((l) => l.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean);
  const out: string[] = [];
  for (const l of lines) {
    const bare = l.replace(/^>\s*/, '');
    if (QUOTE_START.test(bare)) break; // everything after the reply header is the earlier thread
    if (l.startsWith('>') || FOOTER.test(l)) continue;
    out.push(l);
  }
  return out.join('\n');
}
