import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { DataText } from '@/components/primitives/DataText';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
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
import { useQueryClient } from '@tanstack/react-query';
import { pickShareFile } from '@/hooks/pairingFlow';
import { fileWhen, seenWhen, useSharing, type SharingModel } from '@/hooks/useSharing';
import { useBalance } from '@/hooks/useSharingSplit';
import { sourceCents } from '@/lib/money';
import type { BalanceView } from '@/sharing/settle';
import { carrierInfo, registry } from '@/sharing/carriers/registry';
import { changesWaiting, lastFileFailed, lastFileText, lastSeenText, membersLine, needsSignIn, owesYouAmount, syncedChanges, youLeft, youOweAmount } from '@/i18n/compose';
import { useNearby } from '@/hooks/useNearby';
import { t, tr, trStored } from '@/i18n';
import type { Lang } from '@/state/session';

// prototype/parts/4d-shopping-sharing-screens.html Screen/SettingsSharing, -Empty and -Error. A real household lists the
// enabled carriers (the share file in S1); the prototype's own rows (the file and the same Wi-Fi), its problem banners
// and the shared-costs row are the design preview the demo shows. Tasks 14 and 15 feed the banners from real carriers,
// S2 turns the shared-costs row on.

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
  const problems = demo ? inErrorState : !!(model.problems.file || model.problems.carrier);
  // One testID per prototype frame (the route smoke and the visual gate look for `screen-<id>`).
  const id = !model.household ? 'settings-sharing-empty' : problems ? 'settings-sharing-error' : 'settings-sharing';
  return (
    <View testID={`screen-${id}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('household-2', lang)}</Txt>
        {model.household ? <Household model={model} household={model.household} /> : <NoHousehold />}
      </ScrollView>
    </View>
  );
}

/** The row's value: who owes what, as one sentence ("Sara owes you € 86,40", "You owe Sara € 86,40"); nothing when square or when more than one member has a balance (the screen lists them). */
export function balanceValue(v: BalanceView | null | undefined, lang: Lang): string | undefined {
  const open = v ? v.rows.filter((x) => x.cents !== 0) : [];
  if (!v || v.netted || open.length !== 1) return undefined;
  const [r] = open;
  const name = trStored(r.name, lang), amount = sourceCents(Math.abs(r.cents));
  return r.cents > 0 ? owesYouAmount(name, amount, lang) : youOweAmount(name, amount, lang);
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
        <Button label={t('join-with-a-code', lang)} variant="text" onPress={() => router.push('/settings/household/join')} />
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
  const demoProblems = useSession((s) => s.state) === 'error' && demo;
  const { color } = useTheme();
  const now = useClock();
  const client = useQueryClient();
  const { openSheet, openDialog, closeDialog, showToast } = useOverlay();
  const { leave, syncNow } = useSharing();
  const nearby = useNearby();
  const { data: balance } = useBalance();
  const others = model.members.filter((m) => !m.isMe);
  const only = others.length === 1 ? others[0] : null;
  const carrierProblem = demo ? null : model.problems.carrier;
  const fileProblem = !demo && model.problems.file;
  // The share file carries no presence: its members are shown by when their last file came.
  const manual = !demo && !!registry.carrierById(household.carrier)?.manual; // the demo is the prototype's presence frame
  const file = fileWhen(household.lastSyncAt, now);
  const waiting = demo ? 12 : model.waiting;

  const carriers: CarrierRow[] = !demo
    ? registry.carriers().map((c) => ({
      id: c.id,
      value: carrierProblem?.id === c.id ? (carrierProblem.error === 'auth' ? t('sign-in-expired', lang) : tr('folder is gone', lang)) : c.id === 'file' ? lastFileText(file.day, file.time, lang) : '',
    }))
    : demoProblems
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
              if (!demo && (await leave.mutateAsync()) === 'send') return openSheet('share-send', { leaving: household.name });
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
      {demoProblems && (
        <>
          <Banner icon="lock" tone="over" title={tr("Sara's last file could not be opened.", lang)} sub={tr('It was made with an old key. Ask her to send it again.', lang)} actions={[{ label: t('details', lang), onPress: () => openSheet('share-import-error', { name: 'Sara' }) }]} />
          <Banner icon="cloud" tone="tight" title={t('google-drive-needs-you-to-sign-in-again', lang)} sub={t('nothing-is-lost-changes-wait-on-this-phone', lang)} actions={[{ label: t('sign-in', lang), onPress: () => showToast(t('opens-google-sign-in', lang)) }]} />
        </>
      )}
      {fileProblem && (
        <Banner
          icon="lock" tone="over"
          title={only ? lastFileFailed(only.name, lang) : tr("A member's last file could not be opened.", lang)}
          sub={only ? tr('It was made with an old key. Ask her to send it again.', lang) : tr('It could not be read. Ask the sender to send it again.', lang)}
          actions={[{ label: t('details', lang), onPress: () => openSheet('share-import-error', { name: only?.name ?? '' }) }]}
        />
      )}
      {carrierProblem && (
        <Banner
          icon="cloud" tone="tight"
          title={carrierProblem.error === 'auth' ? needsSignIn(tr(carrierInfo(carrierProblem.id)?.label ?? 'The shared folder', lang), lang) : tr('The shared folder is gone.', lang)}
          sub={carrierProblem.error === 'auth' ? t('nothing-is-lost-changes-wait-on-this-phone', lang) : tr('Pick the folder again. Changes wait on this phone.', lang)}
          actions={carrierProblem.error === 'auth' ? [{ label: t('sign-in', lang), onPress: () => { void syncNow.mutateAsync().catch(() => undefined); } }] : []}
        />
      )}

      <Card style={{ marginTop: 16, paddingVertical: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Tile icon="lock" color={color.brand} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <DataText weight="600" numberOfLines={1}>{household.name}</DataText>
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
          const last = fileWhen(m.lastSeenAt, now);
          const sub = m.isMe ? t('this-phone', lang) : demoProblems ? lastFileText('yesterday', '21:14', lang) : manual ? lastFileText(last.day, last.time, lang) : lastSeenText(seen, lang);
          return (
            <MemberRow
              key={m.id} name={m.name} hue={m.color}
              chip={m.isMe ? t('you', lang) : undefined}
              sub={sub}
              onPress={() => openSheet('share-member', { memberId: m.id, name: m.name, hue: m.color, me: m.isMe, seen, file: manual ? last : undefined })}
            />
          );
        })}
        <ListRow title={t('add-a-member', lang)} tile={{ icon: 'user-plus', color: color.brand }} chevron onPress={() => router.push('/settings/household/invite')} />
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
          const d = carrierInfo(c.id)!;
          return <ListRow key={c.id} title={tr(d.label, lang)} tile={{ icon: c.icon ?? (d.icon as IconName), color: c.icon === 'wifi-off' ? color['ink-2'] : categoryColor(d.rowHue) }} value={c.value} chevron onPress={() => openSheet('share-carrier')} />;
        })}
      </List>

      {nearby.available && (
        <View style={{ marginTop: 12 }}><List card>
          <ListRow
            two title={t('sync-now-nearby', lang)} tile={{ icon: nearby.phase === 'none' ? 'wifi-off' : 'wifi', color: categoryColor('vers') }}
            sub={nearby.phase === 'searching' ? t('searching-nearby', lang) : nearby.phase === 'synced' ? syncedChanges(nearby.changes, lang) : nearby.phase === 'none' || (demoProblems && nearby.phase === 'idle') ? t('no-household-phone-found-nearby', lang) : t('phones-on-the-same-wi-fi-sync-directly', lang)}
            chevron onPress={nearby.sync}
          />
        </List></View>
      )}

      <View style={{ flexDirection: 'row', gap: 12, marginTop: 20 }}>
        <View style={{ flex: 1 }}><Button label={t('send-changes', lang)} variant="primary" icon="send" onPress={() => openSheet('share-send')} /></View>
        <View style={{ flex: 1 }}>
          <Button label={t('open-a-share-file', lang)} variant="secondary" icon="file" onPress={() => { if (demo) openSheet('share-import'); else void pickShareFile(router, lang, client); }} />
        </View>
      </View>
      {waiting > 0 && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>
          {changesWaiting(waiting, others.length === 1 ? others[0].name : tr('the others', lang), lang)}
        </Txt>
      )}

      <SectionHeader title={t('shared-costs', lang)} />
      <List card>
        <ListRow title={t('split-and-settle-up', lang)} tile={{ icon: 'scale', color: categoryColor(CATEGORY_KEY.savings) }} value={balanceValue(balance, lang)} chevron onPress={() => router.push('/plan/shared')} />
      </List>

      <Button label={t('leave-household', lang)} variant="text" color={color.over} padding={0} style={{ marginTop: 24 }} onPress={askLeave} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('kompas-has-no-server-changes-travel-between-your-2', lang)}</Txt>
    </>
  );
}
