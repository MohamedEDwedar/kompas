import { useState } from 'react';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { clipboard } from '@/platform/registry';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow, RowValue } from '@/components/ListRow';
import { Button } from '@/components/Button';
import { Switch } from '@/components/Switch';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useSmartAssistant } from '@/hooks/useSmartAssistant';
import { useTranslationSettings } from '@/hooks/useTranslationSettings';
import { useTriageSettings } from '@/hooks/useTriageSettings';
import { log } from '@/lib/log';
import { t } from '@/i18n';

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
  const translation = useTranslationSettings().state ?? undefined;
  // A pasted text that is not a key: nothing is stored and the section says so, until the next paste.
  const [badPaste, setBadPaste] = useState(false);

  async function onPaste() {
    const text = await clipboard().getText().catch(() => '');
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
      <ScreenHeader back={{ label: t('settings', lang), onPress: () => goBack(router, '/settings') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('assistant', lang)}</Txt>
        {/* Oct 2026 (owner: too much text): one line; what each service receives is the "What is sent" card. */}
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('two-ai-helpers-sort-and-explain-your-money-neith', lang)}</Txt>

        {/* Snel sorteren (mail triage spec §3.3, Task 4b): the classifier's key, the opt-in mail check (disabled
            without a key) and a one-call connection test. The demo has no key. */}
        <SectionHeader title={t('sorting', lang)} />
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
            sub={t('sender-subject-and-the-first-lines-go-to-typesaf', lang)}
          />
          <ListRow title={t('test-connection', lang)} titleColor={color.brand} onPress={() => { onTest().catch(fail('test')); }} />
        </List>
        {triage.refused && triage.hasKey && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('key-refused', lang)}</Txt>}
        {badPaste && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('this-key-is-not-valid', lang)}</Txt>}
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{t('sorts-your-transactions-and-receipts', lang)}</Txt>

        {/* Slimme assistent: the model choice (ProviderPicker writes ai.default). Real data only: a model that cannot
            read receipt photos gets the provider's recommended vision model as a one-tap ai.receiptVision. */}
        <SectionHeader title={t('answers', lang)} />
        <List card>
          {/* Two lines (Oct 2026): the model name no longer cuts the label short. */}
          <ListRow two title={t('provider-and-model', lang)} sub={model.value} subLtr chevron onPress={() => openSheet('provider', { task: 'default' })} />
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
          <ListRow title={t('test-the-model', lang)} titleColor={color.brand} chevron onPress={() => openSheet('ai-test')} />
        </List>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>
          {t('answers-your-questions-in-the-assistant', lang)}{triage.hasKey ? '' : ` ${t('without-a-typesafe-key-this-model-does-the-sorti', lang)}`}
        </Txt>

        {/* Received texts in the app language: the key, the names and the switch have their own page. */}
        <SectionHeader title={t('translation', lang)} />
        <List card>
          <ListRow two title={t('google-translate', lang)} sub={t('bank-and-receipt-texts-in-your-language', lang)} value={translation && t(translation.on ? 'on-2' : 'off', lang)} chevron onPress={() => router.push('/settings/assistant/translation')} />
        </List>

        <SectionHeader title={t('what-is-sent', lang)} />
        <List card>
          <ListRow two title={t('typesafe', lang)} sub={t('shop-and-item-names-cleaned-up-descriptions-and-', lang)} />
          <ListRow two title={t('your-ai-model', lang)} sub={t('shop-and-item-names-receipt-photos-the-figures-t', lang)} />
          <ListRow two title={t('google-translate', lang)} sub={t('short-bank-and-receipt-texts-numbers-addresses-a', lang)} />
        </List>
        {/* Names of people go along: the page says so until the Assistant sends codes instead (known problems, K-1). */}
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{t('the-assistant-sends-the-names-of-people-you-pay-', lang)}</Txt>
      </ScrollView>
    </View>
  );
}
