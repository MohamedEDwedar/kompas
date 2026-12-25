import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { List } from '../List';
import { ListRow } from '../ListRow';
import { useSheetSticky } from '../Sheet';
import { categoryColor, useTheme } from '@/lib/theme';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { goScan, pickShareFile } from '@/hooks/pairingFlow';
import { useSharing } from '@/hooks/useSharing';
import { t } from '@/i18n';

// prototype/parts/areas/settings-sheets.html Sheet/SharePair (Clarity C8), from the setup page and Plan → Shared: one phone shows its code, the other
// scans it or opens the file. "Show my code" asks the two names first when there is no household yet; then the code is there.
export function SharePair() {
  const router = useRouter();
  const client = useQueryClient();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, openSheet } = useOverlay();
  const { model } = useSharing();

  function showCode() {
    if (!model) return;
    if (!model.household) return openSheet('share-create', { invite: true });
    closeSheet();
    router.push('/settings/household/invite');
  }
  function openFile() {
    closeSheet();
    if (demo) router.push('/settings/household/join?state=ask');
    else void pickShareFile(router, lang, client);
  }

  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />);

  return (
    <>
      <Txt style="title">{t('share-with-a-partner', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('no-account-and-no-server-what-you-share-goes-fro', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List>
          <ListRow two wrap title={t('show-my-code', lang)} sub={t('your-partner-scans-it', lang)} tile={{ icon: 'qr', color: color.brand }} chevron onPress={showCode} />
          <ListRow two wrap title={t('scan-the-code-on-the-other-phone', lang)} sub={t('your-partner-chooses-show-my-code', lang)} tile={{ icon: 'camera', color: categoryColor('vers') }} chevron onPress={() => { closeSheet(); goScan(router); }} />
          <ListRow two wrap title={t('open-an-invite-file', lang)} sub={t('when-you-are-not-together', lang)} tile={{ icon: 'file', color: categoryColor(CATEGORY_KEY.delivery) }} chevron onPress={openFile} />
        </List>
      </View>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('both-phones-need-the-newest-version-of-kompas', lang)}</Txt>
    </>
  );
}
