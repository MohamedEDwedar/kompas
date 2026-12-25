import type { Db } from '@/data/db';
import { syncRuns } from '@/data/schema';
import { findMessage, insertMessage, listMailAccounts, listSenders, markProcessed, pointAtReceipt, storedMessageIds, updateMailAccount, upsertSender, type MailAccountRow, type MailSenderRow } from '@/data/repos/mail';
import { insertMailReceipt, orderNumber, uncancelOrder, waitsWithoutMethod } from '@/data/repos/receipts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { raiseAlert } from '@/data/repos/alerts';
import { afterOrderMail } from '@/data/repos/liabilityLedger';
import { backfillSourceRefs, bumpTriageTries, CHECK_GUESS, CHECK_READ, findTasksOfSender, getTask, insertTask, isRemovedDouble, joinEdited, markTriaged, pendingTriage, releaseBookingRef, removeDouble, taskSourceRef, updateTask, type TaskRow } from '@/data/repos/tasks';
import { cutAtWord, TITLE_MAX } from '@/integrations/llm/prompts/mailTask';
import { ClassifierAuthError, classifierLimits, ClassifierRateLimited, usableClassifierKey } from '@/integrations/classifier';
import { engineFor } from '@/integrations/ai/route';
import { modelReady, ModelError } from '@/integrations/model';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { classify, classifyByRules, EXTRACTABLE, isMarketingSubject } from './classify';
import { extract, type Extracted, type Extraction } from './extract';
import { extractTask, type ExtractedTask } from './extractTask';
import { htmlToText } from './htmlToText';
import { applyCancellation, applyInvoice, applyRefund, type RefundMailRef } from './match';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { mailAdapter } from './registry';
import { tokenFor as defaultTokenFor } from './oauth';
import { discoverSenders, displayNameFor, matchesSender } from './senders';
import { bandOf, changeKind, taskWanted, triageMail, type AppointmentKind, type ChangeKind, type Triage } from './triage';
import { TRIAGE_BACKLOG_DAYS } from './triageQuestions';
import { bareAddress, MailAuthError, MailHttpError, MailRateLimited, type MailHeader, type MailMessage, type MailProvider } from './types';
import { bookMissingSpend } from '@/integrations/liabilities/bnplCommon';
import { liabilitySources } from '@/integrations/liabilities/registry';
import { checkPaymentMethods, type MethodDecision } from './methodCheck';

// Phase 6c Task 6 (phone spec §25.4, §7 step 3b): read the allow-listed senders' new mail, turn purchases into
// pending purchases, refunds and invoices into their effects, then let the bank rows catch up.
// Mail triage (spec §4, §6): with the check on and a classifier key, all new mail (minus bulk tabs and marketing
// subjects) also goes past the classifier for payments, appointments and actions; off, the step is exactly as before.
export const MAIL_THROTTLE_MS = 2 * 3600_000;
export const FIRST_READ_DAYS = 90;
const DISCOVERY_EVERY_MS = 24 * 3600_000;
const DAY_MS = 24 * 3600_000;

/** Counts of mails: orders stored, tasks made or changed, refunds (and cancelled orders) and invoices that changed an amount or a row in the Inbox; `matched`: receipts that met their debit, or had their spend booked. */
export interface MailChanges { stored: number; tasks: number; refunds: number; invoices: number; matched: number }
const noMailChanges = (): MailChanges => ({ stored: 0, tasks: 0, refunds: 0, invoices: 0, matched: 0 });

export interface MailSyncDeps {
  provider?: MailProvider;
  tokenFor?: (db: Db, accountId: number) => Promise<string>;
  fetchImpl?: typeof fetch; // the LLM's
  /** Task 7: a BNPL purchase feeds its liability. */
  onBnpl?: (db: Db, receiptId: number, e: Extraction) => Promise<void>;
  /** Mail triage: the classifier's fetch (the adapter's default is the global one). */
  triageFetch?: typeof fetch;
  /** Mail triage: a task was created, or changed by a later mail (alerts hook in here). */
  onTask?: (db: Db, taskId: number, now: Date) => Promise<void>;
  /** What the run changed, counted as it goes: right also for a mailbox that stops half-way with an error. */
  changed?: MailChanges;
  /** Mail triage: the wall clock in ms for the triage time budget (default Date.now). */
  clock?: () => number;
}

/** One extracted order → a receipt (source mail), recorded at once and unlinked until its debit arrives; idempotent per order. null: the owner deleted it. */
export async function storeOrderReceipt(db: Db, { backdated, ...e }: Extracted, ref: { messageRef: string; receivedAt: string }, now: Date): Promise<{ id: number; created: boolean; updated: boolean } | null> {
  const made = await insertMailReceipt(db, {
    merchant: e.merchant, orderId: e.order_id, purchasedAt: e.purchased_at ?? ref.receivedAt.slice(0, 10), totalCents: e.total_cents, paymentMethod: e.payment_method,
    messageRef: ref.messageRef, receivedAt: ref.receivedAt, updateOnly: backdated, rawJson: JSON.stringify(e), items: e.items.map((i) => ({ name: i.name, qty: i.qty, lineTotalCents: i.line_total_cents })),
  }, now);
  // Changed amounts and added lines of products already known reach the shopping lists at once; new names follow classifyPending, as for a new receipt.
  if (made?.updated) await checkListsFromReceipts(db, [made.id], now).catch((err) => log.warn('mail order list check failed', String(err).slice(0, 120)));
  return made;
}

/** The method an order is recorded with: Jev's answer when it has one; in the ask band's disagreement the debt side (decision 7.2: recorded anyway, editable). */
export function recordedMethod(e: Pick<Extraction, 'payment_method'>, check: MethodDecision | undefined): string {
  if (check?.review && check.ask) return check.ask.debt;
  return check ? check.method : e.payment_method;
}

async function expire(db: Db, account: MailAccountRow, err: unknown, now: Date) {
  await updateMailAccount(db, account.id, { status: 'expired', lastError: String(err) });
  await raiseAlert(db, { kind: 'mail_account_expired', dedupeKey: `mail_account_expired:${account.id}:${amsterdamDay(now)}`, severity: 'warn', payload: { address: account.display }, scheduleAt: null, route: '/settings/sources/email' }, now);
}

