import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { eq, isNull } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { categories, commitments, receipts, shareMembers, transactions } from '@/data/schema';
import { getPurchaseByReceipt, getPurchaseByTransaction, paymentLabel } from '@/data/repos/purchases';
import { loadPurchaseSplit } from '@/data/repos/split';
import { sharedBy } from '@/data/repos/twinCosts';
import { keepsWhatWasSent, sharesAlready, stopSharingAsk, type Sees } from '@/i18n/compose';
import { t, tr } from '@/i18n';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { log } from '@/lib/log';
import { NEUTRAL_LABEL } from '@/sharing/adapters/split';
import { getShareDefaults } from '@/sharing/defaults';
import { getHousehold, sharedTypes } from '@/sharing/repo';
import { balanceWithout } from '@/sharing/settle';
import { canShare, isShared, listWasSent, setShared, type NotShareable, type ShareTarget } from '@/sharing/shareTarget';
import { loadSplitLines, ratioOf, shareInfos } from '@/sharing/yourShare';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import type { SplitCost, SplitPurchase } from '@/components/sheets/ShareSplit';
import { invalidate, qk } from './queryKeys';
import { thenBalance } from './useBalanceLine';

// The one Shared switch (Clarity C8) on a payment, a receipt, a fixed cost and a list: what it says, and what a tap does (sharing/shareTarget.ts setShared writes it).

/** What the split sheet opens with. `fromDefault`: the name of the category whose default the split was started with. */
export type SplitEdit = { cost: SplitCost; fromDefault?: string } | { purchase: SplitPurchase; fromDefault?: string };
export interface SharedSwitch {
  on: boolean;
  /** The other members' names. */
  others: string[];
  sees: Sees;
  /** Your part and the ratio; a list and something that is not shared have none. */
  share: { cents: number; ratio: string } | null;
  edit: SplitEdit | null;
  /** On a list that is off, while this phone shares no list: the one member whose lists come here too once it is on (H-4). */
  comesToo?: string;
}
/** There is no switch, and why: SharedSwitchRow says it when there is something to say. */
export interface NoSwitch { why: NotShareable }

const dayOf = (v: string): string => (v.length > 10 ? amsterdamDay(new Date(v)) : v);

export async function loadSharedSwitch(db: Db, target: ShareTarget): Promise<SharedSwitch | NoSwitch | null> {
  const h = await getHousehold(db);
  if (!h) return null;
  const may = await canShare(db, target);
  if (may !== true) return { why: may };
  const on = await isShared(db, target);
  const members = await db.select({ id: shareMembers.id, name: shareMembers.name }).from(shareMembers).where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt, shareMembers.id);
  const others = members.filter((m) => m.id !== h.myMemberId).map((m) => m.name);
  const defaults = on ? await getShareDefaults(db) : {};
  const fromDefault = async (key: string | null) => (key && defaults[key] ? { fromDefault: (await db.select({ name: categories.name }).from(categories).where(eq(categories.key, key)))[0]?.name } : {});

  if (target.kind === 'list') {
    const none = !on && others.length === 1 && !(await sharedTypes(db)).has('list');
    return { on, others, sees: 'list', share: null, edit: null, ...(none && { comesToo: others[0] }) };
  }
  if (target.kind === 'commitment') {
    const s = on ? shareInfos((await loadSplitLines(db))!).get(target.id) : undefined;
    if (!s) return { on, others, sees: 'cost', share: null, edit: null };
    const [c] = await db.select({ c: commitments, key: categories.key }).from(commitments).innerJoin(categories, eq(categories.id, commitments.categoryId)).where(eq(commitments.id, target.id));
    const cost: SplitCost = { attachedId: target.id, label: c.c.label, amountCents: c.c.amountCents, cadence: c.c.cadence, dueDay: c.c.dueDay, dueMonth: c.c.dueMonth, categoryKey: c.key, current: { mode: s.mode, percents: s.percents, since: s.since } };
    return { on, others, sees: 'cost', share: { cents: s.yourShareCents, ratio: s.ratio }, edit: { cost, ...(await fromDefault(c.key)) } };
  }
  const [r] = target.kind === 'receipt' ? await db.select({ tx: receipts.transactionId }).from(receipts).where(eq(receipts.id, target.id)) : [];
  const anchor = target.kind === 'receipt' ? await getPurchaseByReceipt(db, target.id) : await getPurchaseByTransaction(db, target.id);
  const s = on && anchor ? await loadPurchaseSplit(db, anchor.id) : null;
  const tx = target.kind === 'receipt' ? r?.tx : target.id;
  if (!s) return { on, others, sees: tx != null && (await paymentLabel(db, tx)) === NEUTRAL_LABEL ? 'person' : 'shop', share: null, edit: null };
  const [row] = tx != null ? await db.select({ day: transactions.bookingDate }).from(transactions).where(eq(transactions.id, tx)) : [];
  const person = s.base.label === NEUTRAL_LABEL;
  const purchase: SplitPurchase = {
    attachedId: anchor!.id, label: s.base.label, amountCents: s.amountCents, day: dayOf(s.base.since ?? row?.day ?? s.base.updatedAt ?? ''), purchaseShareId: s.base.purchaseShareId!, current: { mode: s.mode, percents: s.percents ?? undefined }, ...(person && { person }),
  };
  const order = [h.myMemberId, ...members.map((m) => m.id).filter((id) => id !== h.myMemberId)];
  return { on, others, sees: person ? 'person' : 'shop', share: { cents: s.shares[h.myMemberId] ?? 0, ratio: ratioOf(s.shares, order, s.amountCents) }, edit: { purchase, ...(await fromDefault(s.base.categoryKey)) } };
}

