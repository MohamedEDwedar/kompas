import type { Db } from '@/data/db';
import { listSenders, setSenderStatus, upsertSender } from '@/data/repos/mail';
import { getSetting, setSetting } from '@/data/repos/settings';
import { engineFor, jevKey } from '@/integrations/ai/route';
import { buildBatch } from '@/integrations/typesafe/batch';
import { systemOne, TypeSafeAuthError, type Answer } from '@/integrations/typesafe/client';
import { log } from '@/lib/log';
import cfg from '../../../config/mail.json';
import { redact } from './redact';
import { BAND_ACT, BAND_CHECK, KIND_HINTS, kindHintQuestion, SENDER_DISCOVERY_VERSION, SUBJECTS_SHOWN, transactionalQuestion } from './senderQuestions';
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
  return groupsFrom(headers, knownPatterns).map(({ proposal }) => proposal);
}

function groupsFrom(headers: MailHeader[], knownPatterns: string[]) {
  const groups = new Map<string, MailHeader[]>();
  for (const h of headers) {
    if (!orderLike(h.subject) || knownPatterns.some((p) => matchesSender(p, h.from))) continue;
    groups.set(h.from, [...(groups.get(h.from) ?? []), h]);
  }
  return [...groups].map(([address, hs]) => {
    const sorted = [...hs].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    const newest = sorted[0];
    return { headers: sorted, proposal: { addressPattern: address, displayName: displayNameFor(address), sampleSubject: newest.subject, sampleDate: newest.receivedAt.slice(0, 10), messageCount: hs.length } };
  });
}

export const SENDER_TASK = 'senderDiscovery';
const domainOf = (address: string) => (address.split('@')[1] ?? '').toLowerCase();

/**
 * M6 (Jev everywhere): the keyword candidates judged from their headers — one fan-out request with a Noul
 * (transactional?) and a Choice (which kind) per sender. Kept from BAND_CHECK, the kindHint from BAND_ACT. null when
 * not asked (mail check off, no key) or on a failure: the keyword rules decide alone.
 */
async function judgeWithJev(db: Db, groups: ReturnType<typeof groupsFrom>, f?: typeof fetch): Promise<Map<string, { keep: boolean; kindHint: string | null }> | null> {
  if (!groups.length || !(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, SENDER_TASK)) !== 'jev') return null;
  const key = await jevKey(db);
  if (!key) return null;
  const items = groups.map((g) => ({
    g,
    state: { domain: domainOf(g.proposal.addressPattern), name: g.proposal.displayName, subjects: g.headers.slice(0, SUBJECTS_SHOWN).map((h) => redact(h.subject)) },
    questions: (path: string) => ({ [path]: transactionalQuestion(path), [`${path}_kind`]: kindHintQuestion(path) }),
  }));
  const pathOf = (_: unknown, i: number) => `s${i}`;
  const answers: Record<string, Answer> = {};
  try {
    for (const req of buildBatch(items, pathOf)) Object.assign(answers, await systemOne(db, key, req, f, { task: SENDER_TASK, promptVersion: SENDER_DISCOVERY_VERSION }));
  } catch (e) {
    if (e instanceof TypeSafeAuthError) await setSetting(db, 'mailTriage.keyRefused', true);
    log.warn('senderDiscovery: jev failed', String(e).slice(0, 120));
    return null;
  }
  return new Map(items.map((it, i) => {
    const yes = (answers[pathOf(null, i)] as Extract<Answer, { type: 'noul' }> | undefined)?.noul ?? 0;
    const kind = answers[`${pathOf(null, i)}_kind`] as Extract<Answer, { type: 'choice' }> | undefined;
    const kindHint = kind && kind.confidence >= BAND_ACT && (KIND_HINTS as readonly string[]).includes(kind.choice) ? kind.choice : null;
    return [it.g.proposal.addressPattern, { keep: yes >= BAND_CHECK, kindHint }];
  }));
}

export async function seedSenders(db: Db, accountId: number): Promise<void> {
  const now = new Date().toISOString();
  for (const s of cfg.seedSenders) await upsertSender(db, { ...s, status: 'active', seeded: 1, mailAccountId: accountId }, now);
}

/**
 * Headers only; returns how many new senders were proposed. The mailbox's own address is never proposed. M6: with the
 * mail check on and a key, Jev drops the keyword candidates that are not transactional and names their kind.
 */
export async function discoverSenders(db: Db, provider: MailProvider, token: string, accountId: number, since: string, ownAddress?: string, opts: { jevFetch?: typeof fetch } = {}): Promise<number> {
  const known = (await listSenders(db)).map((s) => s.addressPattern);
  if (ownAddress) known.push(ownAddress.toLowerCase());
  const headers = await provider.listHeaders(token, { since, subjectKeywords: DISCOVERY_KEYWORDS, max: 300 });
  const now = new Date().toISOString();
  const groups = groupsFrom(headers, known);
  const judged = await judgeWithJev(db, groups, opts.jevFetch);
  let n = 0;
  for (const { proposal: p } of groups) {
    const j = judged?.get(p.addressPattern);
    if (judged && !j?.keep) continue;
    await upsertSender(db, { ...p, kindHint: j?.kindHint ?? null, status: 'proposed', seeded: 0, mailAccountId: accountId }, now);
    n++;
  }
  return n;
}

export const blockSender = (db: Db, senderId: number) => setSenderStatus(db, senderId, 'blocked');

/** "Toevoegen": the sender becomes active; `readNow` (syncMail for that sender, Task 6) reads its orders. */
export async function confirmSender(db: Db, senderId: number, readNow?: (senderId: number) => Promise<number>): Promise<{ parsed: number }> {
  await setSenderStatus(db, senderId, 'active');
  return { parsed: readNow ? await readNow(senderId) : 0 };
}