/** Reads one mailbox. `onlySenderId` (a sender just confirmed) reads that sender's last 90 days. */
export async function syncMail(db: Db, account: MailAccountRow, now: Date, opts: { onlySenderId?: number; since?: string; triage?: TriageRun | null } & MailSyncDeps = {}): Promise<{ fetched: number; stored: number; tasks: number }> {
  const provider = opts.provider ?? mailAdapter(account.provider).provider;
  let token: string;
  try {
    token = await (opts.tokenFor ?? defaultTokenFor)(db, account.id);
  } catch (e) {
    if (e instanceof MailAuthError) await expire(db, account, e, now);
    throw e;
  }
  const today = amsterdamDay(now);
  const since = opts.since ?? (opts.onlySenderId != null ? addDays(today, -FIRST_READ_DAYS) : account.lastSync?.slice(0, 10) ?? addDays(today, -FIRST_READ_DAYS));
  const active = (await listSenders(db, 'active')).filter((s) => opts.onlySenderId == null || s.id === opts.onlySenderId);
  // Mail triage (spec §4): off, without a key, or for a confirmed sender's first read, everything below is as before.
  const run = opts.onlySenderId != null ? null : opts.triage !== undefined ? opts.triage : await startTriage(db, opts);
  if (!active.length && !run) return { fetched: 0, stored: 0, tasks: 0 };
  // No model for the payment path: nothing is listed or fetched and last_sync stays, so the mail is still in the window once one is set.
  if (!run && !(await modelReady(db, 'mailExtract'))) return { fetched: 0, stored: 0, tasks: 0 };
  let headers: MailHeader[];
  const inbox = new Set<string>(); // what the allMail listing returned: mail outside the bulk tabs
  let capped = false; // the allMail listing hit its cap: a mail missing from it may just be past the cap
  // Every sync re-lists its window; mail already stored is left out before its metadata is fetched. The senders'
  // listing skips only mail already read for payments (a sender confirmed later still gets its stored mail read);
  // the all-mail listing skips all stored mail (the sender listing brings back what the payment path still needs).
  const skipRead = (ids: string[]) => storedMessageIds(db, account.id, ids, true);
  let listedAll: number | null = null; // how many ids the all-mail listing returned, stored ones included
  const skipStored = (ids: string[]) => { listedAll = ids.length; return storedMessageIds(db, account.id, ids); };
  try {
    headers = active.length ? await provider.listHeaders(token, { since, from: active.map((s) => s.addressPattern), skip: skipRead }) : [];
    if (run) {
      // All senders' mail, never further back than the triage window; approved senders' mail in a bulk tab still
      // comes from the listing above, so their payment path does not depend on Gmail's or Outlook's sorting.
      const floor = addDays(today, -TRIAGE_BACKLOG_DAYS);
      // Listed well past the per-sync call cap: mail over that cap is stored and waits (pendingTriage) instead of being missed.
      const { maxMailsListed } = classifierLimits();
      const all = await provider.listHeaders(token, { since: since > floor ? since : floor, allMail: true, max: maxMailsListed, skip: skipStored });
      capped = (listedAll ?? all.length) >= maxMailsListed;
      const listed = new Set(headers.map((h) => h.id));
      for (const h of all) {
        inbox.add(h.id);
        if (!listed.has(h.id)) headers.push(h);
      }
    }
  } catch (e) {
    if (e instanceof MailAuthError) await expire(db, account, e, now);
    throw e;
  }
  const changed = opts.changed ?? noMailChanges();
  let noModel = false; // the model went missing mid-run: this mailbox stops and keeps its last_sync
  const tried = new Set<number>();
  const own = account.address.toLowerCase();
  const texts: MailTexts = new Map(); // this run's mail text by message id: the payment path and triage share one fetch
  const refunds: RefundMail[] = [];
  const saves: TaskMail[] = [];
  let whole = false; // every listed mail had its turn
  try {
    for (const h of headers) {
      const sender = active.find((s) => matchesSender(s.addressPattern, h.from));
      if (!sender && !run) continue; // belt and braces: never read a sender the owner did not allow
      // Seen before: read for payments already, or an unknown sender's mail that waits for the backlog pass. An
      // unknown sender's row stays unread (processedAt null), so confirming that sender later still reads it.
      const row = await findMessage(db, account.id, h.id);
      if (row && (row.processedAt !== null || !sender)) continue;
      const msgId = row?.id ?? await insertMessage(db, { mailAccountId: account.id, messageId: h.id, sender: h.from, subject: h.subject, receivedAt: h.receivedAt });
      const mail = lazyMessage(provider, token, h.id, texts);
      let t: Triage | null = null;
      if (run && !row) {
        // Only the spec's drops are marked checked without a call: a bulk tab (known only when the listing was
        // complete), a marketing subject, or mail older than the triage window. Anything else waits for a Jev answer.
        const inBulkTab = !inbox.has(h.id) && !capped;
        if (inBulkTab || !worthTriage(h, now, own)) await markTriaged(db, msgId, now);
        else if (inbox.has(h.id)) {
          tried.add(msgId);
          t = await triageOne(db, run, msgId, h, mail.text, now, opts);
        } // else past the listing's cap: it waits for the backlog pass
      }
      if (sender && !noModel) {
        try {
          await readPayments(db, account, h, sender, msgId, mail.get, t, refunds, changed, now, opts);
        } catch (e) {
          if (e instanceof MailAuthError) { await expire(db, account, e, now); throw e; } // the token went mid-run: as for the listing, the account needs a new sign-in and the mail stays unread
          if (!isWaiting(e)) throw e;
          noModel = true; // not a broken mail (no model, or a network / rate-limit / auth failure): left unprocessed and re-read by the next sync; the rest of this run skips the payment path but still triages
        }
      }
      if (t && run) await actOnTriage(db, account, run, h, msgId, t, !!sender, mail.text, saves, now, opts);
      // Nothing can join the list any more: saved now, before the payment mails that follow, so that a run that is killed there keeps it.
      if (run && saves.length && !triageOpen(run, opts)) await saveTasks(db, account, saves, changed, now, opts);
    }
    if (run) await triageBacklog(db, account, provider, token, run, active, tried, texts, saves, now, opts);
    whole = true;
  } finally {
    // Also when the run stops half-way (the error goes on): neither step throws.
    await saveTasks(db, account, saves, changed, now, opts);
    await applyRefunds(db, refunds, whole && !noModel, changed, now, opts);
  }
  if (opts.onlySenderId == null) {
    const key = `mail.discoveredAt.${account.id}`;
    const last = await getSetting<string>(db, key);
    if (!last || now.getTime() - Date.parse(last) >= DISCOVERY_EVERY_MS) {
      await discoverSenders(db, provider, token, account.id, addDays(today, -FIRST_READ_DAYS), own, { classifierFetch: opts.triageFetch }).catch((e) => log.warn('mail discovery failed', String(e)));
      await setSetting(db, key, now.toISOString());
    }
    if (!noModel) await updateMailAccount(db, account.id, { lastSync: now.toISOString(), lastError: null, status: 'connected' });
  }
  return { fetched: headers.length, stored: changed.stored, tasks: changed.tasks };
}

/** One sync run's mail text by message id, so a mail read by the payment path is not fetched again for triage. */
type MailTexts = Map<string, Promise<string>>;

/**
 * One message body per mail at most, fetched only when something needs it; `text` is HTML turned into text. The
 * text is kept in `texts` for the rest of the run (only the text: the full message with its attachments is not).
 */
function lazyMessage(provider: MailProvider, token: string, id: string, texts: MailTexts) {
  let message: Promise<MailMessage> | null = null;
  const get = () => {
    if (!message) {
      message = provider.getMessage(token, id);
      const t = message.then((m) => (m.html ? htmlToText(m.html) : m.text));
      t.catch(() => texts.delete(id)); // a failed fetch is not remembered
      texts.set(id, t);
    }
    return message;
  };
  const text = () => texts.get(id) ?? (get(), texts.get(id)!);
  return { get, text };
}

/** A failure of the model call or the body fetch, not of the mail: the mail waits for the next sync. */
const isWaiting = (e: unknown) => e instanceof ModelError && ['not-configured', 'network', 'rate-limit', 'auth'].includes(e.code);

/** The refunds of one mail, or the order it says was cancelled, held until the run has read the orders; the mail counts as read once they are applied. */
interface RefundMail { msgId: number; h: MailHeader; mail: RefundMailRef; cls: string; receiptId: number | null; refunds: Extraction[] }

/**
 * A mailbox lists newest first, so a refund is read before its order: this run's refunds are applied at its end, oldest
 * first. One whose order is still not stored is noted and done with when every mail was read (`complete`); after a run that was
 * cut off its mail stays unread, and the next sync (`last_sync` has not moved) reads it again beside the order. Never throws.
 */
