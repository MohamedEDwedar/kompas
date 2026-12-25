import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { QrCode } from '@/components/QrCode';
import { DEMO_QR } from '@/data/demo/qr';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useInvite } from '@/hooks/usePairingFlow';
import { inviteLink } from '@/sharing/inviteLink';
import { t, tr } from '@/i18n';

// prototype/parts/4d-shopping-sharing-screens.html Screen/SharingInvite and -Expired: the QR, the six-digit code and the
// invite as a file; after 10 minutes the code greys out and New invite replaces it. The code itself exists only once the
// other phone has connected (it is derived from both public keys), so a real invite shows a placeholder until then and
// moves on to Check the code. The QR holds the invite as a link (C8, P-14), so that the other phone's own camera can open it too; Kompas asks before it
// joins. Demo: the prototype's own picture and code.
export function SharingInvite() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const demoExpired = useSession((s) => s.state) === 'expired';
  const { color, space, radius } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const { invite, lapsed, left, issue, sendFile, manual } = useInvite();
  const expired = demo ? demoExpired : lapsed;
  const countdown = demo ? '9:41' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <View testID={expired ? 'screen-sharing-invite-expired' : 'screen-sharing-invite'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('household-2', lang), onPress: () => goBack(router, '/settings/household') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('add-a-member', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{demo ? t('sara-scans-this-code-with-kompas-on-her-phone', lang) : tr('The other person scans this code with Kompas on their phone.', lang)}</Txt>
        {expired && <Banner icon="lock" tone="over" title={t('this-invite-expired', lang)} sub={t('an-invite-works-for-10-minutes', lang)} actions={[]} />}

        <Card padded={false} style={{ marginTop: 16, paddingVertical: 20, paddingHorizontal: 16, alignItems: 'center' }}>
          <View style={{ width: 232, height: 232, padding: 12, borderRadius: radius.card, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule }}>
            {(demo || invite) && <QrCode label={t('invitation-code', lang)} dim={expired} {...(demo ? { rows: DEMO_QR } : { value: inviteLink(invite!.qr) })} />}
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
            <Txt style="meta" color={color['ink-2']}>{manual ? tr('Open the file the other phone sends to see the code.', lang) : t('both-phones-show-this-code-once-they-connect-che', lang)}</Txt>
          </Card>
        )}

        {expired
          ? <Button label={t('new-invite', lang)} variant="primary" style={{ marginTop: 16 }} onPress={() => { if (!demo) void issue(); }} />
          : <Button label={t('send-the-invite-as-a-file', lang)} variant="secondary" icon="file" style={{ marginTop: 16 }} onPress={() => { if (demo) showToast(t('invite-file-ready-to-send', lang)); else sendFile(); }} />}
        {!demo && !expired && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{tr('Send the invite only to the person you are adding, not to a household.', lang)}</Txt>}
        <View style={{ marginTop: 8, alignItems: 'center' }}>
          <Button label={t('cancel', lang)} variant="text" onPress={() => router.back()} />
        </View>
      </ScrollView>
    </View>
  );
}
