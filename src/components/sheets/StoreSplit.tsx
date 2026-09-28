import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Icon } from '../Icon';
import { Tile } from '../Tile';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useStoreDetail } from '@/hooks/useStoreDetail';
import { useSplitKeys } from '@/hooks/useStoreWrites';
import { log } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/5b-extra-sheets.html Sheet/StoreSplit (stores spec §3.3): the names joined to the store (one row per
// key, by its most seen spelling, with how it joined); the ticked ones become their own store again, for good. Split
// waits for a tick. The store's own name is not offered. Bare, the demo's Albert Heijn.
export function StoreSplit({ storeKey = 'albert heijn' }: { storeKey?: string } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  const view = useStoreDetail(storeKey);
  const split = useSplitKeys();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) => setTicked((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  async function onSplit() {
    closeSheet();
    if (demo) return toast(t('names-split', lang));
    try {
      await split.mutateAsync({ storeKey: view?.key ?? storeKey, keys: [...ticked] });
      toast(t('names-split', lang));
    } catch (e) {
      log.error('store.split failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('split', lang)} variant="primary" disabled={ticked.size === 0} onPress={() => { void onSplit(); }} />);

  return (
    <>
      <Txt style="title">{t('split-names', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('the-names-you-tick-become-their-own-shop-again', lang)}</Txt>
      <View style={{ marginTop: 8 }}>
        {(view?.splitRows ?? []).map((r, i) => {
          const on = ticked.has(r.key);
          return (
            <Press key={r.key} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={r.name} onPress={() => toggle(r.key)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: color.rule }}>
              <View accessible accessibilityLabel={r.iconLabel}><Tile icon={r.icon} color={color['ink-2']} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt weight="500" numberOfLines={1}>{r.name}</Txt>
                <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{r.how}</Txt>
              </View>
              <View style={{ opacity: on ? 1 : 0 }}><Icon name="check" color={color.brand} /></View>
            </Press>
          );
        })}
      </View>
    </>
  );
}