async function applyRefunds(db: Db, mails: RefundMail[], complete: boolean, changed: MailChanges, now: Date, opts: MailSyncDeps): Promise<void> {
  if (!mails.length) return;
  // This run's orders meet their debits first: a refund strikes the bank row through the receipt's link, and a receipt refunded in
  // part before it was linked has another total than its debit.
  await rematchReceipts(db, now, { nameless: true }).then(({ linked }) => { changed.matched += linked; }, (e) => log.warn('mail refund rematch failed', String(e).slice(0, 120)));
  // Listed newest first, so of two at one time the later listed is the older.
  for (const m of mails.reverse().sort((a, b) => Date.parse(a.h.receivedAt) - Date.parse(b.h.receivedAt))) {
    try {
      let missing = false;
      let cls = m.cls;
      try {
        for (const e of m.refunds) {
          // Only a cancellation comes without an amount, whatever the model calls it. It waits until the order's own mail was read: that may say it is paid later.
          const cancelled = e.kind !== 'refund' || e.total_cents <= 0;
          const r = !cancelled ? await applyRefund(db, e, now, { classifierFetch: opts.triageFetch, mail: m.mail }) : complete ? await applyCancellation(db, e, m.mail) : 'missing';
          if (r === 'missing') missing = true;
          if (r === 'changed') changed.refunds++;
        }
      } catch (e) {
        log.warn('mail refund failed', { id: m.h.id, err: String(e).slice(0, 120) });
        cls = 'error';
      }
      if (complete || !missing) await markProcessed(db, m.msgId, cls, m.receiptId, now.toISOString());
    } catch (e) {
      log.warn('mail refund not marked', { id: m.h.id, err: String(e).slice(0, 120) }); // it stays unread
    }
  }
}

/** Today's payment path for an approved sender's mail; Jev's payment answer, when there is one, replaces the model's classification. Refunds go to `held`. */
async function readPayments(db: Db, account: MailAccountRow, h: MailHeader, sender: MailSenderRow, msgId: number, body: () => Promise<MailMessage>, t: Triage | null, held: RefundMail[], changed: MailChanges, now: Date, opts: MailSyncDeps): Promise<void> {
  const ref = `${account.provider}:${account.id}:${h.id}`;
  const refunds: Extraction[] = [];
  let receiptId: number | null = null;
  const done = async (cls: string) => {
    if (refunds.length) held.push({ msgId, h, mail: { ref: taskSourceRef(account.provider, h.id), localRef: ref, receivedAt: h.receivedAt }, cls, receiptId, refunds });
    else await markProcessed(db, msgId, cls, receiptId, now.toISOString());
  };
  // A body fetch that failed in transit (offline, timeout, TLS, 429, 5xx) is the network's, not the mail's; a 4xx or an auth failure is.
  const fetchBody = () => body().catch((e) => {
    const transport = e instanceof TypeError || (e instanceof Error && e.name === 'AbortError') || e instanceof MailRateLimited || (e instanceof MailHttpError && (e.status === 429 || e.status >= 500));
    throw transport ? new ModelError('network', String(e).slice(0, 80)) : e;
  });
  try {
    const byRules = classifyByRules({ ...h, kindHint: sender.kindHint });
    let message = byRules ? null : await fetchBody();
    const cls = byRules ?? await classify(db, { ...h, kindHint: sender.kindHint }, message!.html ?? message!.text, { ...opts, payment: t?.payment });
    if (!EXTRACTABLE.includes(cls)) {
      await markProcessed(db, msgId, cls, null, now.toISOString());
      return;
    }
    message ??= await fetchBody();
    const extracted = await extract(db, message, cls, opts);
    // M3 (Jev everywhere): with the mail check on and a key, Jev checks each purchase's payment method.
    const methods = cls === 'cancelled' ? new Map<number, MethodDecision>() : await checkPaymentMethods(db, message, extracted, opts);
    for (const [i, x] of extracted.entries()) {
      const check = methods.get(i);
      const e = check ? { ...x, payment_method: check.method } : x;
      // A cancelled order is an older mail's, as a refunded one is: it never makes a receipt itself.
      if (e.kind === 'refund' || (cls === 'cancelled' && e.kind !== 'invoice')) refunds.push(e);
      else if (e.kind === 'invoice') {
        if (await applyInvoice(db, e, sender.displayName, now, { classifierFetch: opts.triageFetch, receivedAt: h.receivedAt })) changed.invoices++;
      } else {
        const made = await storeOrderReceipt(db, e, { messageRef: ref, receivedAt: h.receivedAt }, now);
        if (!made) continue; // the owner deleted this receipt before: it stays gone
        receiptId = made.id;
        await pointAtReceipt(db, msgId, receiptId); // before the debt is made: the order is no later than its first mail
        // A purchase paid with a pay-later provider lands on that provider's liability, also when Jev and the model disagree (recorded anyway).
        const method = recordedMethod(e, check);
        const bnpl = liabilitySources.forPaymentMethod(method);
        // Mail is read newest first: a later mail that did not say how the order was paid may have made its receipt.
        if (made.created || (bnpl && (await waitsWithoutMethod(db, receiptId)))) {
          if (!made.created) await uncancelOrder(db, receiptId); // a cancellation takes no debt away, also when the debt is learned after it
          const asRecorded = { ...e, payment_method: method as Extraction['payment_method'] };
          if (opts.onBnpl) await opts.onBnpl(db, receiptId, asRecorded);
          else if (bnpl) await bnpl.onMailPurchase(db, receiptId, asRecorded, now);
        } else await afterOrderMail(db, receiptId, now);
        changed.stored++;
      }
    }
    await done(cls);
  } catch (e) {
    if (e instanceof MailAuthError) throw e;
    if (isWaiting(e)) { // no model, or the call / fetch failed: not a broken mail, it waits (and the caller stops the payment path for this run)
      if (!(e instanceof ModelError && e.code === 'not-configured')) log.warn('mail payment path paused', { code: (e as ModelError).code });
      throw e;
    }
    // One unreadable mail never stops the rest; the body is gone, only the reference and the error class stay.
    log.warn('mail message failed', { id: h.id, err: String(e).slice(0, 120) });
    receiptId = null;
    await done('error');
  }
}

// ─── Mail triage (spec §4, §6) ───

/**
 * One mail step's triage, shared by its mailboxes: the key, the Jev calls left, whether Jev said stop, the failures
 * in a row, and the time (ms, `clock`) after which no new call starts.
 */
export interface TriageRun { key: string; left: number; stopped: boolean; failures: number; deadline: number }

/** The check is on and has a key the classifier has not refused; otherwise null and the mail step is exactly as before. */
async function startTriage(db: Db, opts: MailSyncDeps): Promise<TriageRun | null> {
  if (!(await getSetting<boolean>(db, 'mailTriage')) || (await engineFor(db, 'mailTriage')) !== 'classifier') return null;
  const key = await usableClassifierKey(db);
  const limits = classifierLimits();
  // The orchestrator runs post-processing, alerts and the screen refresh after the mail step, so triage must not
  // hold them: with a 10 s timeout, 200 mails one by one could take over half an hour. The budget bounds the pass
  // to triageBudgetMs plus the one call in flight (its timeout, and the client's single 429 retry).
  return key ? { key, left: limits.maxMailsPerSync, stopped: false, failures: 0, deadline: (opts.clock ?? Date.now)() + limits.triageBudgetMs } : null;
}

/** No new Jev call once the run is stopped, out of calls, or past its time budget; the mail waits, with no try used. */
const triageOpen = (run: TriageRun, opts: MailSyncDeps) => !run.stopped && run.left > 0 && (opts.clock ?? Date.now)() < run.deadline;

/** Marketing subjects, mail older than the triage window and the mailbox's own mail (sent from another client, a
 *  note to self) are dropped before any call (marked checked). */
const worthTriage = (h: { from: string; subject: string; receivedAt: string }, now: Date, own: string) =>
  !isMarketingSubject(h.subject) && Date.parse(h.receivedAt) >= now.getTime() - TRIAGE_BACKLOG_DAYS * DAY_MS && bareAddress(h.from) !== own;

