import { memo, type ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from '@/components/primitives/Txt';
import { ListSlice } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { SharedMarker } from '@/components/SharedMarker';
import { Chip } from '@/components/Chip';
import { Tick } from '@/components/Tick';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import type { AgendaRow } from '@/hooks/agendaRows';

// One Agenda or Past line (prototype `.row.two`): a to-do ends in its tick, a payment and an appointment in a chevron. A shared
// to-do's tile takes its author's colour; a past row is ink-3.
const TILE: Record<AgendaRow['type'], 'calendar' | 'flag' | 'bank'> = { appointment: 'calendar', todo: 'flag', payment: 'bank' };

// The frame's `.l2` is a flex row, column-gap 8, of spans with a bare " · " between them: each separator sits between two gaps.
const metaLine = (parts: string[], color: string, extra?: ReactNode) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
    {parts.flatMap((p, i) => [...(i ? [<Txt key={`s${i}`} style="meta" color={color}>·</Txt>] : []), <Txt key={`p${i}`} style="meta" color={color}>{p}</Txt>])}
    {extra}
  </View>
);

export const AgendaRowView = memo(function AgendaRowView({ r, index, count, onOpen, onTick }: { r: AgendaRow; index: number; count: number; onOpen: (r: AgendaRow) => void; onTick: (r: AgendaRow) => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const tile = {
    icon: r.outstanding ? 'tx' as const : TILE[r.type],
    color: r.marker ? (r.marker.hue === 'brand' ? color.brand : categoryColor(r.marker.hue)) : r.category ? categoryColor(r.category) : color.brand,
  };
  const chips = [...r.chips.map((label) => ({ label })), ...(r.priv ? [{ label: t('private', lang), icon: 'lock' as const }] : [])];
  const after = r.marker ? <SharedMarker m={r.marker} /> : r.mailOnly ? <Chip sm label={t('only-on-this-phone', lang)} /> : undefined;
  const right = r.tick ? <Tick testID={`agenda-tick-${r.taskId}`} checked={r.done} label={t(r.done ? 'mark-as-not-done' : 'done', lang)} onPress={() => onTick(r)} /> : undefined;
  // "Alert 09:30" is two spans too (the label, then the time), so it splits at its last space.
  const { sub: first, alert } = r;
  const at = alert ? alert.lastIndexOf(' ') : -1;
  const subNode = (
    <>
      {first || after ? metaLine(first ? first.split(' · ') : [], color['ink-2'], after) : null}
      {alert ? metaLine(at > 0 ? [alert.slice(0, at), alert.slice(at + 1)] : [alert], color['ink-2']) : null}
    </>
  );
  return (
    <ListSlice index={index} count={count}>
      <ListRow two autoDir chevron={!r.tick} tile={tile} title={r.title} titleColor={r.tone === 'past' ? color['ink-3'] : undefined} subNode={subNode}
        value={r.amount ?? undefined} chips={chips} right={right} onPress={() => onOpen(r)} />
    </ListSlice>
  );
});
