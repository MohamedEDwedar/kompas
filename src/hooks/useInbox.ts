import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery, type QueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { inInbox, INBOX_AT_ONCE, listInboxPage, type AlertCursor, type InboxKinds, type AlertRow } from '@/data/repos/alerts';
import { alertCopy } from '@/services/alerts/copy';
import type { AlertKind } from '@/services/alerts/types';
import { ALERT_COPY, type AlertCopyEntry } from '@/data/demo/alertCopy';
import { t } from '@/i18n';
import { notFromMember } from '@/i18n/compose';
import { log } from '@/lib/log';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatTime, relativeDay } from '@/lib/dates';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// Task 8b: a question alert answers in its row (the pay-later question's Yes / No; Jev everywhere's questions the same
// way). `yes` is the answer the button gives (src/services/alerts/answers.ts).
export type InboxActionKey = 'paylater-yes' | 'paylater-no' | 'yes' | 'no' | 'paid-now' | 'pay-later' | 'end-it' | 'wait' | 'update-amount' | 'stop-sharing' | 'keep' | 'not-from';
export interface InboxAction { key: InboxActionKey; label: string; yes: boolean }

export interface InboxAlertModel {
  id: number;
  kind: string;
  title: string;
  body: string;
  tone: 'default' | 'warn' | 'critical';
  link: string | null;
  toast: string | null;
  read: boolean;
  time: string;
  actions: InboxAction[]; // only while unread: an answered question is a plain row
}

// Inbox filters (Clarity C3 Task 13, C2 R13/R16/F23): by what the row asks of the owner, never by read state, so a row
// stays under its filter once answered. Questions are the kinds of QUESTION_KINDS; Payments are the money-due kinds (the bol.com
// "Outstanding ... due" row is liability_due); everything else is Recorded.
export type InboxFilter = 'all' | 'payments' | 'recorded' | 'questions';
export const QUESTION_KINDS: ReadonlySet<string> = new Set(['paylater_question', 'payment_method_question', 'invoice_match_question', 'refund_match_question', 'wish_match_question', 'commitment_missing', 'commitment_price_rise', 'share_again_question', 'share_end_question', 'share_twice_question', 'settle_question']);
export const PAYMENT_KINDS: ReadonlySet<string> = new Set(['commitment_due', 'commitment_risk', 'liability_due', 'calendar_upcoming', 'contract_expiring', 'income_missing', 'payday_save', 'savings_not_moved']);
export const inboxFilterOf = (a: { kind: string }): Exclude<InboxFilter, 'all'> => (QUESTION_KINDS.has(a.kind) ? 'questions' : PAYMENT_KINDS.has(a.kind) ? 'payments' : 'recorded');

/** The filter as the kind set the query takes (the same split as inboxFilterOf). */
export const inboxKindsOf = (f: InboxFilter): InboxKinds | undefined =>
  f === 'all' ? undefined : f === 'questions' ? { in: [...QUESTION_KINDS] } : f === 'payments' ? { in: [...PAYMENT_KINDS] } : { notIn: [...QUESTION_KINDS, ...PAYMENT_KINDS] };

const YES_NO_QUESTIONS: ReadonlySet<string> = new Set(['invoice_match_question', 'refund_match_question', 'wish_match_question', 'share_again_question', 'share_twice_question']);
// A missing-payment row stored before C10 names no fixed cost, so there is nothing its buttons could end.
const namesCommitment = (a: AlertRow): boolean => {
  try { return typeof JSON.parse(a.payloadJson).commitmentId === 'number'; } catch { return false; }
};
const payloadOf = (a: AlertRow): Record<string, unknown> => { try { return JSON.parse(a.payloadJson) as Record<string, unknown>; } catch { return {}; } };
export function actionsOf(a: AlertRow, lang: Lang): InboxAction[] {
  // What the app recorded by itself can be taken back for as long as the row is there, also when it was read.
  const no = (name: unknown): InboxAction => ({ key: 'not-from', label: notFromMember(String(name ?? ''), lang), yes: false });
  if (a.kind === 'settle_recorded') return [no(payloadOf(a).name)];
  if (a.readAt != null) return [];
  if (a.kind === 'settle_question') {
    const p = payloadOf(a);
    if (p.or != null) return []; // from which of two members: the card on Plan → Shared names both, and the row opens it
    return [{ key: 'yes', label: t('yes', lang), yes: true }, p.owed != null ? { key: 'no', label: t('no', lang), yes: false } : no(p.name)];
  }
  if (a.kind === 'commitment_price_rise') return [{ key: 'update-amount', label: t('update-amount', lang), yes: true }];
  if (a.kind === 'commitment_missing') return namesCommitment(a) ? [{ key: 'end-it', label: t('yes-end-it', lang), yes: true }, { key: 'wait', label: t('no-wait', lang), yes: false }] : [];
  if (a.kind === 'share_end_question') return [{ key: 'stop-sharing', label: t('stop-sharing', lang), yes: true }, { key: 'keep', label: t('keep', lang), yes: false }];
  if (YES_NO_QUESTIONS.has(a.kind)) return [{ key: 'yes', label: t('yes', lang), yes: true }, { key: 'no', label: t('no', lang), yes: false }];
  return [];
}

// Today's own alerts show a clock time (they're still "vandaag"); older ones show a relative day
// ("gisteren", "27 aug"), same rule as a transaction's dateLabel (src/lib/dates.ts relativeDay).
// Both the day buckets and the time are Europe/Amsterdam (formatTime's zone, ruling H), so the result
// doesn't depend on the host's time zone — the old host-local toDateString() bucket could print
// "23:50" for an alert that was yesterday in Amsterdam.
// Performance A: `today` is worked out once per list, not per row, and the day labels come from the label cache.
export function alertTime(createdAt: string, now: Date, lang: Lang, today: string = amsterdamDay(now)): string {
  const day = amsterdamDay(new Date(createdAt));
  return day === today ? formatTime(createdAt, lang) : relativeDay(day, now, lang, today);
}

