import { goBack } from '@/navigation/goBack';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Tile } from '@/components/Tile';
import { SenderCard } from '@/components/SenderCard';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useProposedSenders } from '@/hooks/useProposedSenders';
import { useActionToast } from '@/hooks/useActionToast';
import { useBlockSender, useConfirmSender } from '@/hooks/usePlanWrites';
import { t } from '@/i18n';
import { senderAdded, sendersFound } from '@/i18n/compose';
import { log } from '@/lib/log';

// prototype/parts/4b-extra-screens.html Screen/PlanConfirm-Senders: the mail senders waiting to be added or blocked (reached from
// Inbox → E-mail → Proposed). Auto-record removed the fixed-cost and income queues; this one stays, it is a privacy choice.
export function InboxSenders() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { data: senders } = useProposedSenders();
  const toast = useOverlay((s) => s.showToast);
  const showToast = useActionToast();
  const confirmSenderMut = useConfirmSender();
  const blockSenderMut = useBlockSender();

  if (!senders) return null;

  // Phase 6c: outside demo a proposed sender is confirmed (read from now on) or blocked (never proposed again).
  const mailAction = (run: () => Promise<string>) => run().then(toast, (e) => { log.error('mail.sender failed', String(e)); toast(t('couldn-t-save-try-again', lang)); });

  return (
    <View testID="screen-settings-mail-senders" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('e-mail-2', lang), onPress: () => goBack(router, '/settings/sources/email') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
          <Tile icon="chat" color={categoryColor(CATEGORY_KEY.insurance)} />
          <Txt style="title">{sendersFound(senders.length, lang)}</Txt>
        </View>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('only-subject-and-sender-were-read-on-confirming-', lang)}</Txt>
        {senders.map((s) => (
          <SenderCard
            key={s.id}
            name={s.name}
            initials={s.initials}
            avatarKey={s.avatarKey}
            meta={s.meta}
            onAdd={() => (demo ? showToast(senderAdded(s.ordersRead, lang)) : void mailAction(() => confirmSenderMut.mutateAsync(s.id).then((r) => senderAdded(r.parsed, lang))))}
            onBlock={() => (demo ? showToast(t('sender-blocked', lang)) : void mailAction(() => blockSenderMut.mutateAsync(s.id).then(() => t('sender-blocked', lang))))}
          />
        ))}
      </ScrollView>
    </View>
  );
}
