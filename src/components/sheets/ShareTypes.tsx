import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Button } from '../Button';
import { List } from '../List';
import { ListRow } from '../ListRow';
import { SwitchTrack } from '../Switch';
import { useSheetSticky } from '../Sheet';
import { KIND_ROWS } from '../shareKinds';
import { categoryColor, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { SHARE_KINDS, useSharing, type ShareKind } from '@/hooks/useSharing';
import { kindSub, listsCount, sharedLists, wishesCount } from '@/i18n/compose';
import { log } from '@/lib/log';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareTypes: one switch per shared type (all off until switched on),
// what each includes, and what is never shared. Save stores them; turning one off only stops sending.
export function ShareTypes() {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const { model, setType } = useSharing();
  const [edit, setEdit] = useState<Partial<Record<ShareKind, boolean>>>({});
  const value = (k: ShareKind) => edit[k] ?? model?.types[k] ?? false;

  async function onSave() {
    try {
      // One after another: each write reads the stored set and writes it back, so two at once would lose one.
      if (!demo && model) for (const k of SHARE_KINDS) if (k in edit && edit[k] !== model.types[k]) await setType.mutateAsync({ type: k, on: !!edit[k] });
      closeSheet();
      showToast(t('saved', lang));
    } catch (e) {
      log.warn('share: types failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('choose-what-to-share', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{tr('Everything is off until you switch it on.', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          {KIND_ROWS.map((r) => {
            const one = r.kind === 'list' && value('list') ? (demo ? 1 : model?.counts.one) : null; // by their own switch: this one stops those and starts them again
            const count = r.counted && model ? (r.counted === 'list' ? listsCount(model.counts.list, lang) : wishesCount(model.counts.wish, lang)) : null;
            return (
              <Press key={r.kind} accessibilityRole="switch" accessibilityState={{ checked: value(r.kind) }} accessibilityLabel={tr(r.label, lang)} onPress={() => setEdit((e) => ({ ...e, [r.kind]: !value(r.kind) }))}>
                <ListRow two title={tr(r.label, lang)} sub={one ? sharedLists(one, lang) : kindSub(r.sub, count, lang)} tile={{ icon: r.icon, color: categoryColor(r.hue) }} right={<SwitchTrack value={value(r.kind)} />} />
              </Press>
            );
          })}
        </List>
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('never-shared-bank-accounts-balances-ibans-bank-r', lang)}</Txt>
    </>
  );
}