// The copy table (src/data/demo/alertCopy.ts) is demo data keyed by the fixture's dedupeKey, so it is
// read only in demo: a real alert whose key happens to match (commitment_detected:11) must not get the
// fixture's Disney+ sentence or link. Without copy it falls back visibly (kind as title, logged).
function resolveCopy(known: AlertCopyEntry | undefined, alert: AlertRow, lang: Lang): { title: string; body: string } {
  if (!known) {
    log.warn('useInbox: no alert copy for dedupeKey', alert.dedupeKey);
    return { title: alert.kind, body: '' };
  }
  return { title: t(known.titleId, lang), body: known.bodyId ? t(known.bodyId, lang) : '' };
}

// Copy for alerts the app raises on real data (Phase 6a Task 3's alertCopy), with the route stored in the payload.
// Its sentences go through tr(), which remembers its answers (src/i18n/index.ts), so a page read again costs lookups.
export function realAlertCopy(a: AlertRow, lang: Lang): { title: string; body: string; link: string | null } | undefined {
  let p: Record<string, string | number | boolean | null>;
  try {
    p = JSON.parse(a.payloadJson);
  } catch {
    return undefined;
  }
  const { route, ...payload } = p;
  const copy = alertCopy(a.kind as AlertKind, payload, lang);
  return copy ? { title: copy.title, body: copy.body, link: typeof route === 'string' ? route : null } : undefined;
}

/**
 * The inbox rows (pure, for the hook and its tests). Outside demo a scheduled alert shows once its time has come —
 * except a kind in INBOX_AT_ONCE (task_urgent), which shows from when it was raised, with that time.
 */
export function inboxRows(rows: AlertRow[], o: { now: Date; lang: Lang; demo: boolean }): InboxAlertModel[] {
  const today = amsterdamDay(o.now);
  return rows
    .filter((a) => o.demo || inInbox(a, o.now))
    .map((a) => {
      // The demo's "Added to your plan" line and the rows of the C10 and C8 frames are composed from their payload, like real ones; the
      // other demo rows have their copy table and no buttons.
      const demoQuestion = a.kind === 'commitment_missing' || a.kind === 'commitment_price_rise' || a.kind.startsWith('settle_') || a.kind.startsWith('share_');
      const real = !o.demo || demoQuestion || a.kind === 'new_recurring' || a.kind === 'budget_alert' ? realAlertCopy(a, o.lang) : undefined;
      const copy = o.demo && !real ? ALERT_COPY[a.dedupeKey] : undefined;
      const { title, body } = real ?? resolveCopy(copy, a, o.lang);
      return {
        id: a.id,
        kind: a.kind,
        title,
        body,
        tone: a.tone,
        link: real?.link ?? copy?.link ?? null,
        toast: copy?.toastId ? t(copy.toastId, o.lang) : null,
        read: a.readAt != null,
        time: alertTime(a.scheduledFor && !o.demo && !INBOX_AT_ONCE.includes(a.kind) ? new Date(a.scheduledFor).toISOString() : a.createdAt, o.now, o.lang, today),
        actions: o.demo && !demoQuestion ? [] : actionsOf(a, o.lang),
      };
    });
}

export interface InboxModelPage { unread: InboxAlertModel[]; read: InboxAlertModel[]; next: AlertCursor | null }
export async function loadInboxPage(db: Db, cursor: AlertCursor | null, o: { now: Date; lang: Lang; demo: boolean; filter?: InboxFilter }): Promise<InboxModelPage> {
  const page = await listInboxPage(db, o.now, cursor, o.demo, inboxKindsOf(o.filter ?? 'all'));
  return { unread: inboxRows(page.unread, o), read: inboxRows(page.read, o), next: page.next };
}

export interface InboxList { data: InboxAlertModel[] | undefined; hasNextPage: boolean; fetchNextPage: () => void }

/**
 * Performance A: the Inbox pages — every unread row and the newest 50 read ones first, 50 more read ones per page as
 * the list scrolls; read rows older than 90 days are left out (listInboxPage). Only the loaded pages are translated.
 */
export function useInbox(filter: InboxFilter = 'all'): InboxList {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const q = useInfiniteQuery({
    queryKey: [qk.inbox, demo, state, lang, filter], meta: FORMATTED, placeholderData: keepPreviousData,
    initialPageParam: null as AlertCursor | null,
    queryFn: ({ pageParam }) => loadInboxPage(getDb(), pageParam, { now, lang, demo, filter }),
    getNextPageParam: (last: InboxModelPage) => last.next ?? undefined,
  });
  const data = useMemo(() => q.data?.pages.flatMap((p) => [...p.unread, ...p.read]), [q.data]);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  const more = useMemo(() => () => { if (hasNextPage && !isFetchingNextPage) void fetchNextPage(); }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  return { data, hasNextPage: !!hasNextPage, fetchNextPage: more };
}

/** An acknowledged row turns read in every cached Inbox page (useAcknowledgeAlert: no refetch of the list). */
export function markReadInCache(client: Pick<QueryClient, 'setQueriesData'>, id: number): void {
  client.setQueriesData<{ pages: InboxModelPage[]; pageParams: unknown[] }>({ queryKey: [qk.inbox] }, (old) => old && {
    ...old,
    pages: old.pages.map((p) => ({ ...p, unread: p.unread.map((r) => (r.id === id ? { ...r, read: true, actions: r.actions.filter((x) => r.kind === 'settle_recorded' && x.key === 'not-from') } : r)) })),
  });
}