/**
 * One Jev call for one mail; what it answered is acted on, and the mail marked triaged, by actOnTriage and saveTasks. null when it did not happen or failed: out of calls, out of time or stopped (the mail
 * waits for the next sync, no try used), 401 (the key is refused; no more calls until it changes), 429 (stop for
 * this sync), anything else (one try counted; after `maxTriageTries` the mail is no longer retried; after
 * `maxConsecutiveFailures` in a row Jev is taken to be down and triage stops for this sync).
 */
async function triageOne(db: Db, run: TriageRun, msgId: number, h: MailHeader, text: () => Promise<string>, now: Date, opts: MailSyncDeps): Promise<Triage | null> {
  if (!triageOpen(run, opts)) return null;
  run.left--;
  try {
    const t = await triageMail(db, run.key, h, await text(), now, opts.triageFetch);
    run.failures = 0;
    return t;
  } catch (e) {
    // A 401 stops the run (classify has remembered the refusal); so does a rate limit after its one retry.
    if (e instanceof ClassifierAuthError || e instanceof ClassifierRateLimited) {
      run.stopped = true;
    } else {
      // A 422 is our bug (the message names the field); a timeout, network error or 5xx is the classifier's. Either way: one try.
      log.warn('mail triage failed', { id: h.id, err: String(e).slice(0, 160) });
      await bumpTriageTries(db, msgId);
      if (++run.failures >= classifierLimits().maxConsecutiveFailures) run.stopped = true;
    }
    return null;
  }
}

/** Mail stored earlier and not yet triaged (a failed try, a stopped sync, the 200 limit), newest first. */
async function triageBacklog(db: Db, account: MailAccountRow, provider: MailProvider, token: string, run: TriageRun, active: MailSenderRow[], tried: Set<number>, texts: MailTexts, saves: TaskMail[], now: Date, opts: MailSyncDeps): Promise<void> {
  for (const r of await pendingTriage(db, classifierLimits().maxTriageTries, run.left + tried.size, account.id)) {
    if (!triageOpen(run, opts)) break;
    if (tried.has(r.id)) continue;
    const h: MailHeader = { id: r.messageId, from: r.sender, subject: r.subject, receivedAt: r.receivedAt };
    if (!worthTriage(h, now, account.address.toLowerCase())) {
      await markTriaged(db, r.id, now);
      continue;
    }
    const mail = lazyMessage(provider, token, h.id, texts);
    const t = await triageOne(db, run, r.id, h, mail.text, now, opts);
    if (t) await actOnTriage(db, account, run, h, r.id, t, active.some((s) => matchesSender(s.addressPattern, h.from)), mail.text, saves, now, opts);
  }
}

/** What saveTask needs of one mail, collected until the run has read them all. */
interface TaskMail { msgId: number; h: MailHeader; want: Wanted; kind: AppointmentKind; x: ExtractedTask | null; asked: ChangeKind | null }

/**
 * Saves what a run collected, in order of arrival: it was read newest first, but of two mails about one appointment the later one
 * holds. A mail counts as triaged once it is saved (or its save failed), so one that a killed run had only read comes back in the
 * backlog of the next. Alerts are looked at once per task, after all saves: an appointment cancelled in the same run raises none.
 * Never throws.
 */
async function saveTasks(db: Db, account: MailAccountRow, saves: TaskMail[], changed: MailChanges, now: Date, opts: MailSyncDeps): Promise<void> {
  const ids = new Set<number>();
  const guarded = (id: string, what: () => Promise<unknown>) => what().catch((e) => log.warn('mail task failed', { id, err: String(e).slice(0, 120) }));
  // Listed newest first, so of two at one time the later listed is the older.
  for (const m of saves.splice(0).reverse().sort((a, b) => Date.parse(a.h.receivedAt) - Date.parse(b.h.receivedAt))) {
    await guarded(m.h.id, async () => {
      const saved = await saveTask(db, m.msgId, taskSourceRef(account.provider, m.h.id), m.h, m.want, m.kind, m.x, m.asked, now);
      if (saved.length) changed.tasks++;
      for (const id of saved) ids.add(id);
    });
    await guarded(m.h.id, () => markTriaged(db, m.msgId, now));
  }
  for (const id of ids) await guarded(`task ${id}`, async () => opts.onTask?.(db, id, now));
}

/**
 * What Jev's answers do (spec §4.3): an unknown sender's payment mail at act proposes the sender (nothing is read
 * from it); an appointment or action goes on the run's list (saveTasks), to become a task or update the open one it changes or
 * cancels. Newsletter-like mail (is_bulk at act) makes no task; a mail that makes none, or could not be read, is done with.
 */
async function actOnTriage(db: Db, account: MailAccountRow, run: TriageRun, h: MailHeader, msgId: number, t: Triage, approved: boolean, text: () => Promise<string>, saves: TaskMail[], now: Date, opts: MailSyncDeps): Promise<void> {
  try {
    if (!approved && t.payment.cls !== 'none' && t.payment.band === 'act') await proposeSender(db, account, h, now);
    const want = taskWanted(t);
    if (want && bandOf(t.bulk) !== 'act') {
      const x = await extractTask(db, h, await text(), opts);
      // Without an extraction, only Jev can tell a cancellation from a move (review B4).
      const asked = want.change && !x ? await askChange(db, run, h, text, now, opts) : null;
      saves.push({ msgId, h, want, kind: t.appointment.kind, x, asked });
      return;
    }
  } catch (e) {
    log.warn('mail task failed', { id: h.id, err: String(e).slice(0, 120) });
  }
  await markTriaged(db, msgId, now);
}

/** Jev's cancelled / moved / other for a change mail, within this sync's calls; null when none are left or it fails. */
async function askChange(db: Db, run: TriageRun, h: MailHeader, text: () => Promise<string>, now: Date, opts: MailSyncDeps): Promise<ChangeKind | null> {
  if (!triageOpen(run, opts)) return null;
  run.left--;
  try {
    const kind = await changeKind(db, run.key, h, await text(), now, opts.triageFetch);
    run.failures = 0;
    return kind;
  } catch (e) {
    if (e instanceof ClassifierAuthError || e instanceof ClassifierRateLimited) {
      run.stopped = true;
    } else {
      log.warn('mail change question failed', { id: h.id, err: String(e).slice(0, 160) });
      if (++run.failures >= classifierLimits().maxConsecutiveFailures) run.stopped = true;
    }
    return null;
  }
}

/** Like discovery: proposed for Plan → Te bevestigen, unless a known, proposed or blocked pattern covers it, or it
 *  is the mailbox's own address. */
async function proposeSender(db: Db, account: MailAccountRow, h: MailHeader, now: Date): Promise<void> {
  const address = bareAddress(h.from);
  if (address === account.address.toLowerCase()) return;
  if ((await listSenders(db)).some((s) => matchesSender(s.addressPattern, h.from))) return;
  await upsertSender(db, { addressPattern: address, displayName: displayNameFor(address), kindHint: null, status: 'proposed', seeded: 0, mailAccountId: account.id, sampleSubject: h.subject, sampleDate: h.receivedAt.slice(0, 10), messageCount: 1 }, now.toISOString());
}

export type Wanted = NonNullable<ReturnType<typeof taskWanted>>;

/** A moved task's new date: a start, or (an appointment known by its day only, or an action) a due day. */
function movedTo(target: TaskRow, x: ExtractedTask): Partial<TaskRow> {
  const place = x.place ?? target.place;
  if (x.startsAt) return { startsAt: x.startsAt, endsAt: x.endsAt, dueAt: target.kind === 'appointment' ? null : target.dueAt, place };
  if (x.dueAt) return target.kind === 'appointment' ? { startsAt: null, endsAt: null, dueAt: x.dueAt, place } : { dueAt: x.dueAt, place };
  return {};
}

