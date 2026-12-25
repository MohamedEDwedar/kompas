import { SectionHeader } from './SectionHeader';
import { List } from './List';
import { DueRow } from './DueRow';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { taskMeta } from '@/i18n/compose';
import { paymentRoute } from '@/navigation/paymentRoute';
import type { ComingUpRow } from '@/hooks/agendaRows';

// prototype ComingUp (Today, Clarity C6): the next items of the Agenda (useComingUp). Not drawn when nothing is ahead.
export function ComingUp({ rows, onOpen, onAll }: { rows: ComingUpRow[]; onOpen: (r: ComingUpRow) => void; onAll: () => void }) {
  const lang = useSession((s) => s.lang);
  if (rows.length === 0) return null;
  return (
    <>
      <SectionHeader title={t('coming-up', lang)} link={{ label: t('all', lang), onPress: onAll }} />
      <List card>
        {rows.map((r) => (
          <DueRow
            key={r.key}
            title={r.title}
            when={taskMeta([r.dateLabel, r.notice ? t('notice-deadline', lang) : r.time])}
            certainty={r.certainty && t(r.certainty, lang)}
            amount={r.amountText}
            // A calendar reminder has no page (paymentRoute), so its row is not a button.
            onPress={r.taskId != null || (r.target && paymentRoute(r.target)) ? () => onOpen(r) : undefined}
          />
        ))}
      </List>
    </>
  );
}
