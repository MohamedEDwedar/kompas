import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Avatar } from '../Avatar';
import { Button } from '../Button';
import { SearchField } from '../SearchField';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useStores } from '@/hooks/useStores';
import { useMergeStores } from '@/hooks/useStoreWrites';
import type { StoreRowView } from '@/components/StoreRow';
import { mergeAsk } from '@/i18n/compose';
import { log } from '@/lib/log';
import { t, trName } from '@/i18n';

// prototype/parts/5b-extra-sheets.html Sheet/StoreMerge (stores spec §3.3): the other stores, searchable (the list's
// own search: names and every spelling); choosing one asks "Merge Jumbo with Albert Heijn?", and Merge joins all its
// keys to this store as the owner's, for good. Bare, the demo's Albert Heijn. At most 50 rows: the search narrows.
const SHOWN = 50;

export function StoreMerge({ storeKey = 'albert heijn', name = 'Albert Heijn' }: { storeKey?: string; name?: string } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  const merge = useMergeStores();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<StoreRowView | null>(null);
  const others = (useStores('az', query) ?? []).filter((s) => s.key !== storeKey).slice(0, SHOWN);

  async function onMerge() {
    if (!chosen) return;
    closeSheet();
    if (demo) return toast(t('shops-merged', lang));
    try {
      await merge.mutateAsync({ storeKey, from: chosen.key });
      toast(t('shops-merged', lang));
    } catch (e) {
      log.error('store.merge failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(chosen ? (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ flex: 1 }}><Button label={t('merge', lang)} variant="primary" onPress={() => { void onMerge(); }} /></View>
      <View style={{ flex: 1 }}><Button label={t('cancel', lang)} variant="secondary" onPress={() => setChosen(null)} /></View>
    </View>
  ) : null);

  return (
    <>
      <Txt style="title">{t('merge-with', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('choose-the-shop-that-is-the-same-its-names-and-t', lang)}</Txt>
      {chosen ? (
        <Txt textStyle={{ marginTop: 16 }}>{mergeAsk(chosen.name, trName(name, lang), lang)}</Txt>
      ) : (
        <>
          <View style={{ marginTop: 12 }}><SearchField value={query} onChange={setQuery} placeholder={t('search-a-shop', lang)} /></View>
          <View style={{ marginTop: 8 }}>
            {others.map((s, i) => (
              <Press key={s.key} testID="store-merge-row" accessibilityRole="button" onPress={() => setChosen(s)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: color.rule }}>
                <Avatar tile initials={s.badge} categoryKey={s.categoryKey} neutral={color['ink-3']} />
                <Txt weight="500" numberOfLines={1} textStyle={{ flex: 1 }}>{s.name}</Txt>
              </Press>
            ))}
          </View>
        </>
      )}
    </>
  );
}