/** A reminder's fresh details for the appointment it repeats: its time, end and place when the mail gives them. */
function refreshed(same: TaskRow, x: ExtractedTask | null): Partial<TaskRow> {
  if (!x) return {};
  const place = x.place ?? same.place;
  const summary = same.summary ?? x.summary;
  if (same.kind !== 'appointment' || !x.startsAt) return { place, summary };
  return { startsAt: x.startsAt, endsAt: x.endsAt ?? same.endsAt, dueAt: null, place, summary };
}

/**
 * The one place a later mail changes an existing task (a reminder refreshes it, a change moves or cancels it). A task the
 * owner edited keeps exactly what the owner made (spec §4); a change or cancel mail only sets its chip.
 */
export async function refreshOrMove(db: Db, task: TaskRow, patch: Partial<TaskRow>): Promise<void> {
  if (task.ownerEdited) {
    // The chip, and the start the mail moved the item to (mail_day): a later mail about that start still finds it.
    const mailDay = mailStart(task, patch.startsAt ?? patch.dueAt);
    if (patch.change) await updateTask(db, task.id, { change: patch.change, ...(mailDay ? { mailDay } : {}) });
    return;
  }
  if (Object.keys(patch).length) await updateTask(db, task.id, patch);
}

const dayOf = (s: string | null | undefined) => s?.slice(0, 10) ?? null;
/** What `mail_day` becomes when a mail names this start: not the day alone when the time on it is known already. */
const mailStart = (task: TaskRow, start: string | null | undefined) => (start && !(start.length === 10 && dayOf(task.mailDay) === start) ? start : null);
const timeOf = (s: string | null | undefined) => (s && s.length > 10 ? s.slice(11, 16) : null);
const taskDayOf = (t: TaskRow) => dayOf(t.startsAt) ?? t.dueAt;
/** The start as kept in `moved_from`: 'YYYY-MM-DDTHH:mm', or the day alone when no time is known. */
const taskStartOf = (t: TaskRow) => t.startsAt ?? t.dueAt;
/** Whether a kept start is the one on `day` at `time`; a side that knows no time matches on the day. */
const sameStart = (kept: string | null, day: string | null, time: string | null) => !!kept && !!day && dayOf(kept) === day && (!time || !timeOf(kept) || timeOf(kept) === time);
/** The mail arrived before the newest one already applied to the task (mailboxes are read newest first). */
const isOlder = (t: TaskRow, receivedAt: string) => !!t.mailAt && Date.parse(receivedAt) < Date.parse(t.mailAt);
/** The days a task answers to: its own, and that of the start its mail named (mail_day). */
const answersTo = (t: TaskRow, day: string) => day === taskDayOf(t) || day === dayOf(t.mailDay);

/** A doubtful move put the item where it is and is not answered: No takes that start back. */
const startInQuestion = (t: TaskRow) => t.status === 'open' && !t.ownerEdited && t.needsCheck === CHECK_GUESS && !!t.movedFrom && t.movedFrom !== taskStartOf(t);

/** The mark of a double: a plain mail made it, and `moved_from` is the start (or day) it was made with. */
const markedDouble = (t: TaskRow) => !t.change && !!t.movedFrom && (t.movedFrom === taskStartOf(t) || t.movedFrom === taskDayOf(t));

/** What a mail says that decides which item it is about. */
interface Said { day: string | null; time: string | null; prevDay: string | null; prevTime: string | null; prevStart: string | null; change: Change; appointment: AppointmentKind; title: string | null; summary: string | null }
type Change = 'changed' | 'cancelled' | null;

const saidBy = (x: ExtractedTask | null, change: Change, appointment: AppointmentKind): Said => ({
  day: dayOf(x?.startsAt ?? x?.dueAt), time: timeOf(x?.startsAt), prevDay: dayOf(x?.previousStartsAt), prevTime: timeOf(x?.previousStartsAt), prevStart: x?.previousStartsAt ?? null,
  change, appointment, title: x?.title ?? null, summary: x?.summary ?? null,
});

/**
 * The one item among those that fit. Fits at different starts: null, which one is not known. At one start an open one goes
 * before a finished one, one still on before a cancelled one; several of those: null.
 */
function pickItem(fits: TaskRow[]): TaskRow | null {
  if (new Set(fits.map(taskStartOf)).size > 1) return null;
  const open = fits.filter((t) => t.status === 'open');
  if (!open.length) return fits[0] ?? null;
  const live = open.filter((t) => t.change !== 'cancelled');
  const pool = live.length ? live : open;
  return pool.length === 1 ? pool[0] : null;
}

/** Whether the mail states another start than the item has. */
const elsewhere = (t: TaskRow, said: Said) => !!said.day && !sameStart(taskStartOf(t), said.day, said.time);

/** The item's time may be the owner's own, so a mail's time says nothing about it. Not so for a deleted item (no title left) the owner never moved. */
const ownTime = (t: TaskRow) => !!t.ownerEdited && !(t.status === 'dismissed' && !t.title && !t.mailDay);

/**
 * The items on `day` that the mail's time allows, those at exactly that time first. `same`: another time is another
 * appointment (an item or a mail without a time still fits; one the owner edited goes by the start its mail named, and fits
 * while the time of that is not known); `exact`: only the very same time, edited or not.
 */
function onDay(items: TaskRow[], day: string, time: string | null, times: 'same' | 'exact'): TaskRow[] {
  const here = items.filter((t) => answersTo(t, day));
  const exact = time ? here.filter((t) => taskDayOf(t) === day && timeOf(t.startsAt) === time) : [];
  if (exact.length) return exact;
  return here.filter((t) => {
    if (times === 'exact') return timeOf(t.startsAt) === time;
    if (ownTime(t)) return !time || !timeOf(t.mailDay) || t.mailDay === `${day}T${time}`;
    return !time || !timeOf(t.startsAt) || timeOf(t.startsAt) === time;
  });
}

/**
 * Which of the sender's tasks a mail is about. A mail may change an item only when it is clearly about that item; in
 * doubt it makes its own (null), because a doubled appointment is seen and a lost one is not.
 * Items with the mail's booking number come first, then (appointments) items without a number; an item with another number
 * is another booking. The number may be a customer number on every mail, so it never decides alone: the mail must name the
 * item's day and time (or its old day), or name no day while one item can be meant (a confirmation: under the same title).
 * A move that does not name the old day is this item only at the very same start; else it, like a cancellation without a
 * day, is guessed only when the sender has one appointment ahead (`guessed`). An older mail at the start an item was moved
 * from is `superseded`. A to-do is matched by its number and the same title only.
 */
