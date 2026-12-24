import type { Db } from '@/data/db';
import { syncRuns } from '@/data/schema';
import { findMessage, insertMessage, listMailAccounts, listSenders, markProcessed, storedMessageIds, updateMailAccount, upsertSender, type MailAccountRow, type MailSenderRow } from '@/data/repos/mail';
import { insertMailReceipt } from '@/data/repos/receipts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { raiseAlert } from '@/data/repos/alerts';
import { backfillSourceRefs, bumpTriageTries, findChangeTarget, findTaskOnDay, insertTask, markTriaged, pendingTriage, taskSourceRef, updateTask, type TaskRow } from '@/data/repos/tasks';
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
import { applyInvoice, applyRefund } from './match';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { mailAdapter } from './registry';
import { tokenFor as defaultTokenFor } from './oauth';
import { discoverSenders, displayNameFor, matchesSender } from './senders';
import { bandOf, changeKind, taskWanted, triageMail, type AppointmentKind, type ChangeKind, type Triage } from './triage';
import { TRIAGE_BACKLOG_DAYS } from './triageQuestions';
import { bareAddress, MailAuthError, MailHttpError, MailRateLimited, type MailHeader, type MailMessage, type MailProvider } from './types';
import { liabilitySources } from '@/integrations/liabilities/registry';
import { checkPaymentMethods, type MethodDecision } from './methodCheck';

// Phase 6c Task 6 (phone spec §25.4, §7 step 3b): read the allow-listed senders' new mail, turn purchases into
// pending purchases, refunds and invoices into their effects, then let the bank rows catch up.
// Mail triage (spec §4, §6): with the check on and a classifier key, all new mail (minus bulk tabs and marketing
// subjects) also goes past the classifier for payments, appointments and actions; off, the step is exactly as before.
export const MAIL_THROTTLE_MS = 2 * 3600_000;
const FIRST_READ_DAYS = 90;
const DISCOVERY_EVERY_MS = 24 * 3600_000;
const DAY_MS = 24 * 3600_000;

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
  let stored = 0;
  let tasks = 0;
  let noModel = false; // the model went missing mid-run: this mailbox stops and keeps its last_sync
  const tried = new Set<number>();
  const own = account.address.toLowerCase();
  const texts: MailTexts = new Map(); // this run's mail text by message id: the payment path and triage share one fetch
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
        stored += await readPayments(db, account, h, sender, msgId, mail.get, t, now, opts);
      } catch (e) {
        if (e instanceof MailAuthError) { await expire(db, account, e, now); throw e; } // the token went mid-run: as for the listing, the account needs a new sign-in and the mail stays unread
        if (!isWaiting(e)) throw e;
        noModel = true; // not a broken mail (no model, or a network / rate-limit / auth failure): left unprocessed and re-read by the next sync; the rest of this run skips the payment path but still triages
      }
    }
    if (t && run) tasks += await actOnTriage(db, account, run, h, msgId, t, !!sender, mail.text, now, opts);
  }
  if (run) tasks += await triageBacklog(db, account, provider, token, run, active, tried, texts, now, opts);
  if (opts.onlySenderId == null) {
    const key = `mail.discoveredAt.${account.id}`;
    const last = await getSetting<string>(db, key);
    if (!last || now.getTime() - Date.parse(last) >= DISCOVERY_EVERY_MS) {
      await discoverSenders(db, provider, token, account.id, addDays(today, -FIRST_READ_DAYS), own, { classifierFetch: opts.triageFetch }).catch((e) => log.warn('mail discovery failed', String(e)));
      await setSetting(db, key, now.toISOString());
    }
    if (!noModel) await updateMailAccount(db, account.id, { lastSync: now.toISOString(), lastError: null, status: 'connected' });
  }
  return { fetched: headers.length, stored, tasks };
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

