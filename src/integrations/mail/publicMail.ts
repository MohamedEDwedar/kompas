import cfg from '../../../config/publicMail.json';

const EXACT = new Set(cfg.domains.filter((d) => !d.endsWith('.*')));
const EVERYWHERE = cfg.domains.filter((d) => d.endsWith('.*')).map((d) => d.slice(0, -1)); // "hotmail."

/** Whether anybody can have an address at this domain ("gmail.com", "hotmail.nl", "yahoo.co.uk"). */
export function isPublicMail(domain: string): boolean {
  const d = domain.trim().toLowerCase();
  return EXACT.has(d) || EVERYWHERE.some((p) => d.startsWith(p) && /^[a-z]{2,3}(?:\.[a-z]{2})?$/.test(d.slice(p.length)));
}
/** The domain of a sender at such a service, for in place of the sender ("Name <name@gmail.com>"); null for any other sender. */
export function publicSender(from: string): string | null {
  const domain = (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase().split('@').pop() ?? '';
  return isPublicMail(domain) ? domain : null;
}
