import { useCallback, useRef } from 'react';
import { FlatList, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { goBack } from '@/navigation/goBack';
import { t } from '@/i18n';
import { useAgendaPast, useAgendaWrites } from '@/hooks/useAgenda';
import type { AgendaRow } from '@/hooks/agendaRows';
import { AgendaRowView } from './AgendaRowView';

// prototype Screen/Agenda-Past (areas/agenda-screens.html): done to-dos and past appointments, the latest first, a page at a time.
// A row opens the item's detail; a done to-do's filled ring brings it back.
export function AgendaPast() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  // The writes object is new each render; the rows' callbacks read the latest through a ref so they stay stable.
  const w = useAgendaWrites();
  const writes = useRef(w);
  writes.current = w;
  const { data, fetchNextPage } = useAgendaPast(true);
  const open = useCallback((r: AgendaRow) => { if (r.taskId != null) openSheet('agenda-detail', { id: r.taskId }); }, [openSheet]);
  const untick = useCallback((r: AgendaRow) => { if (r.taskId != null && !demo) void writes.current.setDone(r.taskId, false); }, [demo]);
  const rows = data ?? [];
  return (
    <View testID="screen-agenda-past" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('agenda', lang), onPress: () => goBack(router, '/agenda') }} />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        renderItem={({ item, index }) => <AgendaRowView r={item} index={index} count={rows.length} onOpen={open} onTick={untick} />}
        ListHeaderComponent={<Txt style="title" textStyle={{ marginTop: 4, marginBottom: 16 }}>{t('past', lang)}</Txt>}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}
        onEndReached={fetchNextPage}
      />
    </View>
  );
}
