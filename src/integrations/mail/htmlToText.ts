// E-mail HTML → plain text for classification and extraction: one line per block or table row, cells joined by
// a space, entities decoded; scripts, styles, quoted replies and unsubscribe footers dropped. Never stored (§25.6).
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', ndash: '–', mdash: '—', hellip: '…' };
// The reply header that starts a quoted thread ("Op 2 sep 2026 schreef Zalando:", "On … wrote:").
const QUOTE_START = /^(op .+ schreef|on .+ wrote)\b.*:?$/i;
const FOOTER = /unsubscribe|afmelden|uitschrijven|abonnement opzeggen op deze e-?mails/i;

// Mail from unknown senders is parsed (triage), so the work is bounded (review S9): the input is cut at 400 000
// characters and a block that never closes is looked for once, not once per opening tag.
const MAX_HTML = 400_000;
function dropBlocks(html: string): string {
  const re = /<(script|style|head|blockquote)[^>]*>/gi;
  const lower = html.toLowerCase();
  const unclosed = new Set<string>();
  let out = '';
  let at = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const name = m[1].toLowerCase();
    if (unclosed.has(name)) continue;
    const close = lower.indexOf(`</${name}>`, re.lastIndex);
    if (close < 0) { unclosed.add(name); continue; }
    out += html.slice(at, m.index);
    at = re.lastIndex = close + name.length + 3;
  }
  return out + html.slice(at);
}
const codePoint = (n: number) => (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');

export function htmlToText(html: string): string {
  const lines = dropBlocks(html.slice(0, MAX_HTML))
    .replace(/<\/(td|th)>\s*/gi, ' ')
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6]|\/table)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? codePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m))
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
