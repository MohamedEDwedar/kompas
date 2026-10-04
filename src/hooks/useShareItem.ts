import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { NO_MARKER, shareView, type Marker } from '@/sharing/markers';
import { setPrivate } from '@/sharing/repo';
import { invalidate, qk } from './queryKeys';

type Kind = Parameters<typeof setPrivate>[1];
/** Sheet/ShareItem's data: one row's marker and the household's other members, and the Private switch (it sends nothing). */
export function useShareItem(type: Kind | undefined, localId: number | undefined) {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: [qk.marker, type, localId], enabled: type != null && localId != null,
    queryFn: async (): Promise<{ marker: Marker; others: string[] }> => {
      const v = await shareView(getDb(), type!, [localId!]);
      return { marker: v.marks.get(localId!) ?? NO_MARKER, others: v.others ?? [] };
    },
  });
  const setPriv = useMutation({
    mutationFn: (on: boolean) => setPrivate(getDb(), type!, localId!, on),
    onSuccess: () => Promise.all([invalidate(client, 'setPrivate'), client.invalidateQueries({ queryKey: [qk.marker] })]),
  });
  return { data: q.data, setPrivate: (on: boolean) => setPriv.mutate(on) };
}
