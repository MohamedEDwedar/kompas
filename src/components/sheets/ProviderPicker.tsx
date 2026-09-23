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
import { useAiSettings, type AiSettingsModel } from '@/hooks/useSettingsDemo';
import { t } from '@/i18n';
import { apiKeyFor } from '@/i18n/compose';

// prototype/parts/5b-extra-sheets.html:132-138 Sheet/ProviderPicker, opened only from Screen/SettingsAI's
// Categoriseren row. Provider list: kompas-ui-spec.md §4.2a's presets (config/providers.json) win over
// the prototype's own segmented options (DeepSeek/OpenRouter/Ollama (LAN)/Custom) per the task-6 brief —
// see the task-6 report for the prototype-update request this difference leaves open. `task` is the
// task key the sheet was opened for (task-6-brief: `openSheet('provider', { task: 'categorise' })`);
// undefined (the `?sheet=sh-provider` visual-gate route) falls back to the first task, matching the
// prototype's only wired call site.
export function ProviderPicker({ task }: { task?: AiSettingsModel['tasks'][number]['key'] } = {}) {
  const lang = useSession((s) => s.lang);
  const { closeSheet, openSheet, showToast } = useOverlay();
  const { tasks, providers } = useAiSettings();
  const activeTask = tasks.find((tk) => tk.key === task) ?? tasks[0];

  const [providerIndex, setProviderIndex] = useState(0);
  const [model, setModel] = useState('deepseek-chat');
  const [apiKey, setApiKey] = useState('sk-••••••••••••••••4f2a');
  const provider = providers[providerIndex];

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
        <Segmented options={providers.map((p) => p.displayName)} value={providerIndex} onChange={setProviderIndex} />
      </FieldShell>
      <Field label={t('model', lang)} value={model} onChange={setModel} ltr />
      {/* prototype/parts/5b-extra-sheets.html:135 `<input value="sk-••••••••••••••••4f2a">` — a plain
          (not type="password") input; the value string is already pre-masked. Field's `secure` prop
          would apply RN's own secureTextEntry on top of that, replacing every character with a bullet
          and losing the "sk-…4f2a" hint entirely — so this stays a plain ltr text field, not `secure`. */}
      <Field label={apiKeyFor(provider.displayName, lang)} value={apiKey} onChange={setApiKey} ltr />
    </>
  );
}
