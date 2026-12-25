import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { asc, isNull } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { categories, shareMembers } from '@/data/schema';
import { defaultFor, getShareDefaults, setShareDefault, type DefaultSplit } from '@/sharing/defaults';
import { getHousehold } from '@/sharing/repo';
import type { IconName } from '@/components/icons.gen';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useSession } from '@/state/session';
import { invalidate, qk } from './queryKeys';

// Settings → Household → Default share (Clarity C8): the split that a category starts with. It fills in the sheet and shares nothing; it stays on this phone.

export interface DefaultRow { key: string; label: string; split: DefaultSplit; /** Each part in whole percents, yours first; null: by income. */ ratio: string | null; icon?: IconName; hue?: string }

/** The categories with a default, in the taxonomy's order. One that is as good as half (its partner left) is still listed: the owner set it. */
export async function loadShareDefaults(db: Db): Promise<DefaultRow[]> {
  const h = await getHousehold(db);
  const defaults = h ? await getShareDefaults(db) : {};
  if (!Object.keys(defaults).length) return [];
  const members = (await db.select({ id: shareMembers.id }).from(shareMembers).where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt, shareMembers.id)).map((m) => m.id);
  const order = [h!.myMemberId, ...members.filter((id) => id !== h!.myMemberId)];
  return (await db.select({ key: categories.key, label: categories.name }).from(categories).orderBy(asc(categories.id))).flatMap((c): DefaultRow[] => {
    const split = defaults[c.key] && (defaultFor(defaults, c.key, members) ?? defaults[c.key]);
    if (!split) return [];
    const ratio = split.mode === 'income' ? null : split.mode === 'equal' ? order.map(() => Math.round(100 / order.length)).join(' / ') : order.map((id) => Math.round(split.percents[id] ?? 0)).join(' / ');
    return [{ ...c, split, ratio }];
  });
}

/** Screen/SharingDefaults and Sheet/ShareDefault: childcare 70 / 30, energy by income. */
const DEMO: DefaultRow[] = [
  { key: 'childcare', label: 'Childcare', split: { mode: 'custom', percents: { me: 70, sara: 30 } }, ratio: '70 / 30', icon: 'users', hue: CATEGORY_KEY.clothing },
  { key: 'energy', label: 'Energy', split: { mode: 'income' }, ratio: null, icon: 'zap', hue: CATEGORY_KEY.housing },
];

export function useShareDefaults() {
  const client = useQueryClient();
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { data: rows } = useQuery({ queryKey: [qk.shareDefaults, demo, state], queryFn: async () => (demo ? (state === 'empty' ? [] : DEMO) : loadShareDefaults(getDb())) });
  const write = useMutation({ mutationFn: (v: { key: string; split: DefaultSplit | null }) => setShareDefault(getDb(), v.key, v.split), onSuccess: () => invalidate(client, 'shareDefaults') });
  return { rows, set: (key: string, split: DefaultSplit | null) => write.mutateAsync({ key, split }) };
}
