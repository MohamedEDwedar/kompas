import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Directory, File, Paths } from 'expo-file-system';
import { getDb } from '@/data/db';
import { log } from '@/lib/log';
import { useOverlay } from '@/state/overlay';
import { previewFile } from '@/sharing/carriers/registry';

// Opens a received `.kompas` file: copies it from the content:// URI into the cache, reads what it holds, and shows the
// import sheet over Today (or the error sheet for another household's file or a damaged one). Nothing is applied until Apply.
export default function ShareOpen() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  const router = useRouter();
  useEffect(() => {
    if (!uri) { router.replace('/'); return; }
    let alive = true;
    (async () => {
      const { openSheet } = useOverlay.getState();
      try {
        const dir = new Directory(Paths.cache, 'share');
        if (!dir.exists) dir.create({ intermediates: true });
        const copy = new File(dir, `in-${Date.now()}.kompas`);
        new File(uri).copy(copy);
        const p = await previewFile(await getDb(), copy.uri);
        if (!alive) return;
        router.replace('/');
        if ('error' in p) openSheet('share-import-error', { name: '' });
        else openSheet('share-import', { uri: copy.uri, name: p.names[0] ?? '', fileName: new File(uri).name || 'share.kompas', size: p.size, rows: p.rows });
      } catch (e) {
        log.warn('share: open failed', { error: e instanceof Error ? e.name : 'error' });
        if (alive) { router.replace('/'); openSheet('share-import-error', { name: '' }); }
      }
    })();
    return () => { alive = false; };
  }, [uri, router]);
  return null;
}
