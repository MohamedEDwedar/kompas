import { Image } from 'react-native';
import { t } from '@/i18n';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';

// prototype `TranslatedBy` (UI spec §5.56): Google's own badge, under what Google translated, once per page or list. The files
// are Google's as they came (docs.cloud.google.com/translate/attribution): never redrawn, recoloured or mirrored.
const BADGE = {
  light: require('../../assets/attribution/translated-by-google.png'),
  dark: require('../../assets/attribution/translated-by-google-white.png'),
};
export function TranslatedBy() {
  const lang = useSession((s) => s.lang);
  const { name } = useTheme();
  return <Image testID="translated-by" source={BADGE[name]} accessible accessibilityRole="image" accessibilityLabel={t('translated-by-google', lang)} style={{ width: 122, height: 16, marginTop: 8 }} />;
}
