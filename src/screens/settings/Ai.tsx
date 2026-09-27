import { useState } from 'react';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Icon } from '@/components/Icon';
import { Field } from '@/components/Field';
import { Button } from '@/components/Button';
import { Switch } from '@/components/Switch';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAiSettings } from '@/hooks/useSettingsDemo';
import { useTriageSettings } from '@/hooks/useTriageSettings';
import { log } from '@/lib/log';
import { t, tr } from '@/i18n';

// prototype/parts/4-insights-settings.html:229-258 Screen/SettingsAI. Only the first task row
// ("Categoriseren") carries an onclick (`openSheet('sh-provider')`) in the prototype — the other four
// are plain buttons with a chevron and no handler — so only that row opens ProviderPicker here too
// (ruling 0: reproduce, don't invent behaviour the prototype doesn't have).
export function Ai() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openSheet, showToast } = useOverlay();
  const { tasks, keyLabel, keyMasked, keyPlaceholder } = useAiSettings();
  const triage = useTriageSettings();
  // A pasted text that is not a key: nothing is stored and the section says so, until the next paste.
  const [badPaste, setBadPaste] = useState(false);

  async function onPaste() {
    const text = await Clipboard.getStringAsync().catch(() => '');
    const ok = await triage.setKey(text);
    setBadPaste(!ok);
  }
  async function onForget() {
    setBadPaste(false);
    await triage.setKey(null);
  }
  async function onTest() {
    if (!triage.hasKey) return showToast(t('plak-eerst-een-sleutel', lang));
    const r = await triage.test();
    showToast(t(r === 'ok' ? 'verbinding-werkt' : r === 'auth' ? 'sleutel-geweigerd' : 'geen-verbinding', lang));
  }
  const fail = (what: string) => (e: unknown) => log.error(`settings.ai ${what} failed`, String(e));

  return (
    <View testID="screen-settings-ai" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{tr('AI', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>
          {t('kompas-stuurt-alleen-winkelnamen-artikelnamen-en', lang)}
        </Txt>

        <SectionHeader title={t('per-taak', lang)} />
        <List card>
          {tasks.map((task, i) => (
            <ListRow
              key={task.key}
              title={task.label}
              right={
                <>
                  <LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>
                    {task.value}
                  </LtrText>
                  <Icon name="chev-r" color={color['ink-3']} />
                </>
              }
              onPress={i === 0 ? () => openSheet('provider', { task: task.key }) : undefined}
            />
          ))}
        </List>

        <SectionHeader title={t('aanbieders', lang)} />
        {/* Field's read-only box shows its value as text, so an unreadable key shows the placeholder there. */}
        <Field label={keyLabel} value={keyMasked || keyPlaceholder} readOnly ltr />
        <Button label={t('test', lang)} variant="secondary" style={{ marginTop: 16 }} onPress={() => openSheet('ai-test')} />

        {/* Mail triage spec §3.3: the TypeSafe Jev key, the opt-in mail check (disabled without a key) and a one-call
            connection test. The demo has no key. */}
        <SectionHeader title={t('snelle-e-mailcontrole-typesafe-jev', lang)} />
        <List card>
          <ListRow
            title={t('sleutel', lang)}
            right={
              <>
                {triage.masked
                  ? <LtrText style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>{triage.masked}</LtrText>
                  : <Txt style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>{t('niet-ingesteld', lang)}</Txt>}
                {triage.hasKey
                  ? <Button label={t('vergeten', lang)} variant="text" onPress={() => { onForget().catch(fail('forget')); }} />
                  : <Button label={t('plakken', lang)} variant="text" onPress={() => { onPaste().catch(fail('paste')); }} />}
              </>
            }
          />
          <Switch
            value={triage.enabled}
            disabled={!triage.hasKey}
            onChange={(on) => { triage.setEnabled(on).catch(fail('switch')); }}
            label={t('alle-e-mail-controleren-op-afspraken-en-acties', lang)}
            sub={t('afzender-onderwerp-en-het-begin-van-de-tekst-zon', lang)}
          />
        </List>
        {triage.refused && triage.hasKey && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('sleutel-geweigerd', lang)}</Txt>}
        {badPaste && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('deze-sleutel-klopt-niet', lang)}</Txt>}
        <Button label={t('test-verbinding', lang)} variant="text" style={{ marginTop: 8 }} onPress={() => { onTest().catch(fail('test')); }} />
      </ScrollView>
    </View>
  );
}
