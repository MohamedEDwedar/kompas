import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { FieldShell } from '../primitives/Field';
import { Segmented } from '../Segmented';
import { Field } from '../Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { aiSettingsModel, type AiSettingsModel } from '@/hooks/useSettingsDemo';
import { t } from '@/i18n';
import { apiKeyFor } from '@/i18n/compose';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/lib/theme';
import { getDb } from '@/data/db';
import { setTaskConfig } from '@/integrations/llm/settings';
import { useSettingsSnapshot } from '@/hooks/useSettingsData';
import { log } from '@/lib/log';

// prototype/parts/5b-extra-sheets.html:132-146 Sheet/ProviderPicker, opened only from Screen/SettingsAI's
// Categoriseren row. Provider list (controller ruling P, task-6 fix round 1): the prototype itself was
// updated to kompas-ui-spec.md §4.2's presets (config/providers.json — "the provider list is rendered
// from providers.json, so adding a preset is config, not UI") to match the app. Segment labels (ruling U,
// fix round 2): the Segmented control shows each preset's short, single-line name (`provider.short`, or
// the translated `anders` string for the one preset that has none — "Anders" is copy, not a brand name);
// the full display name still shows via the API-key field label below, same as the prototype. `task` is
// the task key the sheet was opened for (task-6-brief: `openSheet('provider', { task: 'categorise' })`);
// undefined (the `?sheet=sh-provider` visual-gate route) falls back to the first task, matching the
// prototype's only wired call site.
export function ProviderPicker({ task }: { task?: AiSettingsModel['tasks'][number]['key'] } = {}) {
  const lang = useSession((s) => s.lang);
  const { closeSheet, openSheet, showToast } = useOverlay();
  // Only the task labels and the provider presets (config/providers.json) are read here — neither is demo data.
  const { tasks, providers } = aiSettingsModel(lang);
  const activeTask = tasks.find((tk) => tk.key === task) ?? tasks[0];

  // Outside demo the sheet opens on the task's saved choice, if any (the snapshot the AI screen loaded).
  const saved = useSettingsSnapshot()?.ai[activeTask.key];
  const [providerIndex, setProviderIndex] = useState(() => Math.max(0, providers.findIndex((p) => p.id === saved?.providerId)));
  const [model, setModel] = useState(saved?.model ?? 'deepseek-chat');
  // "Anders" (custom) has no base_url of its own: the sheet asks for one (kompas-ui-spec.md §5.27 states).
  const [baseUrl, setBaseUrl] = useState(saved?.providerId === 'custom' ? saved.baseUrl ?? '' : '');
  const [errors, setErrors] = useState<{ model?: string; baseUrl?: string }>({});
  // Switching provider never carries a model over (review I2). providers.json holds no model ids — only
  // `recommended` name patterns that Phase 1 matches against GET {base_url}/models — so the default is the
  // provider's saved model if it was saved for this provider, otherwise empty until one is typed.
  function pickProvider(i: number) {
    setProviderIndex(i);
    setModel(providers[i].id === saved?.providerId ? saved.model : '');
    setErrors({});
  }
  // fix round 1 (security): the field is a REAL secret input now (secureTextEntry) — it starts empty,
  // never pre-filled with the demo "saved" key, so a typed key is never rendered in clear.
  const [apiKey, setApiKey] = useState('');
  const provider = providers[providerIndex];
  // The prototype's static demo shows DeepSeek with an already-saved, pre-masked key
  // ("sk-••••••••••••••••4f2a", 5b-extra-sheets.html:140); every other preset has no saved key yet, so
  // its hint is just providers.json's own `key_hint` (fix round 1, item 2 — "the field isn't
  // DeepSeek-shaped under Google Gemini").
  // Outside demo no key is saved anywhere yet (SecureStore arrives with Phase 1), so every preset shows its
  // own hint (closeout B).
  const demo = useSession((s) => s.demo);
  const keyPlaceholder = demo && provider.id === 'deepseek' ? 'sk-••••••••••••••••4f2a' : provider.key_hint;

  // Outside demo Opslaan stores the provider and model where Phase 1's adapter reads them (`ai.<task>`,
  // TaskConfig). Secure key storage is Phase 1's (expo-secure-store, a native module not installed yet),
  // so the key is not stored and the toast names only what was saved (closeout C).
  const queryClient = useQueryClient();
  const { color } = useTheme();
  async function save() {
    if (demo) { closeSheet(); return showToast(t('opgeslagen', lang)); }
    // Only a usable config is stored (review I2): a model, and for "Anders" a base URL.
    const url = provider.id === 'custom' ? baseUrl.trim() : provider.base_url;
    const next = { model: model.trim() ? undefined : t('vul-een-model-in', lang), baseUrl: url ? undefined : t('vul-een-basis-url-in', lang) };
    setErrors(next);
    if (next.model || next.baseUrl) return;
    closeSheet();
    try {
      await setTaskConfig(getDb(), activeTask.key, { providerId: provider.id, baseUrl: url, model: model.trim() });
      await queryClient.invalidateQueries({ queryKey: ['settings-snapshot'] });
      showToast(t('aanbieder-en-model-opgeslagen', lang));
    } catch (e) {
      log.error('ai.settings save failed', e);
      showToast(t('opslaan-mislukt-probeer-het-opnieuw', lang));
    }
  }

  useSheetSticky(
    // prototype/parts/5-sheets.html's `.sticky btn-row` — Sheet.tsx's own wrapper already supplies the
    // sticky's 16px padding-top; `.btn-row{margin-top:16px}` is a second, additive 16px (Cash.tsx/Check.tsx
    // carry the same comment).
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      <View style={{ flex: 1 }}>
        <Button label={t('opslaan', lang)} variant="primary" onPress={save} />
      </View>
      <View style={{ flex: 1 }}>
        <Button label={t('test', lang)} variant="secondary" onPress={() => { closeSheet(); openSheet('ai-test'); }} />
      </View>
    </View>,
  );

  return (
    <>
      <Txt style="title">{activeTask.label}</Txt>
      <FieldShell label={t('aanbieder', lang)}>
        <Segmented options={providers.map((p) => p.short ?? t('anders', lang))} value={providerIndex} onChange={pickProvider} />
      </FieldShell>
      <Field testID="provider-model" label={t('model', lang)} value={model} onChange={(v) => { setModel(v); setErrors((e) => ({ ...e, model: undefined })); }} error={errors.model} ltr />
      {provider.id === 'custom' && (
        <Field testID="provider-base-url" label={t('basis-url', lang)} value={baseUrl} onChange={(v) => { setBaseUrl(v); setErrors((e) => ({ ...e, baseUrl: undefined })); }} placeholder="https://…" error={errors.baseUrl} ltr />
      )}
      {/* fix round 1 (security): `secure` is back on — a typed key must never render as plain text.
          The prototype's static "sk-••••••••••••••••4f2a" (5b-extra-sheets.html:140) becomes this
          field's `placeholder`, not its `value`, so the hint is visible until the user actually types a
          real key, at which point secureTextEntry masks it. */}
      <Field
        testID="provider-api-key"
        label={apiKeyFor(provider.displayName, lang)}
        value={apiKey}
        onChange={setApiKey}
        placeholder={keyPlaceholder}
        ltr
        secure
      />
      {!demo && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('de-sleutel-wordt-nog-niet-bewaard', lang)}</Txt>}
    </>
  );
}
