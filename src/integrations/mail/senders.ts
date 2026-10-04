import type { Db } from '@/data/db';
import { listSenders, setSenderStatus, upsertSender } from '@/data/repos/mail';
import { getSetting } from '@/data/repos/settings';
import { engineFor } from '@/integrations/ai/route';
import { band, classifyBatched, partialAnswers, type Answer, type ChoiceAnswer, type YesNoAnswer } from '@/integrations/classifier';
import { log } from '@/lib/log';
import cfg from '../../../config/mail.json';
import senderCfg from '../../../config/mailSenders.json';
import { seedSenderEntries, payLaterProviders } from '@/integrations/liabilities/paylater';
import { redact } from './redact';
import { KIND_HINTS, kindHintQuestion, SENDER_DISCOVERY_VERSION, SUBJECTS_SHOWN, transactionalQuestion } from './senderQuestions';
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

// A seeded pay-later provider is named as the registry writes it (lowercase brand names included).
const NAME_OVERRIDES: Record<string, string> = {
  ...senderCfg.names,
  ...Object.fromEntries(payLaterProviders().filter((p) => p.seedSender && p.senderDomains.length).map((p) => [p.senderDomains[0].split('.')[0], p.name])),
};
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
 * M6 (Jev everywhere): the keyword candidates judged from their headers — one fan-out request with a yes/no
 * (transactional?) and a Choice (which kind) per sender. Kept from the ask band, the kindHint from the act band. null
 * when not asked (mail check off, no key) or on a failure: the keyword rules decide alone.
 */
async function judgeWithJev(db: Db, groups: ReturnType<typeof groupsFrom>, f?: typeof fetch): Promise<Map<string, { keep: boolean; kindHint: string | null }> | null> {
  if (!groups.length || !(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, SENDER_TASK)) !== 'classifier') return null;
  const items = groups.map((g) => ({
    g,
    state: { domain: domainOf(g.proposal.addressPattern), name: g.proposal.displayName, subjects: g.headers.slice(0, SUBJECTS_SHOWN).map((h) => redact(h.subject)) },
    questions: (path: string) => ({ [path]: transactionalQuestion(path), [`${path}_kind`]: kindHintQuestion(path) }),
  }));
  const pathOf = (_: unknown, i: number) => `s${i}`;
  const answers: Record<string, Answer> = {};
  try {
    Object.assign(answers, await classifyBatched(db, { task: SENDER_TASK, promptVersion: SENDER_DISCOVERY_VERSION }, items, pathOf, { fetch: f }));
  } catch (e) {
    log.warn('senderDiscovery: jev failed', String(e).slice(0, 120));
    Object.assign(answers, partialAnswers(e));
    if (!Object.keys(answers).length) return null;
  }
  // A sender whose request failed has no entry: it is neither kept nor refused, and is judged again on the next discovery.
  return new Map(items.flatMap((it, i) => {
    if (!answers[pathOf(null, i)]) return [];
    const yes = (answers[pathOf(null, i)] as YesNoAnswer).yes;
    const kind = answers[`${pathOf(null, i)}_kind`] as ChoiceAnswer | undefined;
    const kindHint = kind && band(SENDER_TASK, kind.confidence) === 'act' && (KIND_HINTS as readonly string[]).includes(kind.choice) ? kind.choice : null;
    return [[it.g.proposal.addressPattern, { keep: band(SENDER_TASK, yes) !== 'ignore', kindHint }] as const];
  }));
}

type SeedSender = { addressPattern: string; displayName: string; kindHint: string | null };
/** config/mail.json's seed senders; its `{ "registry": "paylater" }` row stands for the pay-later providers' senders (the registry's). */
export function seedSenderList(): SeedSender[] {
  const mine = seedSenderEntries().map((e) => ({ ...e, kindHint: 'bnpl' }));
  return (cfg.seedSenders as (SeedSender | { registry: 'paylater' })[]).flatMap((s) => ('registry' in s ? mine : [s]));
}

export async function seedSenders(db: Db, accountId: number): Promise<void> {
  const now = new Date().toISOString();
  for (const s of seedSenderList()) await upsertSender(db, { ...s, status: 'active', seeded: 1, mailAccountId: accountId }, now);
}

/**
 * Headers only; returns how many new senders were proposed. The mailbox's own address is never proposed. M6: with the
 * mail check on and a key, Jev drops the keyword candidates that are not transactional and names their kind.
 */
export async function discoverSenders(db: Db, provider: MailProvider, token: string, accountId: number, since: string, ownAddress?: string, opts: { classifierFetch?: typeof fetch } = {}): Promise<number> {
  const known = (await listSenders(db)).map((s) => s.addressPattern);
  if (ownAddress) known.push(ownAddress.toLowerCase());
  const headers = await provider.listHeaders(token, { since, subjectKeywords: DISCOVERY_KEYWORDS, max: 300 });
  const now = new Date().toISOString();
  const groups = groupsFrom(headers, known);
  const judged = await judgeWithJev(db, groups, opts.classifierFetch);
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