function findItem(all: TaskRow[], kind: TaskRow['kind'], ref: string | null, said: Said, receivedAt: string, today: string): { item: TaskRow; guessed?: boolean; superseded?: boolean } | null {
  const { day, time, prevDay, prevStart, change, appointment } = said;
  const found = (item: TaskRow | null) => (item ? { item } : null);
  // An item that only a doubtful change had made, and the owner answered No to, says nothing any more; nor does a removed double.
  const others = all.filter((t) => t.kind === kind && !(ref && t.bookingRef && t.bookingRef !== ref) && !isRemovedDouble(t) && !(t.status === 'dismissed' && t.change && t.needsCheck === CHECK_READ && t.feedback === 'wrong'));
  // A booking after a cancellation is a new one: the cancelled item stays as it is.
  const items = others.filter((t) => !(appointment === 'new' && t.change === 'cancelled' && !isOlder(t, receivedAt)));
  const numbered = ref ? items.filter((t) => t.bookingRef === ref && (kind !== 'action' || t.title === said.title)) : [];
  const byDay = kind === 'appointment' && (!!change || appointment === 'new' || appointment === 'reminder');
  const unnumbered = byDay ? items.filter((t) => !ref || !t.bookingRef) : [];

  // Read after the move: the mail about the old start (or that same move, read again) says nothing new, unless an item
  // stands on the start it names. Not when No could not give that start back (a doubtful item the owner edited), nor for
  // a double: `moved_from` is its own start or day there.
  if (day && !others.some((t) => taskDayOf(t) === day && (!time || timeOf(t.startsAt) === time))) {
    const moved = others.find((t) => isOlder(t, receivedAt) && (sameStart(t.movedFrom, day, time) || (change === 'changed' && !!timeOf(prevStart) && t.movedFrom === prevStart))
      && !(t.needsCheck === CHECK_READ && t.ownerEdited) && !markedDouble(t));
    if (moved) return { item: moved, superseded: true };
  }

  if (day || prevDay) {
    for (const group of [numbered, unnumbered]) {
      if (change === 'changed' && prevDay) {
        // Not an item of which a newer mail was read: that one says where it is.
        const earlier = group.filter((t) => !isOlder(t, receivedAt));
        // The very same move once more: the item that it brought to its new start.
        const again = earlier.find((t) => t.status === 'open' && t.change === 'changed' && !!day && !!time && taskStartOf(t) === `${day}T${time}` && !!said.prevTime && t.movedFrom === prevStart);
        if (again) return found(again);
        // A move sent again: the item the owner retimed is known by the start the mail moved it from.
        const mine = earlier.filter((t) => ownTime(t) && sameStart(t.movedFrom, prevDay, said.prevTime));
        // Unless another item stands on exactly the start the mail names (of the retimed one perhaps only the day is known).
        if (mine.length && !earlier.some((t) => t.status === 'open' && t.change !== 'cancelled' && !!said.prevTime && taskStartOf(t) === prevStart)) return found(pickItem(mine));
        const fits = onDay(earlier.filter((t) => t.change !== 'cancelled'), prevDay, said.prevTime, 'same');
        const from = pickItem(fits);
        if (from?.status === 'open') return found(from);
        // Not clear which one, or a finished one: this move has its own item, perhaps already made.
        if (fits.length) return found((day && pickItem(onDay(items, day, time, 'exact').filter((t) => t.status === 'open'))) || from);
      }
      if (day) {
        // A move, with a stated old day that matches nothing or with none: only a repeat (the very same start) is this item.
        // While a doubtful move is not answered, a plain mail about the new start is not about its item: No takes that back.
        const about = change ? group : group.filter((t) => !startInQuestion(t));
        const fits = onDay(about, day, time, prevDay || change === 'changed' ? 'exact' : 'same');
        // Several at one start: a mail that says what one of them already says is a repeat.
        const says = new Set(fits.map(taskStartOf)).size === 1 ? fits.find((t) => t.status === 'open' && t.change === change) : null;
        if (fits.length) return found(pickItem(fits) ?? says ?? null);
      }
    }
    // The one item with the number has no day yet: this mail, no change or cancellation, gives it one.
    const only = numbered.length === 1 ? numbered[0] : null;
    if (day && !prevDay && !change && only && only.status === 'open' && !taskDayOf(only) && !only.change && !isOlder(only, receivedAt)
      && (appointment === 'reminder' || only.title === said.title)) return found(only);
  } else if (!change) {
    // No day: a reminder, or the same title. A finished item takes such a mail only while its day has not passed.
    const fits = numbered.filter((t) => (appointment === 'reminder' || t.title === said.title) && (t.status === 'open' || (taskDayOf(t) ?? '') >= today));
    if (fits.length) return found(pickItem(fits));
    if (appointment === 'reminder' && !(ref && others.some((t) => t.bookingRef === ref))) {
      return found(pickItem(unnumbered.filter((t) => (taskDayOf(t) ?? '') >= today)));
    }
  }

  if (change && !prevDay && (change === 'changed' || !day)) {
    // The double of a start in question is that question's own appointment, not a second one (also after Yes, when the owner edited it and it stayed).
    const doubles = (t: TaskRow) => markedDouble(t) && others.some((q) => q.id !== t.id && q.status === 'open' && !markedDouble(q) && sameStart(taskStartOf(q), taskDayOf(t), timeOf(t.startsAt)));
    const ahead = others.filter((t) => { if (doubles(t)) return false; const d = taskDayOf(t); return d ? d >= today : !!ref && t.bookingRef === ref; });
    // An item without a day makes it doubtful; it, like a cancelled one, is never the one guessed.
    const only = ahead.length === 1 && taskDayOf(ahead[0]) ? ahead[0] : null;
    if (only && only.change !== 'cancelled' && !isOlder(only, receivedAt)) return { item: only, guessed: true };
    if (!day) {
      // A repeat: the one ahead is cancelled already, or the same mail made its own item before.
      return found((change === 'cancelled' && only?.change === 'cancelled' ? only : null)
        ?? others.find((t) => t.status === 'open' && !taskDayOf(t) && t.change === change && t.title === said.title && t.summary === said.summary) ?? null);
    }
  }
  return null;
}

/** Whether applying `patch` would change anything the owner sees (refreshOrMove's rule for an owner-edited task). */
function changes(task: TaskRow, patch: Partial<TaskRow>): boolean {
  if (task.ownerEdited) {
    const mailDay = dayOf(patch.startsAt) ?? patch.dueAt; // the day only: a row stored before C10 knows no time, and learns it quietly (applyMail)
    return !!patch.change && (patch.change !== task.change || (!!mailDay && mailDay !== dayOf(task.mailDay)));
  }
  return (Object.keys(patch) as (keyof TaskRow)[]).some((k) => patch[k] !== task[k]);
}

/** Whether a change mail says that the appointment at `start` is no longer there: moved from it, or cancelled on it. */
const leaves = (said: Said, start: string | null) => (said.change === 'changed' ? sameStart(start, said.prevDay, said.prevTime) : said.change === 'cancelled' && sameStart(start, said.day, said.time));

/**
 * A change mail read with confidence, before it is applied, answers the open questions it speaks of (on an item the owner
 * edited, which stands where the owner has it, only when it names that start):
 * - it moves or cancels the start in question, or repeats the doubtful move with its old start: that is a Yes. The double
 *   goes, and the old start gets its own item again unless this mail named it (or moves the item back there): the guess may have
 *   been wrong. That item comes first, so that a run stopped in between leaves a double and no gap. An item that only a doubtful
 *   mail had made is settled in the same way; it has no old start to give back.
 * - it moves or cancels the old start: No has nothing to go back to any more, so it will dismiss.
 * Returns the tasks whose alerts have to be looked at again.
 */
async function answerQuestions(db: Db, all: TaskRow[], h: MailHeader, said: Said, now: Date): Promise<number[]> {
  const ids: number[] = [];
  for (const t of all) {
    if (t.status !== 'open' || !t.needsCheck) continue;
    const guess = t.needsCheck === CHECK_GUESS;
    const [own, old, older] = [taskStartOf(t), t.movedFrom, isOlder(t, h.receivedAt)];
    const confirms = guess && !t.ownerEdited && said.change === 'changed' && leaves(said, old) && sameStart(own, said.day, said.time);
    if (confirms || (!older && leaves(said, own))) {
      const backThere = said.change === 'changed' && sameStart(old, said.day, said.time);
      if (guess && old && old !== own && !t.ownerEdited && !leaves(said, old) && !backThere && !all.some((o) => o.status === 'open' && taskStartOf(o) === old)) {
        const back = await insertTask(db, {
          source: 'mail', mailMessageId: null, kind: t.kind, title: t.title, summary: null, sender: t.sender, startsAt: timeOf(old) ? old : null, endsAt: null, dueAt: timeOf(old) ? null : old,
          place: t.place, urgency: t.urgency, confidence: t.confidence, needsCheck: 0, change: null, createdAt: now.toISOString(), sourceRef: null, bookingRef: t.bookingRef, mailAt: t.mailAt, movedFrom: null,
        });
        if (back !== null) ids.push(back);
      }
      await updateTask(db, t.id, { needsCheck: 0 });
      const double = await removeDouble(db, t, now);
      if (double !== null) ids.push(double);
    } else if (guess && !t.ownerEdited && old !== own && leaves(said, old) && (!older || said.change === 'cancelled')) await updateTask(db, t.id, { needsCheck: CHECK_READ });
  }
  return ids;
}

