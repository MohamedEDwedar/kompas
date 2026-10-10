import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Steps } from '@/components/Steps';
import { AvatarStack } from '@/components/MemberAvatar';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useSharing } from '@/hooks/useSharing';
import { useJoinConfirm } from '@/hooks/usePairingFlow';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { t, tr } from '@/i18n';

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

// prototype/parts/4d-shopping-sharing-screens.html Screen/SharingConfirm: both phones show the same six digits and the owner
// says whether they match (the behaviour is src/hooks/usePairingFlow.ts useJoinConfirm).
export function SharingConfirm() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { model } = useSharing();
  const { pairing, demo, manual, joiner, answered, asking, onYes, onNo, sendReply } = useJoinConfirm();
  if (!pairing) return null;
  const other = pairing.name ?? 'Member';
  const me = model?.members.find((m) => m.isMe);
  const stack = [{ name: me?.name ?? (demo ? 'Mohamed' : 'Member'), hue: me?.color ?? 'brand' }, ...(!joiner ? [{ name: other, hue: 'vers' }] : [])];
  return (
    <View testID="screen-sharing-confirm" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('household-2', lang), onPress: () => { if (demo) goBack(router, '/settings/household'); else onNo(); } }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('check-the-code', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{tr(asking || answered || !manual || !joiner ? 'Does the other phone show the same six digits?' : 'Send the file to the other phone first. It shows the same six digits once it opens the file.', lang)}</Txt>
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
        {asking && (
          <>
            <Button label={t('yes-it-matches', lang)} variant="primary" style={{ marginTop: 24 }} onPress={onYes} />
            <Button label={t('no-cancel', lang)} variant="secondary" color={color.over} style={{ marginTop: 12 }} onPress={onNo} />
          </>
        )}
        {(answered || (!asking && joiner)) && manual && (
          <>
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 16, marginHorizontal: 4 }}>{tr('Open the file the other phone sends back to finish joining.', lang)}</Txt>
            <Button label={tr('Send the reply again', lang)} variant="secondary" style={{ marginTop: 12 }} onPress={sendReply} />
          </>
        )}
        {!asking && <Button label={t('cancel', lang)} variant="text" style={{ marginTop: 12 }} onPress={onNo} />}
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('If the digits differ, someone may be listening. Cancel and start again.', lang)}</Txt>
      </ScrollView>
    </View>
  );
}
