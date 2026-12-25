import { useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { goBack } from '@/navigation/goBack';
import { clipboard } from '@/platform/registry';
import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { HowToSteps } from '@/components/HowToSteps';
import { List } from '@/components/List';
import { ListRow, RowValue } from '@/components/ListRow';
import { LtrText } from '@/components/primitives/LtrText';
import { Txt } from '@/components/primitives/Txt';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { Switch } from '@/components/Switch';
import { useOffline } from '@/hooks/useOffline';
import { useTranslationSettings, type KeyTest } from '@/hooks/useTranslationSettings';
import { t } from '@/i18n';
import { charsUsed } from '@/i18n/compose';
import { translateConfig } from '@/integrations/translate';
import { asWritten } from '@/lib/bidi';
import { formatNumber } from '@/lib/format';
import { log, safeErr } from '@/lib/log';
import { useTheme } from '@/lib/theme';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

// prototype Screen/SettingsTranslation and its states (kompas-ui-spec.md §5.56). The Google key switches the translation of
// received texts on, but nothing is sent before a test worked with it. Without a key: what Google can read, then the names, then
// the steps, then the key. The page shows four characters of the key, and no log line holds a key or a name.
const SAYS: Record<KeyTest, string> = { ok: 'translation-works', auth: 'google-refused-check-key-and-billing', 'rate-limit': 'google-s-limit-is-reached-try-again-later', network: 'no-connection' };
const READS = ['what-a-payment-is-about-rent-a-fine-the-hospital', 'google-does-not-get-who-how-much-which-day-or-wh', 'when-a-translation-is-doubted-typesafe-and-your-', 'names-we-recognise-are-taken-out-a-name-we-do-no', 'appointments-and-to-dos-from-your-e-mail-never-g'];
const STEPS = ['open-console-cloud-google-com-in-the-browser-and', 'create-a-project-and-turn-on-billing-for-it-goog', 'search-for-cloud-translation-api-and-choose-enab', 'under-credentials-create-an-api-key-choose-restr', 'under-quotas-system-limits-of-that-api-allow-20-', 'copy-the-key-and-paste-it-here'];

export function Translation() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const frame = useSession((s) => s.state);
  const { color, space } = useTheme();
  const { openSheet, openDialog, closeDialog, showToast } = useOverlay();
  const settings = useTranslationSettings();
  const noNetwork = useOffline(!demo);
  const offline = demo ? frame === 'offline' : noNetwork;
  const [bad, setBad] = useState(false);
  const busy = useRef(false);
  const s = settings.state;

  /** One thing at a time. A failure is told, and logged without its values: an error of the database quotes what was to be written. */
  const run = (what: string, action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    action()
      .catch((e: unknown) => { log.error(`settings.translation ${what} failed`, safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); })
      .finally(() => { busy.current = false; });
  };
  const setMode = (on: boolean) => run('switch', () => settings.setMode(on ? 'mine' : 'original'));
  const test = () => run('test', async () => showToast(t(SAYS[await settings.test()], lang)));
  const paste = () => run('paste', async () => {
    if (demo) return;
    const r = await settings.paste(await clipboard().getText().catch(() => ''));
    setBad(r === 'invalid');
    if (r !== 'invalid') showToast(t(SAYS[r], lang));
  });
  const openNames = () => openSheet('translation-names');
  // The names come before the key (S-27): one Kompas does not know can go along to Google.
  const askNames = () => openDialog('translation-nonames', {
    title: t('no-names-yet', lang),
    body: t('a-name-kompas-does-not-know-can-go-along-to-goog', lang),
    actions: [
      { label: t('add', lang), variant: 'secondary', autofocus: true, onPress: () => { closeDialog(); openNames(); } },
      { label: t('skip', lang), variant: 'text', onPress: () => { closeDialog(); paste(); } },
    ],
  });
  const remove = () => openDialog('translation-remove', {
    title: t('remove-key-and-names-2', lang),
    body: t('what-is-translated-stays-new-texts-stay-as-recei', lang),
    actions: [
      { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
      { label: t('remove', lang), variant: 'danger', onPress: () => { closeDialog(); run('remove', async () => { await settings.forget(); setBad(false); showToast(t('key-and-names-removed', lang)); }); } },
    ],
  });

  // One banner at a time, the first that holds.
  const why = !s ? null : s.names === null ? 'names' : !s.masked ? null : s.key === 'refused' ? 'refused' : s.key === 'new' ? 'new' : s.usedUp ? 'limit' : offline ? 'offline' : null;
  const banner = why && (
    <Banner
      marginTop={16}
      iconColor={color.ink}
      {...{
        names: { tone: 'over' as const, icon: 'users' as const, title: t('kompas-cannot-read-your-list-of-names', lang), sub: t('nothing-is-sent-write-the-list-again-also-who-le', lang), actions: [{ label: t('write-the-list', lang), onPress: openNames }] },
        refused: { tone: 'over' as const, icon: 'lock' as const, title: t('google-refused-check-key-and-billing', lang), sub: t('nothing-is-sent-until-a-test-works-new-texts-sta', lang), actions: [{ label: t('test', lang), onPress: test }] },
        new: { tone: 'tight' as const, icon: 'lock' as const, title: t('the-key-is-not-tested-yet', lang), sub: t('nothing-is-sent-until-a-test-works-new-texts-sta', lang), actions: [{ label: t('test', lang), onPress: test }] },
        limit: { tone: 'tight' as const, icon: 'activity' as const, title: t('this-month-s-limit-is-reached', lang), sub: t('google-goes-on-next-month-until-then-your-own-ai', lang), actions: [] },
        offline: { tone: 'brand' as const, icon: 'wifi-off' as const, title: t('no-connection', lang), sub: t('new-texts-stay-as-received-kompas-translates-the', lang), actions: [] },
      }[why]}
    />
  );
  const reads = (
    <>
      <SectionHeader title={t('what-google-can-read', lang)} />
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16, gap: 10 }}>
        {READS.map((id) => <Txt key={id} style="meta">{t(id, lang)}</Txt>)}
      </Card>
    </>
  );
  const names = s && (
    <>
      <SectionHeader title={t('never-sent-for-translation', lang)} />
      {s.names?.length === 0 ? (
        <Banner tone="tight" icon="users" iconColor={color.ink} marginTop={0} title={t('no-names-yet', lang)} sub={t('add-yourself-your-family-your-children-and-peopl', lang)} actions={[{ label: t('add-names', lang), onPress: openNames }]} />
      ) : (
        <List card>
          <ListRow
            two
            title={t('names', lang)}
            subNode={s.names
              ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{asWritten(s.names.slice(0, 3).join(' · '), lang)}</Txt>
              : <Txt style="meta" color={color.over} textStyle={{ marginTop: 2 }}>{t('cannot-be-read', lang)}</Txt>}
            value={s.names ? formatNumber(s.names.length, { lang }) : undefined}
            chevron
            onPress={openNames}
          />
        </List>
      )}
      {s.household && s.names && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{t('everyone-in-your-household-is-on-the-list-alread', lang)}</Txt>}
    </>
  );
  const steps = (
    <>
      <SectionHeader title={t('how-to-get-a-key', lang)} />
      <HowToSteps steps={STEPS.map((id) => t(id, lang))} />
    </>
  );
  const key = s && (
    <>
      <SectionHeader title={t('google-key', lang)} />
      <List card>
        <ListRow
          title={t('key', lang)}
          right={
            <>
              {s.masked ? <RowValue ltr>{s.masked}</RowValue> : <RowValue>{t('not-set', lang)}</RowValue>}
              <Button label={t('paste', lang)} variant="text" onPress={s.names?.length === 0 ? askNames : paste} />
            </>
          }
        />
        {s.masked && <ListRow title={t('test-translation', lang)} titleColor={color.brand} onPress={test} />}
        {s.masked && (
          <View style={{ minHeight: 56, paddingVertical: 8, justifyContent: 'center' }}>
            <Txt style="meta">{charsUsed(s.used, translateConfig().monthlyStopChars, lang)}</Txt>
          </View>
        )}
      </List>
      {bad && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{t('this-key-is-not-valid', lang)}</Txt>}
      {s.masked && s.modelRefused !== null && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 4, marginTop: 8, marginHorizontal: 4 }}>
          <Txt style="meta" color={color.over}>{t('your-ai-model-refused-the-last-translation-check', lang)}</Txt>
          <LtrText style="meta" color={color.over}>{String(s.modelRefused)}</LtrText>
        </View>
      )}
    </>
  );
  const note = (text: string, marginTop: number, marginHorizontal: number) => <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop, marginHorizontal }}>{text}</Txt>;

  return (
    <View testID={`screen-settings-translation${!s?.masked ? '-setup' : why && why !== 'new' ? `-${why}` : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('assistant', lang), onPress: () => goBack(router, '/settings/assistant') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('translation', lang)}</Txt>
        {note(t('google-translates-your-bank-and-receipt-texts-in', lang), 4, 0)}
        {banner}
        {s && !s.masked && (
          <>
            {reads}
            {names}
            {steps}
            {note(t('google-gives-500-000-characters-a-month-free-abo', lang), 12, 0)}
            {key}
            {note(t('kompas-never-asks-for-your-google-password-or-a-', lang), 8, 4)}
          </>
        )}
        {s?.masked && (
          <>
            <View style={{ marginTop: 16 }}>
              <List card>
                <Switch value={s.mode === 'mine'} onChange={setMode} label={t('translate-bank-and-receipt-texts', lang)} sub={s.mode === 'mine' ? undefined : t('nothing-is-sent-texts-stay-as-they-came-in', lang)} />
              </List>
            </View>
            {names}
            {key}
            {note(t('kompas-stops-there-google-gives-500-000-characte', lang), 8, 4)}
            {why === 'refused' && steps}
            {reads}
            <View style={{ marginTop: 24 }}><Button label={t('remove-key-and-names', lang)} variant="text" color={color.over} padding={0} onPress={remove} /></View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
