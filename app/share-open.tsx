import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Directory, File, Paths } from 'expo-file-system';
import { View } from 'react-native';
import { getDb } from '@/data/db';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { useTheme } from '@/lib/theme';
import { Button } from '@/components/Button';
import { Txt } from '@/components/primitives/Txt';
import { exportChanges, importFile } from '@/sharing/carriers/registry';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateAll } from '@/hooks/queryKeys';

type State = { kind: 'working' } | { kind: 'done'; applied: number } | { kind: 'error'; error: 'other-household' | 'unreadable' };

// Opens a received `.kompas` file: copies it from the content:// URI into the cache, applies it, offers Send changes back.
export default function ShareOpen() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  const router = useRouter();
  const client = useQueryClient();
  const { color } = useTheme();
  const [state, setState] = useState<State>({ kind: 'working' });
  useEffect(() => {
    if (!uri) return;
    let alive = true;
    (async () => {
      let result: State;
      try {
        const dir = new Directory(Paths.cache, 'share');
        if (!dir.exists) dir.create({ intermediates: true });
        const copy = new File(dir, `in-${Date.now()}.kompas`);
        new File(uri).copy(copy);
        const r = await importFile(await getDb(), copy.uri, getClock()());
        copy.delete();
        result = r.error ? { kind: 'error', error: r.error } : { kind: 'done', applied: r.applied };
        if (!r.error && r.applied) await invalidateAll(client);
      } catch (e) {
        log.warn('share: open failed', { error: e instanceof Error ? e.name : 'error' });
        result = { kind: 'error', error: 'unreadable' };
      }
      if (alive) setState(result);
    })();
    return () => { alive = false; };
  }, [uri, client]);

  const text = state.kind === 'working' ? t('reading-file') : state.kind === 'done' ? t(state.applied ? 'done' : 'nothing-new')
    : state.error === 'other-household' ? t('the-file-was-made-for-another-household-or-with-') : t('this-file-can-t-be-opened');
  return (
    <View style={{ flex: 1, padding: 24, gap: 16, justifyContent: 'center' }}>
      <Txt style="section" color={color.ink}>{t('open-a-share-file')}</Txt>
      <Txt style="meta" color={color['ink-2']}>{text}</Txt>
      {state.kind === 'done' && <Button label={t('send-changes')} onPress={async () => { await exportChanges(await getDb(), getClock()()); }} />}
      <Button label={t('close')} variant="secondary" onPress={() => router.replace('/')} />
    </View>
  );
}
