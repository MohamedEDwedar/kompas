import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { FieldShell, TextField } from '../primitives/Field';
import { Segmented } from '../Segmented';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { aiSettingsModel, type AiSettingsModel } from '@/hooks/settings/ai';
import { t } from '@/i18n';
import { apiKeyFor } from '@/i18n/compose';
import { useSettingsSnapshot } from '@/hooks/useSettingsData';
import { useAiSettings } from '@/hooks/useAiSettings';
import { log } from '@/lib/log';

// prototype/parts/5b-extra-sheets.html Sheet/ProviderPicker. Task 4b: opened from Settings → AI's "Slimme assistent"
// row, it edits the one model choice (`ai.default`, title "Slimme assistent"); `task` still accepts an LlmTask for a
// hidden per-task override (title: that task's label). Provider list (controller ruling P, task-6 fix round 1): the
// prototype itself was updated to kompas-ui-spec.md §4.2's presets (config/providers.json — "the provider list is
// rendered from providers.json, so adding a preset is config, not UI") to match the app. Segment labels (ruling U,
// fix round 2): the Segmented control shows each preset's short, single-line name (`provider.short`, or the
// translated `anders` string for the one preset that has none — "Anders" is copy, not a brand name); the full
// display name still shows via the API-key field label below, same as the prototype.
export function ProviderPicker({ task = 'default' }: { task?: AiSettingsModel['tasks'][number]['key'] | 'default' } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openSheet = useOverlay((s) => s.openSheet);
  const showToast = useOverlay((s) => s.showToast);
  // Only the task labels and the provider presets (config/providers.json) are read here — neither is demo data.
  const { tasks, providers } = aiSettingsModel(lang);
  const title = task === 'default' ? t('answers', lang) : tasks.find((tk) => tk.key === task)?.label ?? t('answers', lang);

  // Outside demo the sheet opens on the saved choice, if any (the snapshot the AI screen loaded).
  const snap = useSettingsSnapshot();
  const saved = task === 'default' ? snap?.aiDefault : snap?.ai[task];
  const [providerIndex, setProviderIndex] = useState(() => Math.max(0, providers.findIndex((p) => p.id === saved?.providerId)));
  const [model, setModel] = useState(saved?.model ?? 'deepseek-chat');
  // "Anders" (custom) has no base_url of its own: the sheet asks for one (kompas-ui-spec.md §5.27 states).
  const [baseUrl, setBaseUrl] = useState(saved?.providerId === 'custom' ? saved.baseUrl ?? '' : '');
  const [errors, setErrors] = useState<{ model?: string; baseUrl?: string; key?: string }>({});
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
  // Outside demo a stored key (SecureStore, Phase 1) shows masked, e.g. "sk-••••4f2a"; otherwise the preset's hint.
  const demo = useSession((s) => s.demo);
  const ai = useAiSettings();
  const keyPlaceholder = demo && provider.id === 'deepseek' ? 'sk-••••••••••••••••4f2a' : ai.maskedKey(provider.id) ?? provider.key_hint;

  // Outside demo Opslaan goes through useAiSettings (Phase 1 Task 9): a typed key is first checked against the
  // provider's model list and only then kept in SecureStore; an empty model then takes the recommended one.
  // A rejected key or an unreachable provider keeps the sheet open with the inline `over` line.
  async function save() {
    if (demo) { closeSheet(); return showToast(t('saved', lang)); }
    // Only a usable config is stored (review I2): a model (or a key to find one with), and for "Anders" a base URL.
    const url = provider.id === 'custom' ? baseUrl.trim() : provider.base_url;
    const key = apiKey.trim() || undefined;
    const next = { model: model.trim() || key ? undefined : t('enter-a-model', lang), baseUrl: url ? undefined : t('enter-a-base-url', lang) };
    setErrors(next);
    if (next.model || next.baseUrl) return;
    try {
      const r = await ai.saveProvider({ task, providerId: provider.id, baseUrl: url, model: model.trim(), apiKey: key });
      if ('error' in r) {
        setErrors({ key: t(r.error === 'auth' ? 'key-not-accepted' : 'provider-not-reachable', lang) });
        return;
      }
      closeSheet();
      showToast(t('provider-and-model-saved', lang));
    } catch (e) {
      log.error('ai.settings save failed', e);
      closeSheet();
      showToast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(
    // prototype/parts/5b-extra-sheets.html sh-provider: `.sticky btn-row` with an inline `margin-top:0` —
    // only Sheet.tsx's 16px sticky padding-top, not the extra 16px Cash.tsx/Check.tsx's btn-row carries.
    <View testID="provider-actions" style={{ flexDirection: 'row', gap: 12, marginTop: 0 }}>
      <View style={{ flex: 1 }}>
        <Button label={t('save', lang)} variant="primary" onPress={save} />
      </View>
      <View style={{ flex: 1 }}>
        <Button label={t('test', lang)} variant="secondary" onPress={() => { closeSheet(); openSheet('ai-test'); }} />
      </View>
    </View>,
  );

  return (
    <>
      <Txt style="title">{title}</Txt>
      <FieldShell label={t('provider', lang)}>
        <Segmented options={providers.map((p) => p.short ?? t('other-2', lang))} value={providerIndex} onChange={pickProvider} />
      </FieldShell>
      <TextField testID="provider-model-input" label={t('model', lang)} value={model} onChangeText={(v) => { setModel(v); setErrors((e) => ({ ...e, model: undefined })); }} error={errors.model} ltr />
      {provider.id === 'custom' && (
        <>
          <TextField testID="provider-base-url-input" label={t('base-url', lang)} value={baseUrl} onChangeText={(v) => { setBaseUrl(v); setErrors((e) => ({ ...e, baseUrl: undefined })); }} placeholder="https://…" error={errors.baseUrl} ltr />
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{t('only-an-address-with-https-works-in-the-app', lang)}</Txt>
        </>
      )}
      {/* fix round 1 (security): `secure` is back on — a typed key must never render as plain text.
          The prototype's static "sk-••••••••••••••••4f2a" (5b-extra-sheets.html:140) becomes this
          field's `placeholder`, not its `value`, so the hint is visible until the user actually types a
          real key, at which point secureTextEntry masks it. */}
      <TextField
        testID="provider-api-key-input"
        label={apiKeyFor(provider.displayName, lang)}
        value={apiKey}
        onChangeText={(v) => { setApiKey(v); setErrors((e) => ({ ...e, key: undefined })); }}
        placeholder={keyPlaceholder}
        error={errors.key}
        ltr
        secure
      />
    </>
  );
}
