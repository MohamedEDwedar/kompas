// Mail triage (spec §4.4, §5): the "Te doen" items. The drawer's badge counts the open ones; the demo shows the
// prototype's four made-up items.
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { countOpenTasks } from '@/data/repos/tasks';
import { useSession } from '@/state/session';

const DEMO_OPEN_TASKS = 4;

export function useOpenTaskCount(): number {
  const demo = useSession((s) => s.demo);
  const q = useQuery({ queryKey: ['tasks-open-count'], enabled: !demo, queryFn: () => countOpenTasks(getDb()) });
  return demo ? DEMO_OPEN_TASKS : q.data ?? 0;
}
