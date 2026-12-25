import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { usePairing, type Pairing } from '@/state/pairing';
import { answerJoin, cancelJoin, confirmJoin, finishJoin, HouseholdFull, inviteCode, pendingJoin, QrExpired, rejectJoin } from '@/sharing/household';
import { exportChanges, exportInvite, householdCarrier, registry } from '@/sharing/carriers/registry';
import { getHousehold } from '@/sharing/repo';
import { memberJoined } from '@/i18n/compose';
import { t, tr } from '@/i18n';
import { pairingDone } from './pairingFlow';

/** How often an open invite looks for the other phone's join message, and a joiner for the sealed key. */
export const POLL_MS = 2000;
const DEMO: Pairing = { role: 'inviter', code: '482913', pendingId: '', name: 'Sara' };

/**
 * The Check the code screen's behaviour. The inviter's Yes seals the household key to the joiner (`confirmJoin`); the joiner's
 * Yes then waits for that key, tried again until it arrives. No, on either phone, sends nothing and forgets the pairing.
 * Over the share file nothing moves by itself: the joiner's reply file goes out when the screen opens (the inviter shows no
 * digits until it is opened there, so the joiner can only compare after it has been sent) and again on request.
 */
export function useJoinConfirm() {
  const router = useRouter();
  const client = useQueryClient();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const stored = usePairing((s) => s.current);
  const showToast = useOverlay((s) => s.showToast);
  const pairing = demo ? DEMO : stored;
  const [answered, setAnswered] = useState(false);
  const [replySent, setReplySent] = useState(false);
  const cancelled = useRef(false);
  const manual = !demo && !!registry.defaultCarrier()?.manual;
  const joiner = pairing?.role === 'joiner';
  /** Back without a household more: the demo, "No", an invite that lapsed. Becoming one ends in pairingDone. */
  const leave = useCallback(() => { usePairing.getState().set(null); router.replace('/settings/household'); }, [router]);

  // Nothing to confirm (the screen was opened directly): back to Sharing.
  useEffect(() => { if (!pairing) router.replace('/settings/household'); }, [pairing, router]);

  const sendReply = useCallback(async () => {
    if (!registry.defaultCarrier()?.manual) return;
    try {
      await exportChanges(getDb(), getClock()());
      setReplySent(true);
    } catch (e) {
      log.warn('share: reply file failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(tr("Couldn't make the file. Try again.", lang));
    }
  }, [lang, showToast]);

  const replyStarted = useRef(false);
  useEffect(() => {
    if (!manual || !joiner || replyStarted.current) return;
    replyStarted.current = true;
    void sendReply();
  }, [manual, joiner, sendReply]);

  // The joiner's wait for the sealed key (a file opened elsewhere in the app finishes the join as well).
  useEffect(() => {
    if (demo || !answered || !joiner) return;
    let busy = false;
    const id = setInterval(async () => {
      if (busy || cancelled.current) return;
      busy = true;
      try {
        const carrier = registry.defaultCarrier();
        if (carrier && (await finishJoin(getDb(), carrier, getClock()()))) {
          clearInterval(id);
          await pairingDone('joined', router, client);
        }
      } catch (e) {
        log.warn('share: pairing wait failed', { error: e instanceof Error ? e.name : 'error' });
      } finally {
        busy = false;
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [demo, answered, joiner, client, router]);

  async function onYes() {
    if (demo) { leave(); return showToast(memberJoined('Sara', 'Thuis', lang)); }
    try {
      const db = getDb();
      if (joiner) {
        await answerJoin(db);
        setAnswered(true);
        return;
      }
      const carrier = (await householdCarrier(db))!;
      await confirmJoin(db, pairing!.pendingId!, carrier, getClock()());
      if (carrier.manual) await exportChanges(db, getClock()()); // the welcome: the sealed key and the roster, as a file to send
      await pairingDone('added', router, client);
      showToast(memberJoined(pairing!.name ?? 'Member', (await getHousehold(db))?.name ?? '', lang));
    } catch (e) {
      if (e instanceof QrExpired) showToast(t('this-invite-expired', lang));
      else if (e instanceof HouseholdFull) showToast(tr('This household is full.', lang));
      else { log.warn('share: confirm failed', { error: e instanceof Error ? e.name : 'error' }); showToast(t('no-connection-try-again', lang)); }
      if (e instanceof QrExpired || e instanceof HouseholdFull) leave();
    }
  }

  async function onNo() {
    cancelled.current = true;
    try {
      if (!demo) {
        const db = getDb();
        if (pairing!.role === 'inviter') await rejectJoin(db, pairing!.pendingId!, (await householdCarrier(db)) ?? undefined);
        else { const c = registry.defaultCarrier(); if (c) await cancelJoin(db, c, getClock()()); } // forgets the pairing
      }
    } catch (e) {
      log.warn('share: cancel failed', { error: e instanceof Error ? e.name : 'error' });
    }
    leave();
    showToast(t('pairing-cancelled', lang));
  }

  // Over the file the question waits for the reply file: the joiner cannot compare digits the other phone has not shown yet.
  const asking = !answered && (!manual || !joiner || replySent);
  return { pairing, demo, manual, joiner, answered, asking, onYes: () => void onYes(), onNo: () => void onNo(), sendReply: () => void sendReply() };
}

/** The Add a member screen's behaviour: the invite, its countdown, the poll for the other phone and the invite as a file. */
export function useInvite() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const showToast = useOverlay((s) => s.showToast);
  const [invite, setInvite] = useState<{ qr: string; expiresAt: string } | null>(null);
  const [lapsed, setLapsed] = useState(false);
  const [left, setLeft] = useState(0);
  // The poll must not restart on every render (the countdown re-renders each second): what it calls is read from here.
  const live = useRef({ router, lang, showToast });
  live.current = { router, lang, showToast };

  const issue = useCallback(async () => {
    try {
      const r = await inviteCode(getDb(), getClock()());
      setInvite({ qr: r.qrPayload, expiresAt: r.expiresAt });
      setLapsed(false);
    } catch (e) {
      log.warn('share: invite failed', { error: e instanceof Error ? e.name : 'error' });
      useOverlay.getState().showToast(t('couldn-t-save-try-again'));
    }
  }, []);
  useEffect(() => { if (!demo) void issue(); }, [demo, issue]);

  useEffect(() => {
    if (!invite) return;
    const tick = () => {
      const s = Math.ceil((Date.parse(invite.expiresAt) - getClock()().getTime()) / 1000);
      setLeft(Math.max(0, s));
      if (s <= 0) setLapsed(true);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [invite]);

  useEffect(() => {
    if (demo || !invite || lapsed) return;
    let busy = false;
    const id = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const db = getDb();
        const carrier = await householdCarrier(db);
        const found = carrier && (await pendingJoin(db, carrier, getClock()()));
        if (found) {
          usePairing.getState().set({ role: 'inviter', code: found.code, pendingId: found.pendingId, name: found.name });
          live.current.router.replace('/settings/household/confirm');
        }
      } catch (e) {
        if (e instanceof HouseholdFull) { live.current.showToast(tr('This household is full.', live.current.lang)); live.current.router.back(); } else log.warn('share: invite poll failed', { error: e instanceof Error ? e.name : 'error' });
      } finally {
        busy = false;
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [demo, invite, lapsed]);

  const sendFile = useCallback(() => {
    if (!invite) return;
    void exportInvite(getDb(), invite.qr, getClock()()).catch((e) => {
      log.warn('share: invite file failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(tr("Couldn't make the file. Try again.", lang));
    });
  }, [invite, lang, showToast]);

  const manual = !demo && !!registry.defaultCarrier()?.manual;
  return { invite, lapsed, left, issue, sendFile, manual };
}
