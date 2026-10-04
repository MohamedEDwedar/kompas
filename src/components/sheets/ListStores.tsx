import { useContext, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Avatar } from '../Avatar';
import { Button } from '../Button';
import { Card } from '../Card';
import { Chip } from '../Chip';
import { List, ListSeparatorContext } from '../List';
import { SwitchTrack } from '../Switch';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { DEMO_STORE_CHOICES } from '@/data/demo/listDetail';
import { useListDetail } from '@/hooks/useListDetail';
import { useStores } from '@/hooks/useStores';
import { useUsualStore } from '@/hooks/useUsualStore';
import { listStoreId, priceStoreLabel, priceStoreOf } from '@/integrations/prices/chains';
import { storeColorKey, storeLabel } from '@/services/shopping/storeName';
import { log, safeErr } from '@/lib/log';
import { t, tr, trName } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ListStores: the stores the list's prices are compared in, each with
// what Kompas can price there. The owner's grocers (usualStore() is the "usual" one, savings are shown against it)
// plus any store already on the list. A switch saves at once; Done closes.
const CAN: Record<string, string> = {
  ah: 'store app signed in · offers included',
  lidl: 'Lidl Plus offers · prices from the price file',
  jumbo: 'prices from the price file · sign in for the app',
};
const SHOWN = 8;
type Choice = { key: string; name: string; usual: boolean };

// A row of the card: its own `.list > * + *` border (List.tsx ownsSeparator), so a two-line sub text grows the row by that 1 px.
const ChoiceRow = Object.assign(function ChoiceRow({ c, checked, lang, onToggle }: { c: Choice; checked: boolean; lang: Lang; onToggle: (key: string) => void }) {
  const { color } = useTheme();
  const separator = useContext(ListSeparatorContext);
  const chain = priceStoreOf(c.name);
  return (
    <View testID={`store-${c.key}`} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      <Avatar tile initials={c.name.charAt(0).toUpperCase()} categoryKey={storeColorKey(c.name)} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1} textStyle={{ flexShrink: 1 }}>{trName(c.name, lang)}</Txt>
          {c.usual && <Chip sm label={tr('usual', lang)} />}
        </View>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{tr((chain && CAN[chain]) || 'price file only', lang)}</Txt>
      </View>
      <Press onPress={() => onToggle(c.key)} accessibilityRole="switch" accessibilityState={{ checked }} accessibilityLabel={c.name}><SwitchTrack value={checked} /></Press>
    </View>
  );
}, { ownsSeparator: true as const });

export function ListStores({ listId }: { listId?: number } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const d = useListDetail(String(listId ?? ''));
  const all = useStores('spend', '') ?? [];
  const usual = useUsualStore();
  const [picked, setPicked] = useState<string[] | null>(null);

  const grocers = all.filter((s) => s.categoryKey === 'boodschappen');
  const on = picked ?? (demo ? DEMO_STORE_CHOICES.filter((c) => c.on).map((c) => c.key) : d.list?.storeKeys ?? []);
  const base: Choice[] = demo
    ? DEMO_STORE_CHOICES.map((c) => ({ key: c.key, name: storeLabel(c.key), usual: c.usual }))
    : (grocers.length ? grocers : all).slice(0, SHOWN).map((s) => { const chain = priceStoreOf(s.name); return { key: listStoreId(s), name: chain ? priceStoreLabel(chain) : s.name, usual: usual != null && listStoreId({ key: usual, name: usual }) === listStoreId(s) }; })
        .filter((c, n, all) => all.findIndex((x) => x.key === c.key) === n); // two merchants of one chain are one price store
  const choices = [...base, ...on.filter((k) => !base.some((b) => b.key === k)).map((k) => ({ key: k, name: storeLabel(k, d.model?.storeNames), usual: false }))];

  const toggle = (key: string) => {
    const next = on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
    setPicked(next);
    d.setStores(next).catch((e) => { log.error('listStores failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); });
  };
  useSheetSticky(<Button label={t('done', lang)} variant="primary" onPress={closeSheet} />);

  return (
    <>
      <Txt style="title">{tr('Stores for this list', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{tr('Prices are compared in the stores you switch on.', lang)}</Txt>
      <Card padded={false} style={{ marginTop: 12, paddingHorizontal: 16 }}>
        <List>
          {choices.map((c) => <ChoiceRow key={c.key} c={c} checked={on.includes(c.key)} lang={lang} onToggle={toggle} />)}
        </List>
      </Card>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{tr('The usual store is where you spent the most in the last 3 months. Savings are shown against it.', lang)}</Txt>
    </>
  );
}
