import { Image } from 'react-native';
import { t } from '@/i18n';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { Txt } from './primitives/Txt';

// prototype `TranslatedBy` (UI spec §5.56): under what was translated, once per page or list, who did it. For Google that is its own
// badge, the file as it came (docs.cloud.google.com/translate/attribution): never redrawn, recoloured or mirrored. For the owner's own
// AI model it is a line of text.
const BADGE = {
  light: require('../../assets/attribution/translated-by-google.png'),
  dark: require('../../assets/attribution/translated-by-google-white.png'),
};
export function TranslatedBy({ by, marginTop = 8 }: { by: 'google' | 'model'; marginTop?: number }) {
  const lang = useSession((s) => s.lang);
  const { color, name } = useTheme();
  if (by === 'model') return <Txt testID="translated-by" style="meta" color={color['ink-3']} textStyle={{ marginTop }}>{t('translated-by-your-ai-model', lang)}</Txt>;
  return <Image testID="translated-by" source={BADGE[name]} accessible accessibilityRole="image" accessibilityLabel={t('translated-by-google', lang)} style={{ width: 122, height: 16, marginTop }} />;
}
