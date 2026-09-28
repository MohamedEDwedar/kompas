import { useRouter, type Href } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { AlertRow } from '@/components/AlertRow';
import { EmptyState } from '@/components/EmptyState';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useInbox, type InboxAlertModel } from '@/hooks/useInbox';
import { t } from '@/i18n';
import { mutedUntil } from '@/i18n/compose';
import { formatTime } from '@/lib/dates';
import { log } from '@/lib/log';
import { useAcknowledgeAlert, useAnswerPayLater, useMuteNotifications } from '@/hooks/useAlertWrites';
import type { AlertRowAction } from '@/components/AlertRow';

// prototype/parts/4-insights-settings.html Screen/Inbox + 4c-extra-screens.html Screen/Inbox-Empty.
// The two sections split on `read` (unacknowledged "Vandaag" vs acknowledged "Eerder" — the same field
// that drives the header bell badge, useHeaderIcons.ts); a row's DIM styling is a separate question —
// only an acknowledged alert with no link/toast is fully inert in the prototype (no onclick at all), so
// `dimmed = read && !link` reproduces bol.com/Netflix staying full-colour despite being in "Eerder".
export function Inbox() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const { showToast } = useOverlay();
  const { data } = useInbox();
  const demo = useSession((s) => s.demo);
  const ack = useAcknowledgeAlert();
  const mute = useMuteNotifications();
  const answer = useAnswerPayLater();
  const rows = data ?? [];

  const unread = rows.filter((a) => !a.read);
  const read = rows.filter((a) => a.read);

  // Outside demo (Phase 6a Task 9) a press marks the alert read, then opens its screen; the demo keeps its
  // prototype behaviour (links and toasts only).
  // A failed write says so (the shared "Opslaan mislukt" toast) and is logged, never an unhandled rejection.
  const failed = (what: string) => (e: unknown) => { log.error(`inbox.${what} failed`, String(e)); showToast(t('opslaan-mislukt-probeer-het-opnieuw', lang)); };
  function press(row: InboxAlertModel) {
    if (!demo && !row.read) ack.mutateAsync(row.id).catch(failed('acknowledge'));
    if (row.link) router.push(row.link as Href);
    else if (row.toast) showToast(row.toast);
  }
  // §5.22: long-press mutes non-critical notifications for 24 hours.
  const longPress = demo ? undefined : () => { mute.mutateAsync().then((until) => showToast(mutedUntil(formatTime(until), lang)), failed('mute')); };
  // A question row (Task 8b) is answered by its buttons only, so a stray tap never files it unanswered.
  const pressable = (a: InboxAlertModel) => (!a.actions.length && (a.link || a.toast || (!demo && !a.read)) ? () => press(a) : undefined);
  // Task 8b: the pay-later question's Yes / No answer it (which also files it under "Eerder").
  const actionsOf = (a: InboxAlertModel): AlertRowAction[] =>
    a.actions.map((x) => ({ label: x.label, testID: `alert-${a.id}-${x.key}`, onPress: () => {
      answer.mutateAsync({ alertId: a.id, yes: x.key === 'paylater-yes' }).catch(failed('answer'));
    } }));

  const isEmpty = state === 'empty' || data?.length === 0;

  return (
    <View testID={state ? `screen-inbox-${state}` : 'screen-inbox'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('vandaag', lang), onPress: () => router.push('/') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('inbox', lang)}</Txt>
        {isEmpty ? (
          <EmptyState icon="bell" text={t('niets-nieuws', lang)} screen />
        ) : (
          <>
            {/* prototype/parts/4-insights-settings.html #s-inbox: the first section-header has its own
                inline `margin-top:20px`, overriding the shared `:first-child` 8px other screens use. */}
            <SectionHeader title={t('vandaag', lang)} marginTop={20} />
            <List card autoHeight>
              {unread.map((a) => (
                <AlertRow key={a.id} title={a.title} sub={a.body} time={a.time} tone={a.tone} read={a.read && !a.link} onPress={pressable(a)} onLongPress={longPress} actions={actionsOf(a)} />
              ))}
            </List>
            <SectionHeader title={t('eerder', lang)} />
            <List card autoHeight>
              {read.map((a) => (
                <AlertRow key={a.id} title={a.title} sub={a.body} time={a.time} tone={a.tone} read={a.read && !a.link} onPress={pressable(a)} onLongPress={longPress} />
              ))}
            </List>
          </>
        )}
      </ScrollView>
    </View>
  );
}
