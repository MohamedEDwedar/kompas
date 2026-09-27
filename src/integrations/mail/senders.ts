import type { Db } from '@/data/db';
import { listSenders, setSenderStatus, upsertSender } from '@/data/repos/mail';
import cfg from '../../../config/mail.json';
import type { MailHeader, MailProvider } from './types';

// Phase 6c Task 4 (phone spec §25.3): which senders Kompas reads. Seeded with Dutch shops, BNPL providers and
// billers; discovery reads headers only and proposes unknown senders whose subject looks like an order or bill —
// nothing is read from them until the owner confirms (Plan → Te bevestigen, E-mail).
export const DISCOVERY_KEYWORDS = ['bestelling', 'bestelbevestiging', 'order', 'orderbevestiging', 'betaling', 'betaalbevestiging', 'factuur', 'kassabon', 'bon', 'receipt', 'invoice', 'je aankoop', 'bedankt voor je bestelling'];

/** Exact address, or '*@domain' (also its sub-domains). */
export function matchesSender(pattern: string, address: string): boolean {
  const p = pattern.toLowerCase(), a = address.toLowerCase();
  if (!p.startsWith('*@')) return p === a;
  const domain = a.split('@')[1] ?? '';
  const want = p.slice(2);
  return domain === want || domain.endsWith(`.${want}`);
}

const NAME_OVERRIDES: Record<string, string> = { bol: 'bol.com', thuisbezorgd: 'Thuisbezorgd', ah: 'Albert Heijn', in3: 'in3' };
/** A discovered sender's name: the domain's second-level label, capitalised ("orders@mail.hema.nl" → "Hema"). */
export function displayNameFor(address: string): string {
  const labels = (address.split('@')[1] ?? address).split('.');
  const label = labels[labels.length - 2] ?? labels[0];
  return NAME_OVERRIDES[label] ?? label.charAt(0).toUpperCase() + label.slice(1);
}

const orderLike = (subject: string) => DISCOVERY_KEYWORDS.some((k) => new RegExp(`\\b${k}\\b`, 'i').test(subject));

/** Unknown senders with order-like subjects, grouped by address, newest message as the sample. */
export function proposalsFrom(headers: MailHeader[], knownPatterns: string[]) {
  const groups = new Map<string, MailHeader[]>();
  for (const h of headers) {
    if (!orderLike(h.subject) || knownPatterns.some((p) => matchesSender(p, h.from))) continue;
    groups.set(h.from, [...(groups.get(h.from) ?? []), h]);
  }
  return [...groups].map(([address, hs]) => {
    const newest = [...hs].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0];
    return { addressPattern: address, displayName: displayNameFor(address), sampleSubject: newest.subject, sampleDate: newest.receivedAt.slice(0, 10), messageCount: hs.length };
  });
}

export async function seedSenders(db: Db, accountId: number): Promise<void> {
  const now = new Date().toISOString();
  for (const s of cfg.seedSenders) await upsertSender(db, { ...s, status: 'active', seeded: 1, mailAccountId: accountId }, now);
}

/** Headers only; returns how many new senders were proposed. The mailbox's own address is never proposed. */
export async function discoverSenders(db: Db, provider: MailProvider, token: string, accountId: number, since: string, ownAddress?: string): Promise<number> {
  const known = (await listSenders(db)).map((s) => s.addressPattern);
  if (ownAddress) known.push(ownAddress.toLowerCase());
  const headers = await provider.listHeaders(token, { since, subjectKeywords: DISCOVERY_KEYWORDS, max: 300 });
  const now = new Date().toISOString();
  const proposals = proposalsFrom(headers, known);
  for (const p of proposals) await upsertSender(db, { ...p, kindHint: null, status: 'proposed', seeded: 0, mailAccountId: accountId }, now);
  return proposals.length;
}

export const blockSender = (db: Db, senderId: number) => setSenderStatus(db, senderId, 'blocked');

/** "Toevoegen": the sender becomes active; `readNow` (syncMail for that sender, Task 6) reads its orders. */
export async function confirmSender(db: Db, senderId: number, readNow?: (senderId: number) => Promise<number>): Promise<{ parsed: number }> {
  await setSenderStatus(db, senderId, 'active');
  return { parsed: readNow ? await readNow(senderId) : 0 };
}
