import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Icon } from '@/components/Icon';
import { Tile } from '@/components/Tile';
import { Card } from '@/components/Card';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { AvatarStack } from '@/components/MemberAvatar';
import { MemberRow } from '@/components/MemberRow';
import { KIND_ROWS } from '@/components/shareKinds';
import type { IconName } from '@/components/icons.gen';
import { categoryColor, useTheme } from '@/lib/theme';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { fileWhen, seenWhen, useSharing, type SharingModel } from '@/hooks/useSharing';
import { registry } from '@/sharing/carriers/registry';
import { changesWaiting, lastFileText, lastSeenText, membersLine, youLeft } from '@/i18n/compose';
import { t, tr } from '@/i18n';

// prototype/parts/4d-shopping-sharing-screens.html Screen/SettingsSharing, -Empty and -Error. A real household lists the
// enabled carriers (the share file in S1); the prototype's own rows (the file and the same Wi-Fi), its problem banners
// and the shared-costs row are the design preview the demo shows. Tasks 14 and 15 feed the banners from real carriers,
// S2 turns the shared-costs row on.
const CARRIER_ROW: Record<string, { icon: IconName; hue: string; label: string }> = {
  file: { icon: 'file', hue: 'bezorgd', label: 'Share file' },
  drive: { icon: 'cloud', hue: 'bezorgd', label: 'Google Drive' },
  onedrive: { icon: 'cloud', hue: 'vers', label: 'OneDrive' },
  wifi: { icon: 'wifi', hue: 'vers', label: 'Same Wi-Fi' },
};

export function Sharing() {
  const { model } = useSharing();
  return model ? <SharingScreen model={model} /> : null;
}

