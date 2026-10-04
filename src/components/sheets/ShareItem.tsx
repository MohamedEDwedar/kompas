import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { Card } from '../Card';
import { KvRow } from '../KvRow';
import { List } from '../List';
import { Switch } from '../Switch';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { privateKeeps } from '@/i18n/compose';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareItem: who added a shared item and who last changed it, and its
// Private switch. Every shared marker opens it (Task 13): `added` and `changed` are the markers' own facts, `onPrivate` stores
// the switch. Bare, the prototype's Sara and Mohamed.
export function ShareItem({ added = { by: 'Sara', day: '14 Sep', time: '10:24' }, changed = { by: 'Mohamed', time: '11:02' }, isPrivate = false, onPrivate }: {
  added?: { by: string; day: string; time: string };
  changed?: { by: string; time: string };
  isPrivate?: boolean;
  onPrivate?: (on: boolean) => void;
} = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const [priv, setPriv] = useState(isPrivate);
  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />);

  return (
    <>
      <Txt style="title">{t('shared-item', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          <KvRow minHeight={40} k={t('added-by', lang)} v={<Who name={added.by} day={tr(added.day, lang)} time={added.time} />} />
          <KvRow minHeight={40} k={t('last-changed-by', lang)} v={<Who name={changed.by} time={changed.time} />} />
        </List>
      </View>
      <Card padded={false} style={{ marginTop: 12, paddingHorizontal: 16 }}>
        <Switch value={priv} onChange={(v) => { setPriv(v); onPrivate?.(v); }} label={t('private', lang)} sub={<Txt style="small" color={color['ink-2']}>{t('only-on-this-phone-not-sent-to-the-household', lang)}</Txt>} />
      </Card>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{privateKeeps(added.by, lang)}</Txt>
    </>
  );
}

// The name as written, then the day, then the time (never mirrored): "Sara · 14 Sep 10:24".
function Who({ name, day, time }: { name: string; day?: string; time: string }) {
  return (
    <Txt style="body" textStyle={{ flexShrink: 1 }}>
      {`${name} · ${day ? `${day} ` : ''}`}
      <Txt textStyle={{ direction: 'ltr', writingDirection: 'ltr' }}>{time}</Txt>
    </Txt>
  );
}
