import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Button } from '../Button';
import { Icon } from '../Icon';
import { List } from '../List';
import { ListRow } from '../ListRow';
import { useSheetSticky } from '../Sheet';
import type { IconName } from '../icons.gen';
import { categoryColor, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useSharing } from '@/hooks/useSharing';
import { registry } from '@/sharing/carriers/registry';
import { log } from '@/lib/log';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareCarrier: how changes travel. Outside demo only the enabled
// carriers are offered (the share file until Tasks 14 and 15); the demo shows the prototype's four.
const CARRIERS: Record<string, { icon: IconName; hue: string; label: string; sub: string; chip?: string }> = {
  file: { icon: 'file', hue: 'bezorgd', label: 'Share file', sub: 'Send an encrypted file with any app. No account needed.', chip: 'first' },
  drive: { icon: 'cloud', hue: 'koffie', label: 'Google Drive', sub: 'A shared folder you both pick once. Kompas only sees that folder.' },
  onedrive: { icon: 'cloud', hue: 'vers', label: 'OneDrive', sub: 'A shared folder in your OneDrive.' },
  wifi: { icon: 'wifi', hue: 'abonnementen', label: 'Same Wi-Fi', sub: 'Sync directly when both phones are on the same network.' },
};
const DEMO_IDS = ['file', 'drive', 'onedrive', 'wifi'];

export function ShareCarrier() {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const { model, setCarrier } = useSharing();
  const ids = demo ? DEMO_IDS : registry.carriers().map((c) => c.id);
  const current = model?.household?.carrier ?? 'file';
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? current;

  async function onSave() {
    try {
      if (!demo && chosen !== current) await setCarrier.mutateAsync(chosen);
      closeSheet();
      showToast(t('saved', lang));
    } catch (e) {
      log.warn('share: carrier failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('how-changes-travel', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{tr('Whatever carries the files only ever sees unreadable data.', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List autoHeight>
          {ids.map((id) => {
            const c = CARRIERS[id];
            return (
              <Press key={id} accessibilityRole="radio" accessibilityState={{ selected: id === chosen }} accessibilityLabel={tr(c.label, lang)} onPress={() => setPicked(id)}>
                <ListRow
                  two title={tr(c.label, lang)} sub={tr(c.sub, lang)} chip={c.chip ? { label: tr(c.chip, lang) } : undefined}
                  tile={{ icon: c.icon, color: categoryColor(c.hue) }}
                  right={<View style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>{id === chosen && <Icon name="check" size={20} color={color.brand} strokeWidth={2.5} />}</View>}
                />
              </Press>
            );
          })}
        </List>
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('You can use more than one. Each file carries only what the other phone has not seen.', lang)}</Txt>
    </>
  );
}
