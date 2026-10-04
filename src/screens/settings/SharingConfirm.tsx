import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Steps } from '@/components/Steps';
import { AvatarStack } from '@/components/MemberAvatar';
import { getDb } from '@/data/db';
import { useTheme } from '@/lib/theme';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { usePairing, type Pairing } from '@/state/pairing';
import { invalidate } from '@/hooks/queryKeys';
import { loadSharing, useSharing } from '@/hooks/useSharing';
import { confirmJoin, confirmPairing, HouseholdFull, QrExpired, rejectJoin } from '@/sharing/household';
import { householdCarrier, registry } from '@/sharing/carriers/registry';
import { getHousehold } from '@/sharing/repo';
import { memberJoined } from '@/i18n/compose';
import { POLL_MS } from './SharingInvite';
import { t, tr } from '@/i18n';

const DEMO: Pairing = { role: 'inviter', code: '482913', pendingId: '', name: 'Sara' };
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

// prototype/parts/4d-shopping-sharing-screens.html Screen/SharingConfirm: both phones show the same six digits and the owner
// says whether they match. The inviter's Yes seals the household key to the joiner (`confirmJoin`); the joiner's Yes then waits
// for that key (`confirmPairing`, tried again until it arrives). No, on either phone, sends nothing and forgets the pairing.
export function SharingConfirm() {
  const router = useRouter();
  const client = useQueryClient();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const stored = usePairing((s) => s.current);
  const { color, space } = useTheme();
  const { showToast, openSheet } = useOverlay();
  const { model } = useSharing();
  const pairing = demo ? DEMO : stored;
  const [answered, setAnswered] = useState(false);
  const cancelled = useRef(false);

  // Nothing to confirm (the screen was opened directly): back to Sharing.
  useEffect(() => { if (!pairing) router.replace('/settings/sharing'); }, [pairing, router]);

  // The joiner's wait for the sealed key: a few seconds apart, until it is there or the owner leaves.
  useEffect(() => {
    if (demo || !answered || pairing?.role !== 'joiner') return;
    let busy = false;
    const id = setInterval(async () => {
      if (busy || cancelled.current) return;
      busy = true;
      try {
        const db = getDb();
        const carrier = registry.carriers().find((c) => !c.manual);
        if (carrier && (await confirmPairing(db, pairing.code, carrier, getClock()()))) {
          clearInterval(id);
          usePairing.getState().set(null);
          await invalidate(client, 'sharingEdit');
          const me = (await loadSharing(db)).members.find((m) => m.isMe);
          router.replace('/settings/sharing');
          // The invite carried no name for this phone's owner: the member sheet is where they set it.
          if (me) openSheet('share-member', { memberId: me.id, name: me.name, hue: me.color, me: true, seen: null });
        }
      } catch (e) {
        log.warn('share: pairing wait failed', { error: e instanceof Error ? e.name : 'error' });
      } finally {
        busy = false;
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [demo, answered, pairing, client, router, openSheet]);

  if (!pairing) return null;
  const other = pairing.name ?? 'Member';
  const me = model?.members.find((m) => m.isMe);
  const stack = [{ name: me?.name ?? (demo ? 'Mohamed' : 'Member'), hue: me?.color ?? 'brand' }, ...(pairing.role === 'inviter' ? [{ name: other, hue: 'vers' }] : [])];
  const done = () => { usePairing.getState().set(null); router.replace('/settings/sharing'); };

  async function onYes() {
    if (demo) { done(); return showToast(memberJoined('Sara', 'Thuis', lang)); }
    try {
      const db = getDb();
      if (pairing!.role === 'joiner') return setAnswered(true);
      await confirmJoin(db, pairing!.pendingId!, (await householdCarrier(db))!, getClock()());
      await invalidate(client, 'sharingEdit');
      done();
      showToast(memberJoined(other, (await getHousehold(db))?.name ?? '', lang));
    } catch (e) {
      if (e instanceof QrExpired) showToast(t('this-invite-expired', lang));
      else if (e instanceof HouseholdFull) showToast(tr('This household is full.', lang));
      else { log.warn('share: confirm failed', { error: e instanceof Error ? e.name : 'error' }); showToast(t('no-connection-try-again', lang)); }
      if (e instanceof QrExpired || e instanceof HouseholdFull) done();
    }
  }

  async function onNo() {
    cancelled.current = true;
    try {
      if (!demo) {
        const db = getDb();
        if (pairing!.role === 'inviter') await rejectJoin(db, pairing!.pendingId!, (await householdCarrier(db)) ?? undefined);
        else await confirmPairing(db, '', registry.carriers().find((c) => !c.manual)!, getClock()()); // a code that cannot match forgets everything
      }
    } catch (e) {
      log.warn('share: cancel failed', { error: e instanceof Error ? e.name : 'error' });
    }
    done();
    showToast(t('pairing-cancelled', lang));
  }

  return (
    <View testID="screen-sharing-confirm" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('sharing', lang), onPress: () => { if (demo) router.back(); else void onNo(); } }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('check-the-code', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{tr('Does the other phone show the same six digits?', lang)}</Txt>
        <Card padded={false} style={{ marginTop: 16, paddingVertical: 24, paddingHorizontal: 16, alignItems: 'center' }}>
          <View style={{ marginBottom: 12 }}><AvatarStack members={stack} /></View>
          <LtrText style="amount-xl" textStyle={{ fontSize: 36, lineHeight: 44, letterSpacing: 2.88 }}>{spaced(pairing.code)}</LtrText>
        </Card>
        <View style={{ marginTop: 16 }}>
          <Steps start items={[
            { label: t('code-scanned', lang), status: 'done' },
            { label: t('keys-exchanged', lang), status: 'done' },
            { label: tr(answered ? 'Waiting for the other phone' : 'Waiting for your answer', lang), status: 'current' },
          ]} />
        </View>
        {!answered && (
          <>
            <Button label={t('yes-it-matches', lang)} variant="primary" style={{ marginTop: 24 }} onPress={() => { void onYes(); }} />
            <Button label={t('no-cancel', lang)} variant="secondary" color={color.over} style={{ marginTop: 12 }} onPress={() => { void onNo(); }} />
          </>
        )}
        {answered && <Button label={t('cancel', lang)} variant="text" style={{ marginTop: 24 }} onPress={() => { void onNo(); }} />}
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('If the digits differ, someone may be listening. Cancel and start again.', lang)}</Txt>
      </ScrollView>
    </View>
  );
}
