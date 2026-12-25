import { View } from 'react-native';
import { List } from './List';
import { ListRow } from './ListRow';
import { categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';

// prototype/parts/areas/today-screens.html #s-today-setup ShareOffer (Clarity C8): an offer under the checklist, not a step of it.
export function ShareOffer() {
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  return (
    <View style={{ marginTop: 12 }}>
      <List card>
        <ListRow two wrap title={t('do-you-share-costs-with-a-partner', lang)} sub={t('optional-no-account-needed', lang)} tile={{ icon: 'users', color: categoryColor('vers') }} chevron onPress={() => openSheet('share-pair')} />
      </List>
    </View>
  );
}
