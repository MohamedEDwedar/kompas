import { memo } from 'react';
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

export const AgendaRowView = memo(function AgendaRowView({ r, index, count, onOpen, onTick }: { r: AgendaRow; index: number; count: number; onOpen: (r: AgendaRow) => void; onTick: (r: AgendaRow) => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const tile = { icon: TILE[r.type], color: r.marker ? (r.marker.hue === 'brand' ? color.brand : categoryColor(r.marker.hue)) : color.brand };
  const chips = [...r.chips.map((label) => ({ label })), ...(r.priv ? [{ label: t('private', lang), icon: 'lock' as const }] : [])];
  const after = r.marker ? <SharedMarker m={r.marker} /> : r.mailOnly ? <Chip sm label={t('only-on-this-phone', lang)} /> : undefined;
  const right = r.tick ? <Tick testID={`agenda-tick-${r.taskId}`} checked={r.done} label={t(r.done ? 'mark-as-not-done' : 'done', lang)} onPress={() => onTick(r)} /> : undefined;
  return (
    <ListSlice index={index} count={count}>
      <ListRow two autoDir chevron={!r.tick} tile={tile} title={r.title} titleColor={r.tone === 'past' ? color['ink-3'] : undefined} sub={r.alert ? `${r.sub}\n${r.alert}` : r.sub}
        value={r.amount ?? undefined} chips={chips} after={after} right={right} onPress={() => onOpen(r)} />
    </ListSlice>
  );
});