/** Today's payment path for an approved sender's mail; Jev's payment answer, when there is one, replaces the model's classification. */
async function readPayments(db: Db, account: MailAccountRow, h: MailHeader, sender: MailSenderRow, msgId: number, body: () => Promise<MailMessage>, t: Triage | null, now: Date, opts: MailSyncDeps): Promise<number> {
  let stored = 0;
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
      return 0;
    }
    message ??= await fetchBody();
    let receiptId: number | null = null;
    const extracted = await extract(db, message, cls, opts);
    // M3 (Jev everywhere): with the mail check on and a key, Jev checks each purchase's payment method.
    const methods = await checkPaymentMethods(db, message, extracted, opts);
    for (const [i, x] of extracted.entries()) {
      const check = methods.get(i);
      const e = check ? { ...x, payment_method: check.method } : x;
      if (e.kind === 'refund') await applyRefund(db, e, now, { classifierFetch: opts.triageFetch, mail: { ref: `${account.provider}:${account.id}:${h.id}`, receivedAt: h.receivedAt } });
      else if (e.kind === 'invoice') await applyInvoice(db, e, sender.displayName, now, { classifierFetch: opts.triageFetch, receivedAt: h.receivedAt });
      else {
        const made = await storeOrderReceipt(db, e, { messageRef: `${account.provider}:${account.id}:${h.id}`, receivedAt: h.receivedAt }, now);
        if (!made) continue; // the owner deleted this receipt before: it stays gone
        receiptId = made.id;
        if (made.created) {
          // A purchase paid with a pay-later provider lands on that provider's liability, also when Jev and the model disagree (recorded anyway).
          const method = recordedMethod(e, check);
          const bnpl = liabilitySources.forPaymentMethod(method);
          const asRecorded = { ...e, payment_method: method as Extraction['payment_method'] };
          if (opts.onBnpl) await opts.onBnpl(db, receiptId, asRecorded);
          else if (bnpl) await bnpl.onMailPurchase(db, receiptId, asRecorded, now);
        }
        stored++;
      }
    }
    await markProcessed(db, msgId, cls, receiptId, now.toISOString());
  } catch (e) {
    if (e instanceof MailAuthError) throw e;
    if (isWaiting(e)) { // no model, or the call / fetch failed: not a broken mail, it waits (and the caller stops the payment path for this run)
      if (!(e instanceof ModelError && e.code === 'not-configured')) log.warn('mail payment path paused', { code: (e as ModelError).code });
      throw e;
    }
    // One unreadable mail never stops the rest; the body is gone, only the reference and the error class stay.
    log.warn('mail message failed', { id: h.id, err: String(e).slice(0, 120) });
    await markProcessed(db, msgId, 'error', null, now.toISOString());
  }
  return stored;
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
 * One Jev call for one mail. null when it did not happen or failed: out of calls, out of time or stopped (the mail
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
    await markTriaged(db, msgId, now);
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
async function triageBacklog(db: Db, account: MailAccountRow, provider: MailProvider, token: string, run: TriageRun, active: MailSenderRow[], tried: Set<number>, texts: MailTexts, now: Date, opts: MailSyncDeps): Promise<number> {
  let tasks = 0;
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
    if (t) tasks += await actOnTriage(db, account, run, h, r.id, t, active.some((s) => matchesSender(s.addressPattern, h.from)), mail.text, now, opts);
  }
  return tasks;
}

/**
 * What Jev's answers do (spec §4.3): an unknown sender's payment mail at act proposes the sender (nothing is read
 * from it); an appointment or action becomes a task, or updates the open one it changes or cancels. Newsletter-like
 * mail (is_bulk at act) makes no task. Returns 1 when a task was created or changed.
 */
async function actOnTriage(db: Db, account: MailAccountRow, run: TriageRun, h: MailHeader, msgId: number, t: Triage, approved: boolean, text: () => Promise<string>, now: Date, opts: MailSyncDeps): Promise<number> {
  try {
    if (!approved && t.payment.cls !== 'none' && t.payment.band === 'act') await proposeSender(db, account, h, now);
    const want = taskWanted(t);
    if (!want || bandOf(t.bulk) === 'act') return 0;
    const x = await extractTask(db, h, await text(), opts);
    // Without an extraction, only Jev can tell a cancellation from a move (review B4).
    const asked = want.change && !x ? await askChange(db, run, h, text, now, opts) : null;
    const id = await saveTask(db, msgId, taskSourceRef(account.provider, h.id), h, want, t.appointment.kind, x, asked, now);
    if (id === null) return 0;
    if (opts.onTask) await opts.onTask(db, id, now);
    return 1;
  } catch (e) {
    log.warn('mail task failed', { id: h.id, err: String(e).slice(0, 120) });
    return 0;
  }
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

type Wanted = NonNullable<ReturnType<typeof taskWanted>>;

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
    // The chip, and the day the mail moved the item to (mail_day): a later mail about that day still finds it.
    const mailDay = patch.startsAt?.slice(0, 10) ?? patch.dueAt;
    if (patch.change) await updateTask(db, task.id, { change: patch.change, ...(mailDay ? { mailDay } : {}) });
    return;
  }
  if (Object.keys(patch).length) await updateTask(db, task.id, patch);
}

