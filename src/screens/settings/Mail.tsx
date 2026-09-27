import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { Txt } from '@/components/primitives/Txt';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';
import { SenderRow } from '@/components/SenderRow';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useMailSettings } from '@/hooks/useMailSettings';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { disconnectMailbox, mailConfigured, useConnectMailbox } from '@/integrations/mail/oauth';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/5b-extra-sheets.html:152 (dlg-mail): the row picker between body and actions is
// Dialog's new `children` slot (task-5-brief.md). "Gmail"/"Outlook / Microsoft 365" are literal brand
// names (no i18n id — same convention as receiptSourcesModel's store names); "Andere (IMAP)" has no
// `onclick` in the prototype, so it renders inert with just its `alleen server` value, like the
// Receipts screen's un-wired "Uitloggen".
function mailDialogProps(lang: Lang, closeDialog: () => void, showToast: (text: string) => void, connect?: { gmail: () => void; outlook: () => void }) {
  return {
    title: t('mailbox-toevoegen', lang),
    body: t('alleen-lezen-kompas-verstuurt-verplaatst-of-verw', lang),
    children: (
      <View style={{ marginVertical: 8 }}>
        <List>
          <ListRow title="Gmail" chevron onPress={() => { closeDialog(); if (connect) connect.gmail(); else showToast(t('gmail-gekoppeld-alleen-lezen', lang)); }} />
          <ListRow title="Outlook / Microsoft 365" chevron onPress={() => { closeDialog(); if (connect) connect.outlook(); else showToast(t('outlook-gekoppeld-alleen-lezen', lang)); }} />
          <ListRow title={t('andere-imap', lang)} value={t('alleen-server', lang)} />
        </List>
      </View>
    ),
    actions: [
      { label: t('annuleren', lang), variant: 'secondary' as const, onPress: closeDialog },
    ],
  };
}

// prototype/parts/5b-extra-sheets.html:153 (dlg-mail-disconnect).
function mailDisconnectDialogProps(lang: Lang, closeDialog: () => void, showToast: (text: string) => void, disconnect?: () => void) {
  return {
    title: t('mailbox-verbreken', lang),
    body: t('de-toegang-wordt-ingetrokken-en-alle-berichtverw', lang),
    actions: [
      { label: t('annuleren', lang), variant: 'secondary' as const, autofocus: true, onPress: closeDialog },
      { label: t('verbreken', lang), variant: 'danger' as const, onPress: () => { closeDialog(); if (disconnect) disconnect(); else showToast(t('mailbox-verbroken', lang)); } },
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

type ConnectFn = ReturnType<typeof useConnectMailbox>;

export function Mail() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openDialog, closeDialog } = useOverlay();
  const demo = useSession((s) => s.demo);
  const { showToast } = useOverlay();
  const demoToast = useActionToast();
  const client = useQueryClient();
  const connectGmail = useConnectMailbox('gmail_api');
  const connectOutlook = useConnectMailbox('graph');
  const mail = useMailSettings();
  if (!mail) return null;
  const mailbox = mail.mailboxes[0];

  // Phase 6c Task 3: outside demo the dialogs connect and disconnect for real (read-only OAuth, §25.2).
  const connectWith = (provider: 'gmail_api' | 'graph', run: ConnectFn, done: string) => async () => {
    if (!mailConfigured(provider)) return showToast(t('e-mail-koppelen-is-nog-niet-ingesteld', lang));
    try {
      if (await run()) { showToast(t(done, lang)); void client.invalidateQueries(); }
    } catch (e) {
      log.error('mail.connect failed', String(e));
      showToast(t('koppelen-mislukt-probeer-het-opnieuw', lang));
    }
  };
  const connect = demo ? undefined : { gmail: () => { void connectWith('gmail_api', connectGmail, 'gmail-gekoppeld-alleen-lezen')(); }, outlook: () => { void connectWith('graph', connectOutlook, 'outlook-gekoppeld-alleen-lezen')(); } };
  const disconnect = demo || mailbox?.id == null ? undefined : () => {
    disconnectMailbox(getDb(), mailbox.id!).then(() => { showToast(t('mailbox-verbroken', lang)); void client.invalidateQueries(); }, (e) => log.error('mail.disconnect failed', String(e)));
  };
  const toast = demo ? demoToast : showToast;

  return (
    <View testID="screen-settings-mail" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('e-mail-2', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('bestel-en-betaalbevestigingen-worden-aankopen-al', lang)}</Txt>

        <SectionHeader
          title={t('mailboxen', lang)}
          link={{ label: t('toevoegen', lang), onPress: () => openDialog('mail', mailDialogProps(lang, closeDialog, toast, connect)) }}
        />
        <List card>
          {/* `.row.two` (ListRow `two`); its sub is long enough at 412px to wrap onto two lines
              (design/reference/en/settings-mail.png) — ListRow's l2 wraps, like 1-head.html:222. */}
          {mailbox ? (
            <ListRow
              two
              tile={{ icon: 'chat', color: categoryColor('openstaand') }}
              title={mailbox.label}
              titleLtr
              chip={mailbox.expired ? { label: t('verlopen', lang), status: 'tight' } : { label: t('verbonden', lang), status: 'fine' }}
              sub={mailbox.sub}
              right={
                <Button
                  label={t('verbreek', lang)}
                  variant="text"
                  color={color.over}
                  onPress={() => openDialog('mail-disconnect', mailDisconnectDialogProps(lang, closeDialog, toast, disconnect))}
                />
              }
            />
          ) : (
            <MetaRow text={t('nog-niets', lang)} />
          )}
        </List>

        <SectionHeader title={t('afzenders', lang)} meta={mail.activeMeta} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <Chip variant="filter" pressed label={mail.chips.active} />
          <Chip variant="filter" label={mail.chips.proposed} onPress={() => router.push('/plan/confirm?filter=mail')} />
          <Chip variant="filter" label={mail.chips.blocked} />
        </View>
        <List card>
          {mail.senders.map((s) => (
            <SenderRow key={s.name} name={s.name} initials={s.initials} categoryKey={s.categoryKey} sub={s.sub} status="active" />
          ))}
          {/* "… N meer" under the shown senders; with no sender at all, "Nog niets". */}
          {mail.more ? <MetaRow text={mail.more} /> : mail.senders.length === 0 ? <MetaRow text={t('nog-niets', lang)} /> : null}
        </List>

        <SectionHeader title={t('privacy', lang)} />
        <Card style={{ paddingVertical: 12 }}>
          <Txt style="meta">{t('alleen-berichten-van-goedgekeurde-afzenders-word', lang)}</Txt>
        </Card>
      </ScrollView>
    </View>
  );
}