// The frames of the prototype: a payment and a receipt of € 67,42, the rent of € 1.150,00 and the week's list, off (?state=household) and on.
const DEMO_PURCHASE: SplitPurchase = { attachedId: 0, label: 'Albert Heijn', amountCents: 6742, day: '2026-09-12', purchaseShareId: '0'.repeat(32), current: { mode: 'equal' } };
const DEMO_COST: SplitCost = { attachedId: 1, label: 'Rent', amountCents: 115000, cadence: 'monthly', dueDay: 24, dueMonth: null, categoryKey: CATEGORY_KEY.housing, current: { mode: 'equal', since: '2026-09-01' } };
export function demoSharedSwitch(kind: ShareTarget['kind'], state: string | null): SharedSwitch | null {
  const off: Omit<SharedSwitch, 'sees'> = { on: false, others: ['Sara'], share: null, edit: null }, on = { ...off, on: true };
  if (kind === 'list') return state === 'household' ? { ...off, sees: 'list', comesToo: 'Sara' } : state === 'shared' ? { ...on, sees: 'list' } : null;
  if (kind === 'commitment') return state === 'household' ? { ...off, sees: 'cost' } : state === 'shared' ? { ...on, sees: 'cost', share: { cents: 57500, ratio: '50 / 50' }, edit: { cost: DEMO_COST } } : null;
  if (kind === 'transaction' && state === 'household') return { ...off, sees: 'shop' };
  return state === (kind === 'receipt' ? 'share' : 'split') ? { ...on, sees: 'shop', share: { cents: 3371, ratio: '50 / 50' }, edit: { purchase: DEMO_PURCHASE } } : null;
}