/**
 * Without an extraction (no model, or it failed) the task still exists, titled by the subject (spec §6). A reminder
 * or a second confirmation of an appointment the sender already has a task on that day refreshes that task (a
 * reminder without a day: the sender's only upcoming one); one already done or dismissed stays as it is.
 */
async function saveTask(db: Db, msgId: number, sourceRef: string, h: MailHeader, want: Wanted, appointment: AppointmentKind, x: ExtractedTask | null, asked: ChangeKind | null, now: Date): Promise<number | null> {
  const sender = bareAddress(h.from);
  const change = want.change ? ((x ? x.cancelled : asked === 'cancelled') ? 'cancelled' : 'changed') : null;
  if (want.kind === 'appointment' && (appointment === 'reminder' || appointment === 'new')) {
    const day = (x?.startsAt ?? x?.dueAt)?.slice(0, 10) ?? null;
    const same = day ? await findTaskOnDay(db, sender, day) : appointment === 'reminder' ? await findChangeTarget(db, sender, null, amsterdamDay(now)) : null;
    if (same && same.status !== 'open') return null;
    if (same) {
      await refreshOrMove(db, same, refreshed(same, x));
      return same.id;
    }
  }
  if (change) {
    // The task this mail moves or cancels: same sender, on the appointment's previous day ± 1 (a cancellation's own
    // day), else the sender's only open task in the next 60 days. Updated in place; onTask then moves its alerts.
    const day = (x?.previousStartsAt ?? x?.startsAt ?? x?.dueAt)?.slice(0, 10) ?? null;
    const target = await findChangeTarget(db, sender, day, amsterdamDay(now));
    if (target && target.status !== 'open') return null; // already done or dismissed: nothing to change
    if (target) {
      const moved = x && change === 'changed' ? movedTo(target, x) : {};
      await refreshOrMove(db, target, { change, ...moved, summary: x?.summary ?? target.summary, needsCheck: want.needsCheck ? 1 : target.needsCheck });
      return target.id;
    }
  }
  return insertTask(db, {
    source: 'mail', mailMessageId: msgId, kind: want.kind, title: x?.title ?? cutAtWord(h.subject, TITLE_MAX), summary: x?.summary ?? null, sender,
    startsAt: x?.startsAt ?? null, endsAt: x?.endsAt ?? null, dueAt: x?.dueAt ?? null, place: x?.place ?? null,
    urgency: want.urgency, confidence: want.confidence, needsCheck: want.needsCheck ? 1 : 0, change, createdAt: now.toISOString(), sourceRef,
  });
}

/**
 * The orchestrator's mail step: every connected mailbox at most every 2 h (a pull-to-refresh forces it), then
 * the purchases meet the bank rows already there and the old unmatched ones go to review — also without a
 * mailbox, for purchases added by hand.
 */
export async function runMailStep(db: Db, now: Date, opts: { force?: boolean } & MailSyncDeps = {}): Promise<{ stored: number; matched: number; tasks: number }> {
  let stored = 0;
  let tasks = 0;
  const triage = await startTriage(db, opts); // one call cap, time budget and stop for all mailboxes of this step
  await backfillSourceRefs(db); // tasks from before migration 0019, while their mail rows are still there
  for (const a of await listMailAccounts(db)) {
    if (a.status !== 'connected') continue;
    if (!opts.force && a.lastSync && now.getTime() - Date.parse(a.lastSync) < MAIL_THROTTLE_MS) continue;
    const startedAt = now.toISOString();
    try {
      const r = await syncMail(db, a, now, { ...opts, triage });
      stored += r.stored;
      tasks += r.tasks;
      await db.insert(syncRuns).values({ job: `mail:${a.id}`, startedAt, finishedAt: new Date().toISOString(), status: 'ok', inserted: r.stored, skipped: r.fetched - r.stored, error: null });
    } catch (e) {
      log.error('mail sync failed', { account: a.id, err: String(e).slice(0, 120) });
      if (!(e instanceof MailAuthError)) await updateMailAccount(db, a.id, { lastError: String(e).slice(0, 200) });
      await db.insert(syncRuns).values({ job: `mail:${a.id}`, startedAt, finishedAt: new Date().toISOString(), status: 'error', inserted: 0, skipped: 0, error: String(e).slice(0, 200) });
    }
  }
  const { linked } = await rematchReceipts(db, now);
  return { stored, matched: linked, tasks };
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