/**
 * Another mail about an item that only a doubtful mail had made (`needs_check` 1): the item is no longer that mail's alone,
 * so No may not remove it. The same said with confidence, or a later change read with confidence, answers the question;
 * any other mail makes it one that No undoes, back to the start this mail states.
 */
function settles(t: TaskRow, said: Said, sure: boolean): Partial<TaskRow> {
  if (t.needsCheck !== CHECK_READ) return {};
  if (said.change === t.change && !elsewhere(t, said)) return sure ? { needsCheck: 0 } : {};
  if (said.change === 'cancelled') return {};
  const { day, time } = said;
  const known = [taskStartOf(t), t.movedFrom].find((s) => !day || dayOf(s) === day); // may know the time the mail leaves out
  return { needsCheck: CHECK_GUESS, movedFrom: day && time ? `${day}T${time}` : known ?? day };
}

/**
 * Applies a later mail to the task it is about: a change or cancel mail moves it or sets its chip, any other refreshes it,
 * and a new mail with its number may rename it. A guessed match, and a change or cancel mail read with low confidence, ask
 * "Is this right?" so that "No" can undo them, and so does a change that names no new time but says something new; while that
 * is open the question and `moved_from` stay as they are. Keeps the
 * number, the mail's time and the old start. Returns the id when something the owner sees changed, or for a reminder (its alerts are then re-evaluated;
 * their keys stop a second one), else null.
 */
async function applyMail(db: Db, task: TaskRow, h: MailHeader, want: Wanted, x: ExtractedTask | null, said: Said, ref: string | null, guessed: boolean): Promise<number | null> {
  const { change, appointment, prevDay, prevStart } = said;
  const patch: Partial<TaskRow> = change
    ? { change, ...(x && change === 'changed' ? movedTo(task, x) : {}), summary: x?.summary ?? task.summary }
    : refreshed(task, x);
  if (x && appointment === 'new' && ref && task.bookingRef === ref && x.title !== task.title) patch.title = x.title;
  const doubtful = guessed || want.needsCheck;
  // A doubtful change is no ground to say where an owner-edited item is (`mail_day`): it gets the chip only.
  if (change && doubtful && task.ownerEdited) { delete patch.startsAt; delete patch.dueAt; }
  const open = task.needsCheck === CHECK_GUESS;
  // A question is asked only with something new, another chip or a move to another start: a repeat does not ask, so No cannot take
  // back what an earlier mail said, nor is an answered question repeated.
  // A change without a new time says something new in other words than the item shows ("log in to see it").
  const news = change === 'changed' && !said.day && !!said.summary && said.summary !== task.summary;
  const asks = !open && (news || (!!change && doubtful && (change !== task.change || (change === 'changed' && elsewhere(task, said)))));
  const settled = asks ? {} : change && !doubtful && task.needsCheck === CHECK_READ ? { needsCheck: 0 } : settles(task, said, !want.needsCheck);
  if (asks) patch.needsCheck = CHECK_GUESS;
  const changed = !x || asks || settled.needsCheck !== undefined || changes(task, patch); // without an extraction there is nothing to compare
  if (changed) await refreshOrMove(db, task, patch);

  const keep: Partial<TaskRow> = {};
  if (task.ownerEdited && patch.needsCheck !== undefined) keep.needsCheck = patch.needsCheck; // the question is not one of the owner's fields
  if (task.ownerEdited && news) keep.summary = said.summary; // nor are the mail's words, which the question is about
  if (ref && !task.bookingRef) keep.bookingRef = ref;
  if (!task.mailAt || Date.parse(h.receivedAt) > Date.parse(task.mailAt)) keep.mailAt = h.receivedAt;
  // The old start, with its time when the mail or the item knows it. A question keeps the item's own, which "No" gives back.
  const own = task.ownerEdited ? null : taskStartOf(task);
  const next = patch.startsAt ?? patch.dueAt;
  const named = task.ownerEdited && change && !doubtful ? mailStart(task, next) : null;
  if (named && named !== task.mailDay) keep.mailDay = named;
  const moved = !!own && !!next && (change === 'changed' ? next !== own : dayOf(next) !== dayOf(own));
  // On an edited item the start its last mail named (mail_day) gives the time when this mail names only the day.
  const last = own ?? (task.ownerEdited ? task.mailDay : null);
  const movedFrom = open ? null
    : asks && own ? own
    : prevStart && !(doubtful && task.ownerEdited) ? (!timeOf(prevStart) && dayOf(last) === prevDay ? last : prevStart)
    : moved ? own : null;
  if (movedFrom && movedFrom !== task.movedFrom) keep.movedFrom = movedFrom;
  Object.assign(keep, settled);
  if (Object.keys(keep).length) await updateTask(db, task.id, keep);
  return changed || appointment === 'reminder' ? task.id : null;
}

/**
 * A mail read after a newer one of the same item: nothing is replaced. On the item's own day it fills what the item lacks
 * (never on one the owner edited), and it keeps the day before the one the item moved from.
 */
async function applyOlder(db: Db, task: TaskRow, want: Wanted, x: ExtractedTask | null, said: Said, ref: string | null): Promise<number | null> {
  const patch: Partial<TaskRow> = {};
  if (x && !task.ownerEdited && said.change !== 'cancelled' && said.day && said.day === taskDayOf(task)) {
    if (task.kind === 'appointment' && !task.startsAt && x.startsAt) Object.assign(patch, { startsAt: x.startsAt, dueAt: null });
    if (x.endsAt && !task.endsAt && x.startsAt === (patch.startsAt ?? task.startsAt)) patch.endsAt = x.endsAt;
    if (x.place && !task.place) patch.place = x.place;
    if (x.summary && !task.summary) patch.summary = x.summary;
  }
  const changed = Object.keys(patch).length > 0;
  if (changed) await refreshOrMove(db, task, patch);

  const keep: Partial<TaskRow> = {};
  if (ref && !task.bookingRef) keep.bookingRef = ref;
  // Read newest first: the mail that moved it to the start it was moved from names a still earlier one. Not a doubtful one:
  // it would hide the mail about that start without a question.
  const { prevStart, day, time } = said;
  if (task.needsCheck !== CHECK_GUESS && !want.needsCheck && prevStart && !sameStart(prevStart, taskDayOf(task), timeOf(task.startsAt)) && prevStart !== task.movedFrom
    && (!task.movedFrom || sameStart(task.movedFrom, day, time))) keep.movedFrom = prevStart;
  Object.assign(keep, settles(task, said, !want.needsCheck));
  if (Object.keys(keep).length) await updateTask(db, task.id, keep);
  return changed || said.appointment === 'reminder' ? task.id : null;
}

/**
 * An older mail at the start an item was moved from changes and adds nothing. A move among them names a still earlier
 * start; else its time completes a start of which only the day was known. A question about the item is now one No undoes;
 * while one is open, a confident move from the start that No gives back moves that start. So does the item itself when it
 * still stands there (its newer mail named no new time); one the owner edited only learns the start.
 */
