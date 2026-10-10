import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { Txt } from '@/components/primitives/Txt';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Card } from '@/components/Card';
import { Button } from '@/components/Button';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useDisconnectMailbox, useMailSettings } from '@/hooks/useMailSettings';
import { useQueryClient } from '@tanstack/react-query';
import { mailConfigured, useConnectMailbox } from '@/integrations/mail/oauth';
import { descriptors } from '@/integrations/mail/registry';
import type { MailProviderDescriptor } from '@/integrations/mail/types';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';
import { invalidate } from '@/hooks/queryKeys';

// prototype/parts/5b-extra-sheets.html:152 (dlg-mail): the row picker between body and actions is
// Dialog's new `children` slot (task-5-brief.md). "Gmail"/"Outlook / Microsoft 365" are literal brand
// names (no i18n id — same convention as receiptSourcesModel's store names); "Andere (IMAP)" has no
// `onclick` in the prototype, so it renders inert with just its `alleen server` value, like the
// Receipts screen's un-wired "Uitloggen".
// One row per listed provider; it owns its connect hook. Outside demo, a press connects for real (read-only OAuth,
// §25.2); in demo it only toasts.
type RowProps = { d: MailProviderDescriptor; lang: Lang; demo: boolean; closeDialog: () => void; showToast: (text: string) => void; onConnected: () => void };
function MailProviderRow({ d, lang, demo, closeDialog, showToast, onConnected }: RowProps) {
  const run = useConnectMailbox(d.id);
  const connect = async () => {
    if (!mailConfigured(d.id)) return showToast(t('mail-connection-is-not-set-up-yet', lang));
    try {
      if (await run()) { if (d.connectedToastId) showToast(t(d.connectedToastId, lang)); onConnected(); }
    } catch (e) {
      log.error('mail.connect failed', String(e));
      showToast(t('connecting-failed-try-again', lang));
    }
  };
  return <ListRow title={d.rowLabel ?? d.name} chevron onPress={() => { closeDialog(); if (demo) showToast(d.connectedToastId ? t(d.connectedToastId, lang) : d.name); else void connect(); }} />;
}

function mailDialogProps(lang: Lang, demo: boolean, closeDialog: () => void, showToast: (text: string) => void, onConnected: () => void) {
  return {
    title: t('add-mailbox', lang),
    body: t('read-only-kompas-never-sends-moves-or-deletes-ma', lang),
    children: (
      <View style={{ marginVertical: 8 }}>
        <List>
          {descriptors().map((d) => <MailProviderRow key={d.id} {...{ d, lang, demo, closeDialog, showToast, onConnected }} />)}
          <ListRow title={t('other-imap', lang)} value={t('server-only', lang)} />
        </List>
      </View>
    ),
    actions: [
      { label: t('cancel', lang), variant: 'secondary' as const, onPress: closeDialog },
    ],
  };
}

// prototype/parts/5b-extra-sheets.html:153 (dlg-mail-disconnect).
function mailDisconnectDialogProps(lang: Lang, closeDialog: () => void, showToast: (text: string) => void, disconnect?: () => void) {
  return {
    title: t('disconnect-mailbox', lang),
    body: t('access-is-revoked-and-all-message-references-are', lang),
    actions: [
      { label: t('cancel', lang), variant: 'secondary' as const, autofocus: true, onPress: closeDialog },
      { label: t('disconnect-3', lang), variant: 'danger' as const, onPress: () => { closeDialog(); if (disconnect) disconnect(); else showToast(t('mailbox-disconnected', lang)); } },
    ],
  };
}

// prototype/parts/4c-extra-screens.html:159-182 (Screen/SettingsMail).
// The prototype's plain meta row inside a list card (the "… 7 meer" row).
function MetaRow({ text }: { text: string }) {
  const { color, size } = useTheme();
  return (
    <View style={{ minHeight: size.row, justifyContent: 'center' }}>
      <Txt style="meta" color={color['ink-2']}>{text}</Txt>
    </View>
  );
}

export function Mail() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const openDialog = useOverlay((s) => s.openDialog);
  const closeDialog = useOverlay((s) => s.closeDialog);
  const demo = useSession((s) => s.demo);
  const showToast = useOverlay((s) => s.showToast);
  const demoToast = useActionToast();
  const client = useQueryClient();
  const mail = useMailSettings();
  const disconnectMailbox = useDisconnectMailbox();
  if (!mail) return null;
  const mailbox = mail.mailboxes[0];

  // Phase 6c Task 3: outside demo the dialogs connect and disconnect for real (read-only OAuth, §25.2).
  const disconnect = demo || mailbox?.id == null ? undefined : () => {
    disconnectMailbox(mailbox.id!).then(() => showToast(t('mailbox-disconnected', lang)), (e) => log.error('mail.disconnect failed', String(e)));
  };
  const toast = demo ? demoToast : showToast;

  return (
    <View testID="screen-settings-mail" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('sources', lang), onPress: () => goBack(router, '/settings/sources') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('e-mail-2', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('order-and-payment-confirmations-become-purchases', lang)}</Txt>

        <SectionHeader
          title={t('mailboxes', lang)}
          link={{ label: t('add', lang), onPress: () => openDialog('mail', mailDialogProps(lang, demo, closeDialog, toast, () => { void invalidate(client, 'mailboxes'); })) }}
        />
        <List card>
          {/* `.row.two` (ListRow `two`); its sub is long enough at 412px to wrap onto two lines
              (design/reference/en/settings-mail.png) — ListRow's l2 wraps, like 1-head.html:222. */}
          {mailbox ? (
            <ListRow
              two
              tile={{ icon: 'chat', color: categoryColor(CATEGORY_KEY.outstanding) }}
              title={mailbox.label}
              titleLtr
              chip={mailbox.expired ? { label: t('expired', lang), status: 'tight' } : { label: t('connected', lang), status: 'fine' }}
              sub={mailbox.sub}
              right={
                <Button
                  label={t('disconnect-2', lang)}
                  variant="text"
                  color={color.over}
                  onPress={() => openDialog('mail-disconnect', mailDisconnectDialogProps(lang, closeDialog, toast, disconnect))}
                />
              }
            />
          ) : (
            <MetaRow text={t('nothing-yet', lang)} />
          )}
        </List>

        {/* Oct 2026 (owner): set-up only here; the senders (what was read from mail) are in Inbox → E-mail. */}
        <View style={{ marginTop: 16 }}>
          <List card>
            <ListRow title={t('senders', lang)} value={mail.activeMeta} chevron onPress={() => router.push('/inbox?tab=mail')} />
          </List>
        </View>

        <SectionHeader title={t('privacy', lang)} />
        <Card style={{ paddingVertical: 12 }}>
          <Txt style="meta">{t('only-messages-from-approved-senders-are-read-add', lang)}</Txt>
        </Card>
      </ScrollView>
    </View>
  );
}
