import { useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { Segmented } from '../Segmented';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useClock } from '@/lib/clock';
import { useStores } from '@/hooks/useStores';
import { DEFAULT_NAME, USUAL_STORES, useCreateList } from '@/hooks/useLists';
import type { Rhythm } from '@/data/repos/shopping';
<<<<<<< HEAD
import { listStoreIds } from '@/integrations/prices/chains';
import { log, safeErr } from '@/lib/log';
=======
import { listStoreIds } from '@/integrations/prices';
import { log } from '@/lib/log';
>>>>>>> e96b9e00 (One itemNorm, one verdict key builder, one entry point into the prices module (A5, A10, A11))
import { t, trName } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/NewList: the name (the rhythm's default until the owner types),
// how often it repeats, and the stores to compare in (the owner's usual grocers, the top three preselected). Create makes
// the list for the current period and opens it. The name and the stores are data, shown as written.
const RHYTHMS: Rhythm[] = ['day', 'week', 'month', 'once'];
const SHOWN = 8;

export function NewList() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const router = useRouter();
  const now = useClock();
  const { closeSheet, showToast: toast } = useOverlay();
  const create = useCreateList();
  const [rhythm, setRhythm] = useState<Rhythm>('week');
  const [typed, setTyped] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const all = useStores('spend', '') ?? [];
  // The grocers first (the lists compare grocery prices); with none known yet, every store.
  const grocers = all.filter((s) => s.categoryKey === 'boodschappen');
  const options = (grocers.length ? grocers : all).slice(0, SHOWN);
  const chosen = picked ?? new Set(options.slice(0, USUAL_STORES).map((s) => s.key));
  const name = typed ?? DEFAULT_NAME[rhythm];

  const toggle = (key: string) => { const next = new Set(chosen); if (next.has(key)) next.delete(key); else next.add(key); setPicked(next); };
  async function onCreate() {
    try {
      const id = await create.mutateAsync({ name: name.trim() || DEFAULT_NAME[rhythm], rhythm, stores: listStoreIds(options.filter((s) => chosen.has(s.key))), now });
      closeSheet();
      router.push(`/lists/${id}` as Href);
    } catch (e) {
      log.error('lists.create failed', safeErr(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('create-list', lang)} variant="primary" onPress={() => { void onCreate(); }} />);

  return (
    <>
      <Txt style="title">{t('new-list', lang)}</Txt>
      <TextField label={t('name', lang)} value={name} onChangeText={setTyped} />
      <FieldShell label={t('repeats', lang)}>
        <Segmented options={RHYTHMS.map((r) => t(r, lang))} value={RHYTHMS.indexOf(rhythm)} onChange={(i) => setRhythm(RHYTHMS[i])} />
      </FieldShell>
      {rhythm === 'week' && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('a-week-list-runs-monday-to-sunday-and-renews-by-', lang)}</Txt>}
      {options.length > 0 && (
        <FieldShell label={t('compare-in', lang)}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {options.map((s) => <Chip key={s.key} variant="filter" label={trName(s.name, lang)} pressed={chosen.has(s.key)} onPress={() => toggle(s.key)} />)}
          </View>
        </FieldShell>
      )}
    </>
  );
}