async function supersede(db: Db, task: TaskRow, want: Wanted, said: Said): Promise<number | null> {
  const { prevStart, day, time } = said;
  const open = task.needsCheck === CHECK_GUESS; // then `moved_from` is what "No" gives back
  if (!want.needsCheck && day && said.change === 'changed' && leaves(said, task.movedFrom)) {
    const start = time ? `${day}T${time}` : day;
    const stands = taskStartOf(task) === task.movedFrom;
    if (stands && task.ownerEdited) await updateTask(db, task.id, { mailDay: start });
    else if (stands || open) await updateTask(db, task.id, { ...(open ? { movedFrom: start } : {}), ...(stands ? { startsAt: time ? start : null, dueAt: time ? null : day, endsAt: null } : {}) });
    if (stands || open) return stands ? task.id : null;
  }
  if (open) return null;
  const settled = settles(task, said, !want.needsCheck);
  if (settled.needsCheck) { await updateTask(db, task.id, settled); return null; }
  if (want.needsCheck && prevStart) return null; // a doubtful still earlier start would hide the mail about it without a question
  const movedFrom = prevStart ?? (time && !timeOf(task.movedFrom) ? `${day}T${time}` : null);
  // Not the start it stands on (moved away and back): read again, that mail would take the item with it.
  if (movedFrom && movedFrom !== task.movedFrom && !(!!timeOf(movedFrom) && movedFrom === taskStartOf(task))) await updateTask(db, task.id, { movedFrom });
  return null;
}

/**
 * A later mail about an item updates it (C10, findItem); else the mail makes its own. A finished item ignores a mail it matches for its
 * own day (without a day: while that day has not passed); another time or day is a new item, and another day takes the number.
 * Without an extraction (no model, or it failed) the task still exists, titled by the subject (spec §6). Returns the tasks
 * made or changed, whose alerts are then looked at again.
 */
export async function saveTask(db: Db, msgId: number, sourceRef: string, h: MailHeader, want: Wanted, appointment: AppointmentKind, x: ExtractedTask | null, asked: ChangeKind | null, now: Date): Promise<number[]> {
  const sender = bareAddress(h.from);
  const today = amsterdamDay(now);
  const change: Change = want.change ? ((x ? x.cancelled : asked === 'cancelled') ? 'cancelled' : 'changed') : null;
  const ref = orderNumber(x?.reference)?.toLowerCase() ?? null; // a masked or placeholder number is none
  const said = saidBy(x, change, appointment);
  let all = await findTasksOfSender(db, sender);
  const answered = change && !want.needsCheck ? await answerQuestions(db, all.filter((t) => t.kind === want.kind && !(ref && t.bookingRef && t.bookingRef !== ref)), h, said, now) : [];
  if (change) all = await findTasksOfSender(db, sender);
  const saved = (id: number | null) => [...new Set(id === null ? answered : [...answered, id])];
  const match = findItem(all, want.kind, ref, said, h.receivedAt, today);
  // A doubtful move never puts its question on a cancelled item: No could not give the cancellation back. It makes its own.
  if (match && !(change === 'changed' && match.item.change === 'cancelled' && !match.superseded && !isOlder(match.item, h.receivedAt) && (want.needsCheck || match.guessed))) {
    const { item, guessed = false, superseded } = match;
    // A confident move brings the item to a start where another one may stand already: one appointment.
    const applied = async (id: number | null) => {
      const t = change === 'changed' && !want.needsCheck && said.time ? await getTask(db, item.id) : null;
      if (!t || t.ownerEdited || t.needsCheck) return saved(id);
      const double = await removeDouble(db, t, now);
      const edited = await joinEdited(db, (await getTask(db, item.id)) ?? t, now);
      const joined = [double, edited].filter((x) => x !== null);
      return joined.length ? [...new Set([...saved(id), item.id, ...joined])] : saved(id);
    };
    if (superseded) return applied(await supersede(db, item, want, said));
    const older = isOlder(item, h.receivedAt);
    if (item.status === 'open') return applied(older ? await applyOlder(db, item, want, x, said, ref) : await applyMail(db, item, h, want, x, said, ref, guessed));
    if (older || (said.day ? answersTo(item, said.day) : (taskDayOf(item) ?? '') >= today)) return saved(null);
  }
  const startsAt = x?.startsAt ?? null;
  const dueAt = x?.dueAt ?? null;
  // A later confirmation or reminder of a start still in question (one of the two may know the day alone): Yes removes this double again (removeDouble).
  const start = startsAt ?? dueAt;
  const double = !change && !!start && all.some((t) => t.kind === want.kind && startInQuestion(t) && sameStart(taskStartOf(t), dayOf(start), timeOf(start)) && !isOlder(t, h.receivedAt));
  const id = await insertTask(db, {
    source: 'mail', mailMessageId: msgId, kind: want.kind, title: x?.title ?? cutAtWord(h.subject, TITLE_MAX), summary: x?.summary ?? null, sender,
    startsAt, endsAt: x?.endsAt ?? null, dueAt, place: x?.place ?? null,
    urgency: want.urgency, confidence: want.confidence, needsCheck: want.needsCheck ? CHECK_READ : 0, change, createdAt: now.toISOString(), sourceRef,
    bookingRef: ref, mailAt: h.receivedAt, movedFrom: double ? start : said.prevStart,
  });
  if (id !== null && ref && said.day) await releaseBookingRef(db, sender, ref, said.day);
  return saved(id);
}

/**
 * The orchestrator's mail step: every connected mailbox at most every 2 h (a pull-to-refresh forces it), then
 * the purchases meet the bank rows already there and the old unmatched ones go to review — also without a
 * mailbox, for purchases added by hand.
 */
export async function runMailStep(db: Db, now: Date, opts: { force?: boolean } & MailSyncDeps = {}): Promise<MailChanges> {
  const total = noMailChanges();
  const triage = await startTriage(db, opts); // one call cap, time budget and stop for all mailboxes of this step
  await backfillSourceRefs(db); // tasks from before migration 0019, while their mail rows are still there
  for (const a of await listMailAccounts(db)) {
    if (a.status !== 'connected') continue;
    if (!opts.force && a.lastSync && now.getTime() - Date.parse(a.lastSync) < MAIL_THROTTLE_MS) continue;
    const startedAt = now.toISOString();
    const changed = noMailChanges();
    try {
      const r = await syncMail(db, a, now, { ...opts, triage, changed });
      await db.insert(syncRuns).values({ job: `mail:${a.id}`, startedAt, finishedAt: new Date().toISOString(), status: 'ok', inserted: r.stored, skipped: r.fetched - r.stored, error: null });
    } catch (e) {
      log.error('mail sync failed', { account: a.id, err: String(e).slice(0, 120) });
      if (!(e instanceof MailAuthError)) await updateMailAccount(db, a.id, { lastError: String(e).slice(0, 200) });
      await db.insert(syncRuns).values({ job: `mail:${a.id}`, startedAt, finishedAt: new Date().toISOString(), status: 'error', inserted: 0, skipped: 0, error: String(e).slice(0, 200) });
    }
    for (const k of Object.keys(total) as (keyof MailChanges)[]) total[k] += changed[k];
  }
  total.matched += (await rematchReceipts(db, now)).linked + (await bookMissingSpend(db, now));
  return total;
}

/** "Toevoegen" on a proposed sender: read that sender's recent orders in every connected mailbox now. */
export async function readSender(db: Db, senderId: number, now: Date, deps: MailSyncDeps = {}): Promise<number> {
  let stored = 0;
  for (const a of await listMailAccounts(db)) {
    if (a.status !== 'connected') continue;
    try {
      stored += (await syncMail(db, a, now, { ...deps, onlySenderId: senderId })).stored;
    } catch (e) {
      log.warn('mail read sender failed', String(e).slice(0, 120));
    }
  }
  if (stored) await rematchReceipts(db, now);
  return stored;
}
