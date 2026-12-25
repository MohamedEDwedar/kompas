import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useSharing } from '@/hooks/useSharing';
import { log } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareCreate: the household's name and the owner's, then Choose what
// to share. Bare in demo, the prototype's "Thuis" and "Mohamed"; outside demo both start empty and Create waits for them.
// `invite`: it was asked for on the way to the code ("Show my code"), so the code is next, not the switches.
export function ShareCreate({ invite }: { invite?: boolean }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, openSheet, showToast } = useOverlay();
  const { create } = useSharing();
  const [name, setName] = useState(demo ? 'Thuis' : '');
  const [myName, setMyName] = useState(demo ? 'Mohamed' : '');
  const ready = name.trim().length > 0 && myName.trim().length > 0;

  async function onCreate() {
    try {
      if (!demo) await create.mutateAsync({ name, myName });
      closeSheet();
      if (invite) router.push('/settings/household/invite');
      else openSheet('share-types');
    } catch (e) {
      log.warn('share: create failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('create', lang)} variant="primary" disabled={!ready} onPress={() => { void onCreate(); }} />);

  return (
    <>
      <Txt style="title">{t('create-a-household', lang)}</Txt>
      <TextField label={t('household-name', lang)} value={name} onChangeText={(v) => setName(v.slice(0, 40))} />
      <TextField label={t('your-name-here', lang)} value={myName} onChangeText={(v) => setMyName(v.slice(0, 40))} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('kompas-makes-a-key-that-lives-only-on-your-phone', lang)}</Txt>
    </>
  );
}
