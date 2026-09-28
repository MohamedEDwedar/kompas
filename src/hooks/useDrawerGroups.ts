import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { log } from '@/lib/log';
import { GROUP_DEFAULT_OPEN, GROUP_ORDER, type FeatureGroup } from '@/navigation/features';
import { useSession } from '@/state/session';
import { useDemoDrawerGroups } from '@/state/drawerGroups';
import { qk } from './queryKeys';

export const DRAWER_GROUPS_SETTING = 'drawer.groups';

// A saved value is the list of open groups; anything else (an old or hand-edited row) reads as the default.
// Unknown names are dropped, and the result is in drawer order.
export function parseDrawerGroups(v: unknown): FeatureGroup[] {
  if (!Array.isArray(v)) return GROUP_DEFAULT_OPEN;
  return GROUP_ORDER.filter((g) => v.includes(g));
}

// The side navigation's open groups (task-3b-brief.md): the owner's last choice, from the setting `drawer.groups`
// (JSON list of open groups; default Overzicht, Uitgaven, Te doen & berichten). `save` updates the cache at once,
// so the drawer never waits on the write. The demo keeps its choice in memory (src/state/drawerGroups.ts).
// `ready`: the saved groups are known (read, or failed to read → the default), so the rows shown are final.
export function useDrawerGroups(): { saved: FeatureGroup[]; ready: boolean; save: (open: FeatureGroup[]) => void } {
  const demo = useSession((s) => s.demo);
  const demoOpen = useDemoDrawerGroups((s) => s.open);
  const client = useQueryClient();
  const queryKey = [qk.drawerGroups, demo];
  // Only this hook writes the setting (and updates the cache when it does), so what was read once stays true.
  const q = useQuery({ queryKey, enabled: !demo, staleTime: Infinity, gcTime: Infinity, queryFn: async () => parseDrawerGroups(await getSetting<unknown>(getDb(), DRAWER_GROUPS_SETTING)) });
  if (demo) return { saved: demoOpen ?? GROUP_DEFAULT_OPEN, ready: true, save: (open) => useDemoDrawerGroups.setState({ open }) };
  return {
    saved: q.data ?? GROUP_DEFAULT_OPEN,
    ready: q.status !== 'pending',
    save: (open) => {
      client.setQueryData(queryKey, open);
      setSetting(getDb(), DRAWER_GROUPS_SETTING, open).catch((e) => log.error('drawer.groups: save failed', { error: String(e) }));
    },
  };
}
