/** When each bank, mailbox and shop last updated, and what is wrong with it (Today and Settings > Sources). No text for the owner here. */
import type { Db } from '@/data/db';
import { deriveStatus, listConnections, type ConnectionStatus } from '@/data/repos/bankConnections';
import { listMailAccounts } from '@/data/repos/mail';
import { listSourceRows } from '@/data/repos/receiptSources';
import { sourceById } from '@/integrations/receipts/registry';
import { amsterdamDay, daysBetween } from '@/lib/dateMath';

export type SourceProblem = 'stale' | 'consent-soon' | 'expired' | 'login' | 'failing';
export interface SourceStatus {
  id: string; kind: 'bank' | 'mail' | 'shop'; name: string; lastUpdateAt: string | null; problem: SourceProblem | null;
  consentEnd: string | null; daysLeft: number | null; renew: { connectionId: number; name: string; country: string } | null; route: string;
}

export const STALE_BANK_HOURS = 24;
const STALE_MAIL_HOURS = 24;
const STALE_SHOP_HOURS = 7 * 24; // shops sync in the foreground only
const SHOP_FAILURES = 3;
// Never updated is not stale: it reads "not updated yet" (lastUpdateAt null), as on Today.
const older = (iso: string | null, now: Date, hours: number) => iso != null && now.getTime() - Date.parse(iso) > hours * 3_600_000;

export function bankStatus(c: { id: number; aspspName: string; aspspCountry: string; validUntil: string; status: ConnectionStatus; lastSync: string | null }, now: Date): SourceStatus {
  const base: SourceStatus = { id: `bank:${c.id}`, kind: 'bank', name: c.aspspName, lastUpdateAt: c.lastSync, problem: null, consentEnd: null, daysLeft: null, renew: null, route: `/settings/sources/banks/${c.id}` };
  // Disconnected on purpose: nothing to ask.
  if (c.status === 'revoked') return base;
  const consentEnd = c.validUntil.length === 10 ? c.validUntil : amsterdamDay(new Date(c.validUntil));
  const renew = { connectionId: c.id, name: c.aspspName, country: c.aspspCountry };
  // The date rule (and its 14 days) is deriveStatus's. A stored 'error' would hide it, so ask about the date alone.
  const byDate = deriveStatus({ status: 'active', validUntil: c.validUntil }, now);
  // 'expired' is stored only when the bank refused the session (syncBank).
  if (c.status === 'expired' || byDate === 'expired') return { ...base, problem: 'expired', consentEnd, renew };
  if (byDate === 'expiring') return { ...base, problem: 'consent-soon', consentEnd, daysLeft: Math.max(0, daysBetween(amsterdamDay(now), consentEnd)), renew };
  // 'error' is any other failed sync (offline, the bank's own outage): retried, and no sign the bank is disconnected.
  if (c.status === 'error') return { ...base, problem: 'failing', consentEnd };
  return { ...base, problem: older(c.lastSync, now, STALE_BANK_HOURS) ? 'stale' : null, consentEnd };
}

export function mailStatus(a: { id: number; provider: string; address: string; status: 'connected' | 'expired' | 'error'; lastSync: string | null }, now: Date): SourceStatus {
  const problem = a.status === 'expired' ? 'login' : a.status === 'error' ? 'failing' : older(a.lastSync, now, STALE_MAIL_HOURS) ? 'stale' : null;
  return { id: `mail:${a.id}`, kind: 'mail', name: a.address, lastUpdateAt: a.lastSync, problem, consentEnd: null, daysLeft: null, renew: null, route: '/settings/sources/email' };
}

export function shopStatus(r: { sourceId: string; status: 'ok' | 'not_logged_in' | 'error'; lastSync: string | null; consecutiveFailures: number }, name: string, now: Date): SourceStatus {
  const problem = r.status === 'not_logged_in' ? 'login' : r.consecutiveFailures >= SHOP_FAILURES ? 'failing' : older(r.lastSync, now, STALE_SHOP_HOURS) ? 'stale' : null;
  return { id: `shop:${r.sourceId}`, kind: 'shop', name, lastUpdateAt: r.lastSync, problem, consentEnd: null, daysLeft: null, renew: null, route: '/settings/sources/shops' };
}

/** Banks, then mail, then shops; at most four statements. */
export async function loadSourceStatuses(db: Db, now: Date): Promise<SourceStatus[]> {
  const banks = await listConnections(db, now);
  const mails = await listMailAccounts(db);
  const shops = await listSourceRows(db);
  return [
    ...banks.map((c) => bankStatus(c, now)),
    ...mails.map((a) => mailStatus(a, now)),
    ...shops.map((r) => shopStatus(r, sourceById(r.sourceId)?.displayName ?? r.sourceId, now)),
  ];
}

const RANK: Record<SourceProblem, number> = { expired: 0, 'consent-soon': 1, failing: 2, stale: 3, login: 4 };
/** Today shows one bank line: the worst problem among the banks. */
export function todayStatus(all: SourceStatus[]): SourceStatus | null {
  return all.filter((s) => s.kind === 'bank' && s.problem != null).sort((a, b) => RANK[a.problem!] - RANK[b.problem!])[0] ?? null;
}
