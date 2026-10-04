import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Card } from '../Card';
import { List } from '../List';
import { Stepper, type Unit } from '../Stepper';
import { Switch } from '../Switch';
import { useSheetSticky } from '../Sheet';
import { useTheme, categoryColor, tint, mix } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { demoItem } from '@/data/demo/listDetail';
import { useListDetail } from '@/hooks/useListDetail';
import type { ItemView } from '@/services/shopping/detail';
import { dayLabel, nameOf } from '@/lib/listText';
import { log, safeErr } from '@/lib/log';
import { SharedMarker } from '../SharedMarker';
import { markerView } from '@/sharing/markerView';
import { useClock } from '@/lib/clock';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ListItem: one item's quantity and unit, "always on this list", and
// Remove item. With the household on, the prototype also has Private and who added it: that is the sharing task's
// (over Today in the demo they are drawn as the frame has them).
function Form({ item, listId }: { item: ItemView; listId?: number }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const d = useListDetail(String(listId ?? ''));
  const [qty, setQty] = useState(item.qty);
  const [unit, setUnit] = useState<Unit | null>(item.unit);
  const [always, setAlways] = useState(item.always);
  const now = useClock();
  const [priv, setPriv] = useState(!!item.priv);
  // The Private switch and the author are for a list shared with a household (the frame's demo always shows them).
  const sharing = demo || !!d.model?.shared;
  const mv = demo ? null : markerView(item.marker, now, lang);
  const failed = (e: unknown) => { log.error('listItem failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); };

  const save = () => {
    if (demo) { closeSheet(); return showToast(tr('Saved', lang)); }
    d.update(item.id, { qty, unit, always }).then(() => (priv !== !!item.priv ? d.setItemPrivate(item.id, priv) : undefined)).then(() => { closeSheet(); showToast(tr('Saved', lang)); }, failed);
  };
  const remove = () => {
    if (demo) { closeSheet(); return showToast(tr('Item removed', lang)); }
    d.remove(item.id).then(() => { closeSheet(); showToast(tr('Item removed', lang)); }, failed);
  };
  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={save} />);

  const meta = item.lastBought ? `${tr('last bought', lang)} ${dayLabel(item.lastBought, lang)}${item.lastStore ? ` · ${item.lastStore}` : ''}` : null;
  const note = (text: string) => <Txt style="small" color={color['ink-2']}>{text}</Txt>;
  const removeButton = <Button label={tr('Remove item', lang)} variant="text" color={color.over} padding={0} onPress={remove} />;
  return (
    <>
      <Txt style="title">{nameOf(item, lang)}</Txt>
      {meta ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{meta}</Txt> : null}
      <FieldShell label={tr('Quantity', lang)}><Stepper qty={qty} unit={unit} onQty={setQty} onUnit={setUnit} /></FieldShell>
      <Card padded={false} style={{ marginTop: 16, paddingHorizontal: 16 }}>
        <List>
          {[
            <Switch key="always" value={always} onChange={setAlways} label={tr('Always on this list', lang)} sub={note(tr('Returns every time the list renews', lang))} />,
            ...(sharing ? [<Switch key="private" value={priv} onChange={setPriv} label={tr('Private', lang)} sub={note(tr('Only on this phone. Not sent to the household.', lang))} />] : []),
          ]}
        </List>
      </Card>
      {demo ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: tint(categoryColor('vers'), 0.14), alignItems: 'center', justifyContent: 'center' }}><Txt weight="600" color={mix(categoryColor('vers'), color.ink, 0.7)} textStyle={{ fontSize: 11, lineHeight: 11 }}>S</Txt></View>
            {[tr('added by', lang), 'Sara', '·', '10:24'].map((p, i) => <Txt key={i} color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{p}</Txt>)}
          </View>
          <View style={{ marginStart: 4 }}>{removeButton}</View>
        </View>
      ) : (
        <>
          {mv ? <View style={{ marginTop: 12, alignItems: 'flex-start' }}><SharedMarker m={mv} /></View> : null}
          <View style={{ marginTop: 12 }}>{removeButton}</View>
        </>
      )}
    </>
  );
}

export function ListItem({ listId, itemId }: { listId?: number; itemId?: number } = {}) {
  const demo = useSession((s) => s.demo);
  const d = useListDetail(String(listId ?? ''));
  const item = demo ? demoItem(itemId) : d.items?.find((i) => i.id === itemId);
  if (!item) return null;
  return <Form key={item.id} item={item} listId={listId} />;
}
