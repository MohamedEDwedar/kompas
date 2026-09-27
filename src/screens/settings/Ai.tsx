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
import { Button } from '@/components/Button';
import { Switch } from '@/components/Switch';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useSmartAssistant } from '@/hooks/useSmartAssistant';
import { useTriageSettings } from '@/hooks/useTriageSettings';
import { log } from '@/lib/log';
import { t, tr } from '@/i18n';

// prototype/parts/4-insights-settings.html Screen/SettingsAI (Task 4b): two AI choices. "Snel sorteren" (TypeSafe
// Jev) classifies; "Slimme assistent" (the owner's model, `ai.default` via ProviderPicker) does everything else.
// The per-task and per-provider choices stay in the backend without UI.
export function Ai() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openSheet, showToast } = useOverlay();
  const triage = useTriageSettings();
  const model = useSmartAssistant();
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
  async function onUseVision() {
    if (await model.applySuggestion()) showToast(t('bonnen-lezen-ingesteld', lang));
  }
  const fail = (what: string) => (e: unknown) => log.error(`settings.ai ${what} failed`, String(e));
  const small = { fontSize: 13, lineHeight: 18, maxWidth: '48%' } as const;

  return (
    <View testID="screen-settings-ai" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('instellingen', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{tr('AI', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>
          {t('naar-typesafe-gaan-winkel-en-artikelnamen-en-voo', lang)}
        </Txt>

        {/* Snel sorteren (mail triage spec §3.3, Task 4b): the TypeSafe Jev key, the opt-in mail check (disabled
            without a key) and a one-call connection test. The demo has no key. */}
        <SectionHeader title={t('snel-sorteren-typesafe-jev', lang)} />
        <List card>
          <ListRow
            title={t('sleutel', lang)}
            right={
              <>
                {triage.masked
                  ? <LtrText style="small" color={color['ink-2']} textStyle={small} numberOfLines={1}>{triage.masked}</LtrText>
                  : <Txt style="small" color={color['ink-2']} textStyle={small} numberOfLines={1}>{t('niet-ingesteld', lang)}</Txt>}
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
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('gebruikt-voor-categorie-n-artikelen-op-bonnen-en', lang)}</Txt>
        <Button label={t('test-verbinding', lang)} variant="text" style={{ marginTop: 8 }} onPress={() => { onTest().catch(fail('test')); }} />

        {/* Slimme assistent: the model choice (ProviderPicker writes ai.default). Real data only: a model that cannot
            read receipt photos gets the provider's recommended vision model as a one-tap ai.receiptVision. */}
        <SectionHeader title={t('slimme-assistent-jouw-ai-model', lang)} />
        <List card>
          <ListRow
            title={t('aanbieder-en-model', lang)}
            right={
              <>
                <LtrText style="small" color={color['ink-2']} textStyle={small} numberOfLines={1}>{model.value}</LtrText>
                <Icon name="chev-r" color={color['ink-3']} />
              </>
            }
            onPress={() => openSheet('provider', { task: 'default' })}
          />
          {model.visionNote && (
            <ListRow
              two
              title={t('bonnen-lezen', lang)}
              sub={t('dit-model-kan-geen-bonfoto-s-lezen', lang)}
              right={model.visionNote.model ? (
                <>
                  <LtrText style="small" color={color['ink-2']} textStyle={small} numberOfLines={1}>{model.visionNote.model}</LtrText>
                  <Button label={t('gebruiken', lang)} variant="text" onPress={() => { onUseVision().catch(fail('vision')); }} />
                </>
              ) : <></>}
            />
          )}
        </List>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('gebruikt-voor-chat-uitleg-bonnen-lezen-en-e-mail', lang)}</Txt>
        {!triage.hasKey && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('zonder-typesafe-sleutel-sorteert-dit-model-ook', lang)}</Txt>}
        <Button label={t('test', lang)} variant="secondary" style={{ marginTop: 16 }} onPress={() => openSheet('ai-test')} />
      </ScrollView>
    </View>
  );
}
