import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import { log } from '@/lib/log';
import { clearPendingShareUri, pendingShareUri } from '@/lib/shareOpen';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { openShareFile } from '@/hooks/pairingFlow';

// Opens a received `.kompas` file: copies it from the content:// URI into the cache and acts on what it is (src/hooks/pairingFlow.ts):
// an invite starts a join, a reply or welcome carries on a pairing, changes show the import sheet over Today (or the error sheet
// for another household's file or a damaged one). Nothing is applied until Apply.
export default function ShareOpen() {
  // Only the system's own intent names the file (app/+native-intent.tsx); a link's query string is ignored.
  const [uri] = useState(pendingShareUri);
  const router = useRouter();
  const client = useQueryClient();
  useEffect(() => {
    if (!uri) { router.replace('/'); return; }
    let alive = true;
    (async () => {
      try {
        const dir = new Directory(Paths.cache, 'share');
        if (!dir.exists) dir.create({ intermediates: true });
        const copy = new File(dir, `in-${Date.now()}.kompas`);
        new File(uri).copy(copy);
        clearPendingShareUri();
        if (!alive) return;
        // Over Today first: the sheets open over it, and the pairing screens replace it.
        router.replace('/');
        await openShareFile(copy.uri, new File(uri).name || 'share.kompas', router, useSession.getState().lang, client);
      } catch (e) {
        log.warn('share: open failed', { error: e instanceof Error ? e.name : 'error' });
        if (alive) { router.replace('/'); useOverlay.getState().openSheet('share-import-error', { name: '' }); }
      }
    })();
    return () => { alive = false; };
  }, [uri, router, client]);
  return null;
}