function SharingScreen({ model }: { model: SharingModel }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const inErrorState = useSession((s) => s.state) === 'error';
  const demo = useSession((s) => s.demo);
  const problems = inErrorState && demo;
  // One testID per prototype frame (the route smoke and the visual gate look for `screen-<id>`).
  const id = !model.household ? 'settings-sharing-empty' : problems ? 'settings-sharing-error' : 'settings-sharing';
  return (
    <View testID={`screen-${id}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('sharing', lang)}</Txt>
        {model.household ? <Household model={model} household={model.household} /> : <NoHousehold />}
      </ScrollView>
    </View>
  );
}

function NoHousehold() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  return (
    <>
      <EmptyState icon="users" text={t('share-lists-wishes-goals-and-costs-with-the-peop', lang)} paddingTop={72} paddingBottom={0} action={{ label: t('create-a-household', lang), onPress: () => openSheet('share-create') }} />
      <View style={{ alignItems: 'center', gap: 12, paddingHorizontal: 16, marginTop: 12 }}>
        <Button label={t('join-with-a-code', lang)} variant="text" onPress={() => router.push('/settings/sharing/join')} />
        <Txt style="meta" color={color['ink-2']} textStyle={{ maxWidth: 280, textAlign: 'center' }}>{t('kompas-has-no-server-changes-travel-between-your', lang)}</Txt>
      </View>
    </>
  );
}

type CarrierRow = { id: string; value: string; icon?: IconName };

function Household({ model, household }: { model: SharingModel; household: NonNullable<SharingModel['household']> }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const problems = useSession((s) => s.state) === 'error' && demo;
  const { color } = useTheme();
  const now = useClock();
  const { openSheet, openDialog, closeDialog, showToast } = useOverlay();
  const { leave, openFile } = useSharing();
  const others = model.members.filter((m) => !m.isMe);
  const file = fileWhen(household.lastSyncAt, now);
  const waiting = demo ? 12 : model.waiting;

  const carriers: CarrierRow[] = !demo
    ? registry.carriers().map((c) => ({ id: c.id, value: c.id === 'file' ? lastFileText(file.day, file.time, lang) : '' }))
    : problems
      ? [{ id: 'drive', value: t('sign-in-expired', lang) }, { id: 'wifi', icon: 'wifi-off', value: tr('Sara is not on this network', lang) }]
      : [{ id: 'file', value: lastFileText('15 Sep', '21:14', lang) }, { id: 'wifi', value: t('ready-when-both-phones-are-home', lang) }];

  function askLeave() {
    openDialog('share-leave', {
      title: t('leave-household-2', lang),
      body: tr('You keep what you already have and get no new changes. The others get a new key.', lang),
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        {
          label: t('leave', lang), variant: 'danger',
          onPress: async () => {
            closeDialog();
            try {
              if (!demo) await leave.mutateAsync();
              showToast(youLeft(household.name, lang));
            } catch {
              showToast(t('couldn-t-save-try-again', lang));
            }
          },
        },
      ],
    });
  }

  return (
    <>
      {problems && (
        <>
          <Banner icon="lock" tone="over" title={tr("Sara's last file could not be opened.", lang)} sub={tr('It was made with an old key. Ask her to send it again.', lang)} actions={[{ label: t('details', lang), onPress: () => openSheet('share-import-error', { name: 'Sara' }) }]} />
          <Banner icon="cloud" tone="tight" title={t('google-drive-needs-you-to-sign-in-again', lang)} sub={t('nothing-is-lost-changes-wait-on-this-phone', lang)} actions={[{ label: t('sign-in', lang), onPress: () => showToast(t('opens-google-sign-in', lang)) }]} />
        </>
      )}

      <Card style={{ marginTop: 16, paddingVertical: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Tile icon="lock" color={color.brand} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt weight="600" numberOfLines={1}>{household.name}</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="lock" size={16} color={color['ink-2']} />
              <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1 }}>{membersLine(model.members.length, lang)}</Txt>
            </View>
          </View>
          <AvatarStack members={model.members.map((m) => ({ name: m.name, hue: m.color }))} />
        </View>
      </Card>

      <SectionHeader title={t('members', lang)} />
      <List card>
        {model.members.map((m) => {
          const seen = m.isMe ? null : seenWhen(m.lastSeenAt, now);
          return (
            <MemberRow
              key={m.id} name={m.name} hue={m.color}
              chip={m.isMe ? t('you', lang) : undefined}
              sub={m.isMe ? t('this-phone', lang) : lastSeenText(seen, lang)}
              onPress={() => openSheet('share-member', { memberId: m.id, name: m.name, hue: m.color, me: m.isMe, seen })}
            />
          );
        })}
        <ListRow title={t('add-a-member', lang)} tile={{ icon: 'user-plus', color: color.brand }} chevron onPress={() => router.push('/settings/sharing/invite')} />
      </List>

      <SectionHeader title={t('what-is-shared', lang)} link={{ label: t('choose', lang), onPress: () => openSheet('share-types') }} />
      <List card>
        {KIND_ROWS.map((r) => (
          <ListRow key={r.kind} title={tr(r.label, lang)} tile={{ icon: r.icon, color: categoryColor(r.hue) }} value={model.types[r.kind] ? t('on-2', lang) : t('off', lang)} chevron onPress={() => openSheet('share-types')} />
        ))}
      </List>

      <SectionHeader title={t('how-changes-travel', lang)} />
      <List card>
        {carriers.map((c) => {
          const d = CARRIER_ROW[c.id];
          return <ListRow key={c.id} title={tr(d.label, lang)} tile={{ icon: c.icon ?? d.icon, color: c.icon === 'wifi-off' ? color['ink-2'] : categoryColor(d.hue) }} value={c.value} chevron onPress={() => openSheet('share-carrier')} />;
        })}
      </List>

      <View style={{ flexDirection: 'row', gap: 12, marginTop: 20 }}>
        <View style={{ flex: 1 }}><Button label={t('send-changes', lang)} variant="primary" icon="send" onPress={() => openSheet('share-send')} /></View>
        <View style={{ flex: 1 }}>
          <Button label={t('open-a-share-file', lang)} variant="secondary" icon="file" onPress={() => { if (demo) openSheet('share-import'); else void openFile(); }} />
        </View>
      </View>
      {waiting > 0 && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>
          {changesWaiting(waiting, others.length === 1 ? others[0].name : tr('the others', lang), lang)}
        </Txt>
      )}

      {demo && (
        <>
          <SectionHeader title={t('shared-costs', lang)} />
          <List card>
            <ListRow title={t('split-and-settle-up', lang)} tile={{ icon: 'scale', color: categoryColor('sparen') }} value={`Sara ${t('owes-you', lang)} ${tr('€ 86,40', lang)}`} chevron onPress={() => showToast(t('not-available-yet', lang))} />
          </List>
        </>
      )}

      <Button label={t('leave-household', lang)} variant="text" color={color.over} padding={0} style={{ marginTop: 24 }} onPress={askLeave} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('kompas-has-no-server-changes-travel-between-your-2', lang)}</Txt>
    </>
  );
}
