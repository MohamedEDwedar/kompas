import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { resolveLegacy } from '@/navigation/legacyRoutes';
import { Chip } from '@/components/Chip';
import { MailSenders } from '@/components/MailSenders';
import { SectionList, View, type SectionListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { ListSlice } from '@/components/List';
import { Card } from '@/components/Card';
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
import { useAcknowledgeAlert, useAnswerQuestion, useMuteNotifications } from '@/hooks/useAlertWrites';
import type { AlertRowAction } from '@/components/AlertRow';

interface InboxSection { key: 'today' | 'earlier'; title: string; first: boolean; data: InboxAlertModel[] }
// The rows mounted before the first layout: a screenful and a bit (Performance A: the list is virtualised).
const FIRST_RENDER = 20;

interface RowHandlers {
  demo: boolean;
  press: (row: InboxAlertModel) => void;
  longPress: (() => void) | undefined;
  answer: (row: InboxAlertModel, yes: boolean) => void;
}

// One row, memoised: a new page, a toast or a sheet leaves the rows already drawn alone. `h` is stable per render of
// the screen's data (useMemo), so only the pressed row's own change re-renders it.
const InboxRow = memo(function InboxRow({ a, index, count, h }: { a: InboxAlertModel; index: number; count: number; h: RowHandlers }) {
  // A question row (Task 8b) is answered by its buttons only, so a stray tap never files it unanswered.
  const pressable = !a.actions.length && (a.link || a.toast || (!h.demo && !a.read)) ? () => h.press(a) : undefined;
  // Task 8b: a question's buttons answer it (which also files it under "Eerder").
  const actions: AlertRowAction[] | undefined = a.actions.length ? a.actions.map((x) => ({ label: x.label, testID: `alert-${a.id}-${x.key}`, onPress: () => h.answer(a, x.yes) })) : undefined;
  return (
    <ListSlice index={index} count={count} autoHeight>
      <AlertRow title={a.title} sub={a.body} time={a.time} tone={a.tone} read={a.read && !a.link} onPress={pressable} onLongPress={h.longPress} actions={actions} />
    </ListSlice>
  );
});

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
  const showToast = useOverlay((s) => s.showToast);
  const { data, fetchNextPage } = useInbox();
  const demo = useSession((s) => s.demo);
  const ack = useAcknowledgeAlert();
  const mute = useMuteNotifications();
  const answer = useAnswerQuestion();
  // Alerts | E-mail (Oct 2026): the mail senders moved here from Settings → E-mail, which links to `?tab=mail`.
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'alerts' | 'mail'>(tabParam === 'mail' ? 'mail' : 'alerts');
  useEffect(() => { if (tabParam === 'mail') setTab('mail'); }, [tabParam]);

  // Outside demo (Phase 6a Task 9) a press marks the alert read, then opens its screen; the demo keeps its
  // prototype behaviour (links and toasts only).
  // A failed write says so (the shared "Opslaan mislukt" toast) and is logged, never an unhandled rejection.
  const { mutateAsync: ackAsync } = ack;
  const { mutateAsync: muteAsync } = mute;
  const { mutateAsync: answerAsync } = answer;
  const h = useMemo<RowHandlers>(() => {
    const failed = (what: string) => (e: unknown) => { log.error(`inbox.${what} failed`, String(e)); showToast(t('couldn-t-save-try-again', lang)); };
    return {
      demo,
      press: (row) => {
        if (!demo && !row.read) ackAsync(row.id).catch(failed('acknowledge'));
        if (row.link) router.push(resolveLegacy(row.link) as Href);
        else if (row.toast) showToast(row.toast);
      },
      // §5.22: long-press mutes non-critical notifications for 24 hours.
      longPress: demo ? undefined : () => { muteAsync().then((until) => showToast(mutedUntil(formatTime(until, lang), lang)), failed('mute')); },
      answer: (row, yes) => { answerAsync({ alertId: row.id, yes }).catch(failed('answer')); },
    };
  }, [demo, lang, router, showToast, ackAsync, muteAsync, answerAsync]);

  const isEmpty = state === 'empty' || data?.length === 0;
  const sections = useMemo<InboxSection[]>(() => {
    const rows = data ?? [];
    return [
      { key: 'today', title: t('today', lang), first: true, data: rows.filter((a) => !a.read) },
      { key: 'earlier', title: t('earlier', lang), first: false, data: rows.filter((a) => a.read) },
    ];
  }, [data, lang]);

  const renderItem = useCallback<SectionListRenderItem<InboxAlertModel, InboxSection>>(({ item, index, section }) => <InboxRow a={item} index={index} count={section.data.length} h={h} />, [h]);
  // prototype/parts/4-insights-settings.html #s-inbox: the first section-header has its own inline `margin-top:20px`,
  // overriding the shared `:first-child` 8px other screens use.
  const renderSectionHeader = useCallback(({ section }: { section: InboxSection }) => <SectionHeader title={section.title} marginTop={section.first ? 20 : undefined} />, []);
  // A section without rows still draws its (empty) card, as the List did.
  const renderSectionFooter = useCallback(({ section }: { section: InboxSection }) => (section.data.length ? null : <Card><View /></Card>), []);

  return (
    <View testID={state ? `screen-inbox-${state}` : 'screen-inbox'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('today', lang), onPress: () => goBack(router, '/') }} />
      <SectionList<InboxAlertModel, InboxSection>
        testID="inbox-list"
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}
        ListHeaderComponent={(
          <>
            <Txt style="title" textStyle={{ marginTop: 4 }}>{t('inbox', lang)}</Txt>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Chip variant="filter" pressed={tab === 'alerts'} label={t('alerts', lang)} onPress={() => setTab('alerts')} />
              <Chip variant="filter" pressed={tab === 'mail'} label={t('e-mail-2', lang)} onPress={() => setTab('mail')} />
            </View>
            {tab === 'mail' ? <MailSenders /> : isEmpty && <EmptyState icon="bell" text={t('nothing-new', lang)} screen />}
          </>
        )}
        sections={tab === 'mail' || isEmpty || !data ? [] : sections}
        keyExtractor={keyOf}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        renderSectionFooter={renderSectionFooter}
        stickySectionHeadersEnabled={false}
        initialNumToRender={FIRST_RENDER}
        maxToRenderPerBatch={FIRST_RENDER}
        windowSize={11}
        onEndReached={fetchNextPage}
        onEndReachedThreshold={1}
      />
    </View>
  );
}

const keyOf = (a: InboxAlertModel) => String(a.id);