/** `label`: what the page calls it, for the question before it stops. */
export function useSharedSwitch(target: ShareTarget | undefined, label: string) {
  const client = useQueryClient();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { openSheet, openDialog, closeDialog, showToast } = useOverlay();
  const { data } = useQuery({
    queryKey: [qk.sharedSwitch, demo, state, target?.kind, target?.id], enabled: target != null,
    queryFn: async (): Promise<SharedSwitch | NoSwitch | null> => (demo ? demoSharedSwitch(target!.kind, state) : loadSharedSwitch(getDb(), target!)),
  });
  const write = useMutation({ mutationFn: (v: { on: boolean; both?: boolean }) => setShared(getDb(), target!, v.on, { both: v.both }, getClock()()), onSuccess: () => invalidate(client, 'shareSwitch') });
  const busy = useRef(false); // set at once: a second tap comes before the next render

  const openSplit = (edit: SplitEdit) => ('cost' in edit ? openSheet('share-split', { ...edit }) : openSheet('share-split-purchase', { ...edit }));
  /** The sheet to change how it is divided; the default it was started with is only named right after the switch went on. */
  const changeSplit = (edit: SplitEdit) => { const { fromDefault: _f, ...rest } = edit; openSplit(rest as SplitEdit); };

  async function once(run: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try { await run(); } catch (e) {
      log.warn('share: switch failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    } finally { busy.current = false; }
  }

  // On: it is shared by the default of its category, and the sheet opens on that. Nothing leaves this phone by it (setShared only records). A fixed cost that another member shares
  // already would count twice, so that is asked first (I-6).
  const turnOn = (d: SharedSwitch, both?: boolean) => once(async () => {
    if (demo) { const on = demoSharedSwitch(target!.kind, target!.kind === 'commitment' || target!.kind === 'list' ? 'shared' : 'split'); return void (on?.edit && openSplit(on.edit)); }
    const by = target!.kind === 'commitment' && !both ? await sharedBy(getDb(), target!.id) : null;
    if (by) {
      return openDialog('share-twice', {
        title: sharesAlready(by.name, by.label, lang), body: tr('Is it the same cost? Then take yours out of your plan: your part of it counts already.', lang),
        actions: [{ label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog }, { label: tr('Share both', lang), variant: 'text', onPress: () => { closeDialog(); void turnOn(d, true); } }],
      });
    }
    const first = d.sees === 'list' && !(await sharedTypes(getDb())).has('list');
    const twice = await write.mutateAsync({ on: true, both });
    if (first) showToast(t('only-this-list-is-shared', lang));
    if (d.sees === 'list') return;
    const now = await loadSharedSwitch(getDb(), target!);
    if (now && 'edit' in now && now.edit) openSplit(now.edit);
    if (twice) showToast(t('this-was-shared-twice-now-it-counts-once', lang));
  });

  const stopNow = (after: string) => once(async () => {
    if (!demo) await write.mutateAsync({ on: false });
    showToast(after);
  });

  // Off: a list just stops; what moves the balance asks first, and a payment says what the balance becomes.
  const turnOff = (d: SharedSwitch) => once(async () => {
    const stopped = t('sharing-stopped', lang);
    if (d.sees === 'list') {
      const sent = demo || (await listWasSent(getDb(), target!.id));
      if (!demo) await write.mutateAsync({ on: false });
      return showToast(sent ? keepsWhatWasSent(d.others, lang) : stopped);
    }
    const cost = d.sees === 'cost';
    const anchor = cost || demo ? null : target!.kind === 'receipt' ? await getPurchaseByReceipt(getDb(), target!.id) : await getPurchaseByTransaction(getDb(), target!.id);
    const lead = cost ? undefined : thenBalance(demo ? { rows: [{ name: 'Sara', cents: 5269 }] } : anchor && (await balanceWithout(getDb(), anchor.id, getClock()())), lang);
    openDialog(cost ? 'share-stop' : 'share-stop-purchase', {
      title: stopSharingAsk(label, lang), lead,
      body: t(cost ? 'from-today-the-cost-is-yours-in-full-again-perio' : 'the-whole-amount-counts-for-you-again-from-today', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: t('stop-sharing', lang), variant: 'danger', onPress: () => { closeDialog(); void stopNow(stopped); } },
      ],
    });
  });

  return {
    data: data ?? null,
    toggle: () => { if (data && 'on' in data) void (data.on ? turnOff(data) : turnOn(data)); },
    changeSplit: data && 'on' in data && data.edit ? () => changeSplit(data.edit!) : undefined,
  };
}
