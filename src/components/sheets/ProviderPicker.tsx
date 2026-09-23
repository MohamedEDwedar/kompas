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

  const [providerIndex, setProviderIndex] = useState(0);
  const [model, setModel] = useState('deepseek-chat');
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

  useSheetSticky(
    // prototype/parts/5-sheets.html's `.sticky btn-row` — Sheet.tsx's own wrapper already supplies the
    // sticky's 16px padding-top; `.btn-row{margin-top:16px}` is a second, additive 16px (Cash.tsx/Check.tsx
    // carry the same comment).
    <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
      <View style={{ flex: 1 }}>
        <Button label={t('opslaan', lang)} variant="primary" onPress={() => { closeSheet(); showToast(t('opgeslagen', lang)); }} />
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
        <Segmented options={providers.map((p) => p.short ?? t('anders', lang))} value={providerIndex} onChange={setProviderIndex} />
      </FieldShell>
      <Field label={t('model', lang)} value={model} onChange={setModel} ltr />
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
    </>
  );
}
