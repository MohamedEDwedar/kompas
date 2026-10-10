import { useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Card } from '../Card';
import { Icon } from '../Icon';
import { IconButton } from '../IconButton';
import { List } from '../List';
import { ListRow } from '../ListRow';
import { Segmented } from '../Segmented';
import { SectionHeader } from '../SectionHeader';
import { Switch } from '../Switch';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { DEMO_SETTINGS, demoListDetail } from '@/data/demo/listDetail';
import { useListDetail } from '@/hooks/useListDetail';
import type { ListDetail } from '@/services/shopping/detail';
import type { Rhythm } from '@/data/repos/shopping';
import { addDays } from '@/lib/dates';
import { nameOf, weekdayDay } from '@/lib/listText';
import { storeShort } from '@/services/shopping/storeName';
import { log, safeErr } from '@/lib/log';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ListSettings: the name, how often the list repeats, the shopping
// day, the stores, and the items that return every time it renews; Delete list. Sharing the list with the household is the
// sharing task's (over Today in the demo the frame's switch is drawn). The prototype's "Pick a day" has no picker: a tap
// here steps through the days of the list's period and back to none.
const RHYTHMS: Rhythm[] = ['day', 'week', 'month', 'once'];

function daysOf(l: { startsOn: string; endsOn: string }): string[] {
  const out: string[] = [];
  for (let d = l.startsOn; d <= l.endsOn && out.length < 31; d = addDays(d, 1)) out.push(d);
  return out;
}

function Form({ detail, listId }: { detail: ListDetail; listId?: number }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const router = useRouter();
  const { closeSheet, openSheet, openDialog, closeDialog, showToast } = useOverlay();
  const d = useListDetail(String(listId ?? ''));
  const { list } = detail;
  const [name, setName] = useState(list.name);
  const [rhythm, setRhythm] = useState<Rhythm>(list.rhythm);
  const [day, setDay] = useState<string | null>(list.shoppingDay);
  const [household, setHousehold] = useState(true);
  const [removed, setRemoved] = useState<number[]>([]);
  const always = (demo ? DEMO_SETTINGS.always.map((n, id) => ({ id, name: n })) : detail.items.filter((i) => i.always).map((i) => ({ id: i.id, name: nameOf(i, lang) }))).filter((a) => !removed.includes(a.id));
  const failed = (e: unknown) => { log.error('listSettings failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); };

  const stepDay = () => { const days = daysOf(list); const i = day ? days.indexOf(day) : -1; setDay(i + 1 < days.length ? days[i + 1] : null); };
  /** Writes what changed; the Stores row does it too before it swaps this sheet for the stores one. */
  const persist = async () => {
    if (demo) return;
    if (name.trim() && name.trim() !== list.name) await d.rename(name.trim());
    if (rhythm !== list.rhythm) await d.setRhythm(rhythm);
    if (day !== list.shoppingDay) await d.setShoppingDay(day);
  };
  const save = () => { persist().then(() => { closeSheet(); showToast(tr('Saved', lang)); }, failed); };
  const stores = () => { persist().then(() => openSheet('list-stores', { listId }), failed); };
  const unAlways = (id: number) => { setRemoved([...removed, id]); if (!demo) d.setAlways(id, false).catch(failed); };
  // Delete list asks first (prototype Dialog dlg-list-delete, the safe choice focused): the sheet closes, the dialog opens.
  const destroy = () => {
    closeSheet();
    openDialog('list-delete', {
      title: tr('Delete this list?', lang),
      body: tr('The list and its items are removed from this phone. This cannot be undone.', lang),
      actions: [
        { label: tr('Cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        { label: tr('Delete', lang), variant: 'danger', onPress: () => { closeDialog(); d.destroy().then(() => { showToast(tr('List deleted', lang)); router.replace('/shopping' as Href); }, failed); } },
      ],
    });
  };
  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={save} />);

  return (
    <>
      <Txt style="title">{tr('List settings', lang)}</Txt>
      <TextField label={t('name', lang)} value={name} onChangeText={setName} />
      <FieldShell label={tr('Repeats', lang)}>
        <Segmented options={RHYTHMS.map((r) => t(r, lang))} value={RHYTHMS.indexOf(rhythm)} onChange={(i) => setRhythm(RHYTHMS[i])} />
      </FieldShell>
      <Card padded={false} style={{ marginTop: 16, paddingHorizontal: 16 }}>
        <List>
          {[
            <ListRow key="day" title={tr('Shopping day', lang)} value={day ? weekdayDay(day, lang) : '–'} chevron onPress={stepDay} />,
            <ListRow key="stores" title={t('stores', lang)} value={(demo ? demoListDetail(null).list.storeKeys : list.storeKeys).map((k) => storeShort(k, detail.storeNames)).join(', ')} chevron onPress={stores} />,
            ...(demo ? [<Switch key="household" value={household} onChange={setHousehold} label={tr('Share with the household', lang)} sub={<Txt style="small" color={color['ink-2']}>{tr('Sara sees and edits this list', lang)}</Txt>} />] : []),
          ]}
        </List>
      </Card>
      {always.length > 0 && (
        <>
          <SectionHeader title={tr('Always on this list', lang)} />
          <Card padded={false} style={{ paddingHorizontal: 16 }}>
            <List>
              {always.map((a) => (
                <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 }}>
                  <Icon name="repeat" color={color['ink-2']} />
                  <Txt weight="500" numberOfLines={1} textStyle={{ flex: 1, minWidth: 0 }}>{a.name}</Txt>
                  <IconButton name="x" label={tr('Remove', lang)} onPress={() => unAlways(a.id)} />
                </View>
              ))}
            </List>
          </Card>
        </>
      )}
      <View style={{ marginTop: 17 }}><Button label={tr('Delete list', lang)} variant="text" color={color.over} padding={0} onPress={destroy} /></View>
    </>
  );
}

export function ListSettings({ listId }: { listId?: number } = {}) {
  const demo = useSession((s) => s.demo);
  const d = useListDetail(String(listId ?? ''));
  const detail: ListDetail | undefined = demo ? demoListDetail(null) : d.model;
  if (!detail) return null;
  return <Form detail={detail} listId={listId} />;
}
