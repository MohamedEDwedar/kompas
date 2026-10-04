import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { QrCode } from '@/components/QrCode';
import { DEMO_QR } from '@/data/demo/qr';
import { getDb } from '@/data/db';
import { useTheme } from '@/lib/theme';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { usePairing } from '@/state/pairing';
import { HouseholdFull, inviteCode, pendingJoin } from '@/sharing/household';
import { exportInvite, householdCarrier } from '@/sharing/carriers/registry';
import { t, tr } from '@/i18n';

/** How often the open invite looks for the other phone's join message. */
export const POLL_MS = 2000;

// prototype/parts/4d-shopping-sharing-screens.html Screen/SharingInvite and -Expired: the QR, the six-digit code and the
// invite as a file; after 10 minutes the code greys out and New invite replaces it. The code itself exists only once the
// other phone has connected (it is derived from both public keys), so a real invite shows a placeholder until then and
// moves on to Check the code. Demo: the prototype's own picture and code.
export function SharingInvite() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const demoExpired = useSession((s) => s.state) === 'expired';
  const { color, space, radius } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const [invite, setInvite] = useState<{ qr: string; expiresAt: string } | null>(null);
  const [lapsed, setLapsed] = useState(false);
  // The poll below must not restart on every render (the countdown re-renders each second): what it calls is read from here.
  const live = useRef({ router, lang, showToast });
  live.current = { router, lang, showToast };
  const expired = demo ? demoExpired : lapsed;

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

  // The countdown under the QR; the invite lapses on its own clock, not the screen's.
  const [left, setLeft] = useState(0);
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
  const countdown = demo ? '9:41' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  // The other phone's join message: when it is there, both phones show the same code and the owner compares them.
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
          live.current.router.replace('/settings/sharing/confirm');
        }
      } catch (e) {
        if (e instanceof HouseholdFull) { live.current.showToast(tr('This household is full.', live.current.lang)); live.current.router.back(); } else log.warn('share: invite poll failed', { error: e instanceof Error ? e.name : 'error' });
      } finally {
        busy = false;
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [demo, invite, lapsed]);

  return (
    <View testID={expired ? 'screen-sharing-invite-expired' : 'screen-sharing-invite'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('sharing', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('add-a-member', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{demo ? t('sara-scans-this-code-with-kompas-on-her-phone', lang) : tr('The other person scans this code with Kompas on their phone.', lang)}</Txt>
        {expired && <Banner icon="lock" tone="over" title={t('this-invite-expired', lang)} sub={t('an-invite-works-for-10-minutes', lang)} actions={[]} />}

        <Card padded={false} style={{ marginTop: 16, paddingVertical: 20, paddingHorizontal: 16, alignItems: 'center' }}>
          <View style={{ width: 232, height: 232, padding: 12, borderRadius: radius.card, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule }}>
            {(demo || invite) && <QrCode label={t('invitation-code', lang)} dim={expired} {...(demo ? { rows: DEMO_QR } : { value: invite!.qr })} />}
          </View>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, textAlign: 'center' }}>
            {expired ? t('expired-2', lang) : `${t('expires-in', lang)} `}
            {!expired && <Txt style="meta" color={color['ink-2']} textStyle={{ direction: 'ltr', writingDirection: 'ltr' }}>{countdown}</Txt>}
          </Txt>
        </Card>

        {!expired && (
          <Card padded={false} style={{ marginTop: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
            <Txt style="kicker" color={color['ink-2']}>{t('confirmation-code', lang)}</Txt>
            <LtrText style="amount-xl" textStyle={{ fontSize: 36, lineHeight: 44, letterSpacing: 2.88 }}>{demo ? '482 913' : '··· ···'}</LtrText>
            <Txt style="meta" color={color['ink-2']}>{t('both-phones-show-this-code-once-they-connect-che', lang)}</Txt>
          </Card>
        )}

        {expired
          ? <Button label={t('new-invite', lang)} variant="primary" style={{ marginTop: 16 }} onPress={() => { if (!demo) void issue(); }} />
          : <Button label={t('send-the-invite-as-a-file', lang)} variant="secondary" icon="file" style={{ marginTop: 16 }} onPress={() => { if (demo) showToast(t('invite-file-ready-to-send', lang)); else if (invite) void exportInvite(getDb(), invite.qr, getClock()()).catch((e) => { log.warn('share: invite file failed', { error: e instanceof Error ? e.name : 'error' }); showToast(tr("Couldn't make the file. Try again.", lang)); }); }} />}
        <View style={{ marginTop: 8, alignItems: 'center' }}>
          <Button label={t('cancel', lang)} variant="text" onPress={() => router.back()} />
        </View>
      </ScrollView>
    </View>
  );
}
