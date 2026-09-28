import { useState } from 'react';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow, RowValue } from '@/components/ListRow';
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
import { fastSorting } from '@/i18n/compose';
import { classifierName } from '@/integrations/classifier';

// prototype/parts/4-insights-settings.html Screen/SettingsAI (Task 4b): two AI choices. "Snel sorteren" (the
// classifier, named by config/classifier.json `displayName`: TypeSafe Jev) classifies; "Slimme assistent" (the owner's model, `ai.default` via ProviderPicker) does everything else.
// The per-task and per-provider choices stay in the backend without UI.
export function Ai() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const showToast = useOverlay((s) => s.showToast);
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
    if (!triage.hasKey) return showToast(t('paste-a-key-first', lang));
    const r = await triage.test();
    showToast(t(r === 'ok' ? 'connection-works' : r === 'auth' ? 'key-refused' : 'no-connection', lang));
  }
  async function onUseVision() {
    if (await model.applySuggestion()) showToast(t('receipt-reading-set-up', lang));
  }
  const fail = (what: string) => (e: unknown) => log.error(`settings.ai ${what} failed`, String(e));

  return (
    <View testID="screen-settings-ai" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{tr('AI', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>
          {t('typesafe-receives-shop-and-item-names-and-cleane', lang)}
        </Txt>

        {/* Snel sorteren (mail triage spec §3.3, Task 4b): the classifier's key, the opt-in mail check (disabled
            without a key) and a one-call connection test. The demo has no key. */}
        <SectionHeader title={fastSorting(classifierName(), lang)} />
        <List card>
          <ListRow
            title={t('key', lang)}
            right={
              <>
                {triage.masked
                  ? <RowValue ltr>{triage.masked}</RowValue>
                  : <RowValue>{t('not-set', lang)}</RowValue>}
                {triage.hasKey
                  ? <Button label={t('forget', lang)} variant="text" onPress={() => { onForget().catch(fail('forget')); }} />
                  : <Button label={t('paste', lang)} variant="text" onPress={() => { onPaste().catch(fail('paste')); }} />}
              </>
            }
          />
          <Switch
            value={triage.enabled}
            disabled={!triage.hasKey}
            onChange={(on) => { triage.setEnabled(on).catch(fail('switch')); }}
            label={t('check-all-mail-for-appointments-and-actions', lang)}
            sub={t('sender-subject-and-the-start-of-the-text-cleaned', lang)}
          />
        </List>
        {triage.refused && triage.hasKey && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('key-refused', lang)}</Txt>}
        {badPaste && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('this-key-is-not-valid', lang)}</Txt>}
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('used-for-categories-receipt-items-and-sorting-ma', lang)}</Txt>
        <Button label={t('test-connection', lang)} variant="text" style={{ marginTop: 8 }} onPress={() => { onTest().catch(fail('test')); }} />

        {/* Slimme assistent: the model choice (ProviderPicker writes ai.default). Real data only: a model that cannot
            read receipt photos gets the provider's recommended vision model as a one-tap ai.receiptVision. */}
        <SectionHeader title={t('smart-assistant-your-ai-model', lang)} />
        <List card>
          <ListRow
            title={t('provider-and-model', lang)}
            right={
              <>
                <RowValue ltr>{model.value}</RowValue>
                <Icon name="chev-r" color={color['ink-3']} />
              </>
            }
            onPress={() => openSheet('provider', { task: 'default' })}
          />
          {model.visionNote && (
            <ListRow
              two
              title={t('read-receipts', lang)}
              sub={t('this-model-can-t-read-receipt-photos', lang)}
              right={model.visionNote.model ? (
                <>
                  <RowValue ltr>{model.visionNote.model}</RowValue>
                  <Button label={t('use', lang)} variant="text" onPress={() => { onUseVision().catch(fail('vision')); }} />
                </>
              ) : <></>}
            />
          )}
        </List>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('used-for-chat-explanations-reading-receipts-and-', lang)}</Txt>
        {!triage.hasKey && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('without-a-typesafe-key-this-model-does-the-sorti', lang)}</Txt>}
        <Button label={t('test', lang)} variant="secondary" style={{ marginTop: 16 }} onPress={() => openSheet('ai-test')} />
      </ScrollView>
    </View>
  );
}
