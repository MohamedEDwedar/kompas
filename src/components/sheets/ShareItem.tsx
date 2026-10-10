import { useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { resolveLegacy } from '@/navigation/legacyRoutes';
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
import { useShareItem } from '@/hooks/useShareItem';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay, formatTime } from '@/lib/dates';
import type { SheetId } from '@/state/overlay';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareItem: who added a shared item and who last changed it, and its
// Private switch. A shared row opens it (Task 13) with its `type` and `localId`: the facts come from the row's own clocks and the
// switch is stored at once (it sends nothing). `edit` is where the row is edited, which "Edit" opens: a screen (`route`) or a
// sheet; with none the button is not shown (the demo's frame shows it and closes).
// Bare, it is the prototype's Sara and Mohamed (the demo's frame).
type Kind = Parameters<typeof useShareItem>[0];
export type ShareEdit = { route: string } | { sheet: SheetId; props?: Record<string, unknown> };
export function ShareItem({ type, localId, edit }: { type?: NonNullable<Kind>; localId?: number; edit?: ShareEdit } = {}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const now = useClock();
  const router = useRouter();
  const { closeSheet, openSheet } = useOverlay();
  const real = useShareItem(type, localId);
  const m = real.data?.marker;
  const demo = type == null || useSession.getState().demo; // the demo has no household behind it: the frame's own Sara and Mohamed
  const added = demo ? { by: 'Sara', day: '14 Sep', time: '10:24' } : { by: m?.first?.author ?? '', day: m?.first ? formatDay(amsterdamDay(new Date(m.first.at)), 'en') : '', time: m?.first ? formatTime(m.first.at, lang) : '' };
  const sameDay = !!m?.last && amsterdamDay(new Date(m.last.at)) === amsterdamDay(now);
  const changed = demo ? { by: 'Mohamed', time: '11:02' } : { by: m?.last?.author ?? '', day: m?.last && !sameDay ? formatDay(amsterdamDay(new Date(m.last.at)), 'en') : undefined, time: m?.last ? formatTime(m.last.at, lang) : '' };
  const others = demo ? ['Sara'] : real.data?.others ?? [];
  const ready = demo || !!real.data; // no empty "by" rows while the facts load
  const [local, setLocal] = useState(false);
  const priv = demo ? local : !!m?.private;
  useSheetSticky(
    <>
      <Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />
      {(demo || edit) && <Button label={t('edit', lang)} variant="text" style={{ marginTop: 8 }} onPress={() => {
        if (!edit || demo) return closeSheet();
        if ('route' in edit) { closeSheet(); router.push(resolveLegacy(edit.route) as Href); } else openSheet(edit.sheet, edit.props);
      }} />}
    </>,
  );

  return (
    <>
      <Txt style="title">{t('shared-item', lang)}</Txt>
      {ready && <>
      <View style={{ marginTop: 12 }}>
        <List>
          <KvRow minHeight={40} k={t('added-by', lang)} v={<Who name={added.by} day={added.day ? tr(added.day, lang) : undefined} time={added.time} />} />
          <KvRow minHeight={40} k={t('last-changed-by', lang)} v={<Who name={changed.by} day={'day' in changed && changed.day ? tr(changed.day, lang) : undefined} time={changed.time} />} />
        </List>
      </View>
      <Card padded={false} style={{ marginTop: 12, paddingHorizontal: 16 }}>
        <Switch value={priv} onChange={(v) => { if (demo) setLocal(v); else real.setPrivate(v); }} label={t('private', lang)} sub={<Txt style="small" color={color['ink-2']}>{t('only-on-this-phone-not-sent-to-the-household', lang)}</Txt>} />
      </Card>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{privateKeeps(others, lang, !demo)}</Txt>
      </>}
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
